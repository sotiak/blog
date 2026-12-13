/**
 * GitHub App client for the Studio Worker.
 *
 * The Worker never stores a long-lived token: it signs a short-lived App JWT
 * with `jose` (RS256), exchanges it for an installation access token, and
 * caches that token in memory until shortly before it expires. Every request
 * goes through the injected `fetchImpl`, which keeps the whole client testable
 * with a fake `fetch` and avoids the GitHub SDK (and its Node-only baggage) in
 * the Worker bundle.
 *
 * Security invariants:
 * - The App private key and installation token never leave the Worker and are
 *   redacted from every error message this module builds.
 * - Mutating calls are commit/PR oriented; the client never exposes a generic
 *   "write this file" escape hatch.
 * - Commits require `expectedHeadOid` and auto-merge requires a matching head
 *   SHA, so a stale approval cannot silently land on a newer branch head.
 */

import { SignJWT, importPKCS8 } from "jose";

import {
  GitHubError,
  type GitHubAppCredentials,
  type GitHubCheckRun,
  type GitHubClient,
  type GitHubCommitInput,
  type GitHubCommitResult,
  type GitHubDirectoryEntry,
  type GitHubPullRequestInput,
  type GitHubPullRequestResult,
  type GitHubPullRequestState,
  type GitHubRepository,
  type GitHubRepositoryFile,
  type GitHubUpdatePullRequestInput,
} from "./types";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const GITHUB_API_BASE = "https://api.github.com";
const GITHUB_GRAPHQL_URL = `${GITHUB_API_BASE}/graphql`;
const GITHUB_API_VERSION = "2022-11-28";
const GITHUB_JSON_ACCEPT = "application/vnd.github+json";
const GITHUB_RAW_ACCEPT = "application/vnd.github.raw";
const GITHUB_USER_AGENT = "blog-studio-worker";

/** GitHub rejects App JWTs valid for more than 10 minutes. */
const APP_JWT_LIFETIME_SECONDS = 9 * 60;
/** Backdate `iat` to tolerate small clock skew between Worker and GitHub. */
const APP_JWT_BACKDATE_SECONDS = 60;
/** Refresh the cached installation token five minutes before it expires. */
const INSTALLATION_TOKEN_REFRESH_SKEW_MS = 5 * 60 * 1000;

const CHECK_RUNS_PAGE_SIZE = 100;
const CHECK_RUNS_MAX_PAGES = 5;

const CREATE_COMMIT_ON_BRANCH_MUTATION = `mutation CreateCommitOnBranch($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) {
    commit {
      oid
      url
    }
  }
}`;

const MARK_READY_FOR_REVIEW_MUTATION = `mutation MarkPullRequestReadyForReview($pullRequestId: ID!) {
  markPullRequestReadyForReview(input: { pullRequestId: $pullRequestId }) {
    pullRequest {
      number
      url
      isDraft
      headRefOid
      state
    }
  }
}`;

const ENABLE_AUTO_MERGE_MUTATION = `mutation EnablePullRequestAutoMerge($pullRequestId: ID!, $mergeMethod: PullRequestMergeMethod!, $expectedHeadOid: GitObjectID) {
  enablePullRequestAutoMerge(
    input: {
      pullRequestId: $pullRequestId
      mergeMethod: $mergeMethod
      expectedHeadOid: $expectedHeadOid
    }
  ) {
    pullRequest {
      number
    }
  }
}`;

const DISABLE_AUTO_MERGE_MUTATION = `mutation DisablePullRequestAutoMerge($pullRequestId: ID!) {
  disablePullRequestAutoMerge(input: { pullRequestId: $pullRequestId }) {
    pullRequest {
      number
    }
  }
}`;

const CHECK_RUN_STATUSES = [
  "queued",
  "in_progress",
  "completed",
  "waiting",
  "requested",
  "pending",
] as const;

const CHECK_RUN_CONCLUSIONS = [
  "success",
  "failure",
  "neutral",
  "cancelled",
  "skipped",
  "timed_out",
  "action_required",
] as const;

const DIRECTORY_ENTRY_TYPES = ["file", "dir", "symlink", "submodule"] as const;

const ALREADY_READY_PATTERN = /already (?:ready|marked)|not a draft/;
const ALREADY_DISABLED_PATTERN = /already disabled|not enabled|no auto-merge/;

// ---------------------------------------------------------------------------
// Value narrowing helpers (external JSON is `unknown` until proven otherwise)
// ---------------------------------------------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asRecord = (value: unknown): Record<string, unknown> | null =>
  isRecord(value) ? value : null;

const readString = (
  record: Record<string, unknown>,
  key: string,
): string | null => {
  const value = record[key];
  return typeof value === "string" ? value : null;
};

const readNumber = (
  record: Record<string, unknown>,
  key: string,
): number | null => {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
};

const readArray = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

const isOneOf = <Value extends string>(
  value: string | null,
  allowed: readonly Value[],
): value is Value =>
  value !== null && allowed.some((candidate) => candidate === value);

// ---------------------------------------------------------------------------
// Secret redaction
// ---------------------------------------------------------------------------

const JWT_PATTERN = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const PRIVATE_KEY_PATTERN =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;

/**
 * Removes credential material from arbitrary text before it can reach a log or
 * an API error response. Both the exact secret values and generic JWT/PEM
 * shapes are redacted so a chatty upstream response cannot echo a token.
 */
const redactSecrets = (text: string, secrets: readonly string[]): string => {
  let redacted = text;
  for (const secret of secrets) {
    if (secret.length < 8) continue;
    redacted = redacted.split(secret).join("[redacted]");
  }

  return redacted
    .replace(PRIVATE_KEY_PATTERN, "[redacted-private-key]")
    .replace(JWT_PATTERN, "[redacted-jwt]");
};

// ---------------------------------------------------------------------------
// Shared mapping helpers
// ---------------------------------------------------------------------------

const unexpectedResponse = (context: string): GitHubError =>
  new GitHubError(`Unexpected response from GitHub while ${context}.`, {
    status: 502,
    code: "github_error",
    retryable: false,
  });

const codeForStatus = (status: number): string => {
  switch (status) {
    case 400:
      return "bad_request";
    case 401:
      return "unauthorized";
    case 403:
      return "forbidden";
    case 404:
      return "not_found";
    case 409:
      return "conflict";
    case 422:
      return "validation_failed";
    case 429:
      return "rate_limited";
    default:
      return "github_error";
  }
};

const isRetryableStatus = (status: number): boolean =>
  status === 429 || status === 408 || status >= 500;

const hasAutoMerge = (value: unknown): boolean =>
  asRecord(value) !== null || value === true;

/** Encodes a slash-separated repository path, one segment at a time. */
const encodeRepositoryPath = (path: string): string =>
  path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");

/** Encodes a git ref (branch name) without encoding its slashes. */
const encodeRef = (ref: string): string => encodeRepositoryPath(ref);

const repositoryPath = (repository: GitHubRepository, suffix: string): string =>
  `/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}${suffix}`;

const invalidPathError = (path: string): GitHubError =>
  new GitHubError(`Rejected repository path "${path}".`, {
    status: 400,
    code: "invalid_path",
    retryable: false,
  });

/**
 * Defense in depth for paths that reach the GitHub API: the service layer owns
 * the Studio allowlist, but the client additionally refuses absolute paths,
 * backslashes, NUL bytes and any `..` traversal segment.
 */
const isSafeRepositoryPath = (path: string): boolean =>
  path.length > 0 &&
  !path.startsWith("/") &&
  !path.endsWith("/") &&
  !path.includes("\\") &&
  !path.includes("\0") &&
  !path.includes("..") &&
  path
    .split("/")
    .every(
      (segment) => segment.length > 0 && segment !== "." && segment !== "..",
    );

const assertRepositoryPath = (path: string): void => {
  if (!isSafeRepositoryPath(path)) throw invalidPathError(path);
};

const normalizeContentsPath = (path: string, allowRoot: boolean): string => {
  const trimmed = path.replace(/^\/+/, "").replace(/\/+$/, "");
  if (trimmed === "") {
    if (allowRoot) return "";
    throw invalidPathError(path);
  }

  assertRepositoryPath(trimmed);
  return trimmed;
};

/** Base64-encodes bytes without relying on Node's `Buffer`. */
const bytesToBase64 = (bytes: Uint8Array): string => {
  const chunkSize = 0x8000;
  let binary = "";
  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = Array.from(bytes.subarray(index, index + chunkSize));
    binary += String.fromCharCode(...chunk);
  }

  return btoa(binary);
};

const mapCheckRun = (value: unknown): GitHubCheckRun => {
  const record = asRecord(value);
  if (!record) throw unexpectedResponse("fetching check runs");

  const app = asRecord(record.app);
  const status = readString(record, "status");
  const conclusion = readString(record, "conclusion");

  return {
    name: readString(record, "name") ?? "unknown",
    status: isOneOf(status, CHECK_RUN_STATUSES) ? status : "pending",
    conclusion: isOneOf(conclusion, CHECK_RUN_CONCLUSIONS) ? conclusion : null,
    detailsUrl: readString(record, "details_url"),
    externalId: readString(record, "external_id"),
    appSlug: app ? readString(app, "slug") : null,
  };
};

const mapDirectoryEntry = (value: unknown): GitHubDirectoryEntry => {
  const record = asRecord(value);
  const path = record ? readString(record, "path") : null;
  if (!record || !path)
    throw unexpectedResponse("listing a repository directory");

  const rawType = readString(record, "type");
  const type: GitHubDirectoryEntry["type"] = isOneOf(
    rawType,
    DIRECTORY_ENTRY_TYPES,
  )
    ? rawType
    : rawType === "commit"
      ? "submodule"
      : "file";

  return {
    name: readString(record, "name") ?? path.split("/").at(-1) ?? path,
    path,
    type,
    sha: readString(record, "sha") ?? "",
  };
};

const mapPullRequestState = (
  value: unknown,
  fallbackNumber: number,
): GitHubPullRequestState => {
  const record = asRecord(value);
  if (!record) {
    throw unexpectedResponse(`fetching pull request #${fallbackNumber}`);
  }

  const url = readString(record, "html_url");
  const state = readString(record, "state");
  const head = asRecord(record.head);
  const headSha = head ? readString(head, "sha") : null;
  if (!url || !headSha || (state !== "open" && state !== "closed")) {
    throw unexpectedResponse(`fetching pull request #${fallbackNumber}`);
  }

  const mergeCommitSha = readString(record, "merge_commit_sha");
  return {
    number: readNumber(record, "number") ?? fallbackNumber,
    url,
    state,
    isDraft: record.draft === true,
    merged: record.merged === true,
    mergeCommitSha:
      mergeCommitSha && mergeCommitSha.length > 0 ? mergeCommitSha : null,
    headSha,
    autoMergeEnabled: hasAutoMerge(record.auto_merge),
  };
};

const mapPullRequestResult = (
  value: unknown,
  fallbackDraft: boolean,
  context: string,
): GitHubPullRequestResult => {
  const record = asRecord(value);
  if (!record) throw unexpectedResponse(context);

  const number = readNumber(record, "number");
  const url = readString(record, "html_url");
  const head = asRecord(record.head);
  const headSha = head ? readString(head, "sha") : null;
  if (number === null || !url || !headSha) throw unexpectedResponse(context);

  return {
    number,
    url,
    headSha,
    isDraft: typeof record.draft === "boolean" ? record.draft : fallbackDraft,
  };
};

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

type RestRequestOptions = {
  method: "GET" | "POST" | "PATCH";
  /** API path below `https://api.github.com` (for example `/repos/...`). */
  path: string;
  body?: unknown;
  accept?: string;
};

/** Creates a GitHub client bound to one App installation and repository. */
export const createGitHubClient = (
  credentials: GitHubAppCredentials,
  fetchImpl: typeof fetch = globalThis.fetch,
): GitHubClient => {
  const repository = credentials.repository;
  const repositoryNameWithOwner = `${repository.owner}/${repository.name}`;

  // Credentials that must never appear in an error message. Dynamic secrets
  // (App JWTs and installation tokens) are registered as they are minted.
  const baseSecrets: readonly string[] = [credentials.privateKeyPem];
  const dynamicSecrets: string[] = [];
  const registerSecret = (value: string): void => {
    if (value.length < 8) return;
    dynamicSecrets.push(value);
    while (dynamicSecrets.length > 8) dynamicSecrets.shift();
  };
  const sanitize = (text: string): string =>
    redactSecrets(text, [...baseSecrets, ...dynamicSecrets]);

  // -- Errors --------------------------------------------------------------

  const networkError = (cause: unknown): GitHubError => {
    const detail = cause instanceof Error ? sanitize(cause.message) : "";
    return new GitHubError(
      detail ? `Could not reach GitHub: ${detail}` : "Could not reach GitHub.",
      { code: "network_error", retryable: true },
    );
  };

  const readJson = async (response: Response): Promise<unknown> => {
    try {
      return await response.json();
    } catch {
      return null;
    }
  };

  const toHttpError = async (
    response: Response,
    context: string,
  ): Promise<GitHubError> => {
    const status = response.status;
    const body = await readJson(response);
    const record = asRecord(body);
    const githubMessage = record
      ? redactSecrets(readString(record, "message") ?? "", dynamicSecrets)
      : "";
    const rateLimited =
      status === 429 ||
      (status === 403 &&
        (response.headers.get("x-ratelimit-remaining") === "0" ||
          /rate limit/i.test(githubMessage)));

    const code = rateLimited ? "rate_limited" : codeForStatus(status);
    const message = sanitize(
      `GitHub request failed while ${context} (status ${status})${
        githubMessage ? `: ${githubMessage}` : ""
      }`,
    );

    return new GitHubError(message, {
      status,
      code,
      retryable: isRetryableStatus(status),
    });
  };

  const toGraphQLError = (errors: readonly unknown[]): GitHubError => {
    const messages = errors
      .map((error) => {
        const record = asRecord(error);
        return record ? readString(record, "message") : null;
      })
      .filter(
        (message): message is string => message !== null && message.length > 0,
      );

    const details = messages.join("; ") || "unknown GraphQL error";
    const lower = details.toLowerCase();

    let status = 422;
    let code = "github_error";
    let retryable = false;

    if (
      /(expected ?head|expectedheadoid|headsha|head sha)/.test(lower) &&
      /match|mismatch|outdated|stale|changed/.test(lower)
    ) {
      status = 409;
      code = "head_mismatch";
    } else if (/already exists|already_exists|already enabled/.test(lower)) {
      status = 409;
      code = "already_exists";
    } else if (/not found|could not resolve/.test(lower)) {
      status = 404;
      code = "not_found";
    } else if (/auto[- ]merge|not mergeable|not allowed/.test(lower)) {
      status = 422;
      code = "auto_merge_not_allowed";
    } else if (/rate limit/.test(lower)) {
      status = 429;
      code = "rate_limited";
      retryable = true;
    }

    return new GitHubError(sanitize(`GitHub GraphQL error: ${details}`), {
      status,
      code,
      retryable,
    });
  };

  // -- GitHub App authentication -------------------------------------------

  let privateKeyPromise: Promise<CryptoKey> | null = null;

  const loadPrivateKey = (): Promise<CryptoKey> => {
    if (!privateKeyPromise) {
      privateKeyPromise = importPKCS8(credentials.privateKeyPem, "RS256").catch(
        (error: unknown) => {
          privateKeyPromise = null;
          const detail = error instanceof Error ? sanitize(error.message) : "";
          throw new GitHubError(
            detail
              ? `Could not load the GitHub App private key: ${detail}`
              : "Could not load the GitHub App private key.",
            { status: 500, code: "github_error", retryable: false },
          );
        },
      );
    }

    return privateKeyPromise;
  };

  const createAppJwt = async (nowSeconds: number): Promise<string> => {
    const privateKey = await loadPrivateKey();
    try {
      const jwt = await new SignJWT({})
        .setProtectedHeader({ alg: "RS256", typ: "JWT" })
        .setIssuer(credentials.appId)
        .setIssuedAt(nowSeconds - APP_JWT_BACKDATE_SECONDS)
        .setExpirationTime(nowSeconds + APP_JWT_LIFETIME_SECONDS)
        .sign(privateKey);
      registerSecret(jwt);
      return jwt;
    } catch (error) {
      const detail = error instanceof Error ? sanitize(error.message) : "";
      throw new GitHubError(
        detail
          ? `Could not sign the GitHub App JWT: ${detail}`
          : "Could not sign the GitHub App JWT.",
        { status: 500, code: "github_error", retryable: false },
      );
    }
  };

  type CachedInstallationToken = { token: string; expiresAtMs: number };
  let cachedToken: CachedInstallationToken | null = null;
  let inFlightToken: Promise<string> | null = null;

  const mintInstallationToken = async (): Promise<CachedInstallationToken> => {
    const jwt = await createAppJwt(Math.floor(Date.now() / 1000));
    const path = `/app/installations/${encodeURIComponent(credentials.installationId)}/access_tokens`;

    let response: Response;
    try {
      response = await fetchImpl(`${GITHUB_API_BASE}${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${jwt}`,
          Accept: GITHUB_JSON_ACCEPT,
          "X-GitHub-Api-Version": GITHUB_API_VERSION,
          "User-Agent": GITHUB_USER_AGENT,
        },
      });
    } catch (error) {
      throw networkError(error);
    }

    if (!response.ok) {
      throw await toHttpError(response, "minting an installation access token");
    }

    const body = await readJson(response);
    const record = asRecord(body);
    const token = record ? readString(record, "token") : null;
    const expiresAt = record ? readString(record, "expires_at") : null;
    if (!token || !expiresAt) {
      throw unexpectedResponse("minting an installation access token");
    }

    const expiresAtMs = Date.parse(expiresAt);
    if (Number.isNaN(expiresAtMs)) {
      throw unexpectedResponse("minting an installation access token");
    }

    registerSecret(token);
    return { token, expiresAtMs };
  };

  const getInstallationToken = async (): Promise<string> => {
    if (
      cachedToken &&
      cachedToken.expiresAtMs - Date.now() > INSTALLATION_TOKEN_REFRESH_SKEW_MS
    ) {
      return cachedToken.token;
    }

    if (inFlightToken) return inFlightToken;

    const pending = mintInstallationToken()
      .then((minted) => {
        cachedToken = minted;
        return minted.token;
      })
      .finally(() => {
        inFlightToken = null;
      });

    inFlightToken = pending;
    return pending;
  };

  // -- Authenticated request primitives ------------------------------------

  const restRequest = async (
    options: RestRequestOptions,
  ): Promise<Response> => {
    const token = await getInstallationToken();
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: options.accept ?? GITHUB_JSON_ACCEPT,
      "X-GitHub-Api-Version": GITHUB_API_VERSION,
      "User-Agent": GITHUB_USER_AGENT,
    };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    try {
      return await fetchImpl(`${GITHUB_API_BASE}${options.path}`, {
        method: options.method,
        headers,
        body:
          options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    } catch (error) {
      throw networkError(error);
    }
  };

  const restJson = async (
    options: RestRequestOptions,
    context: string,
  ): Promise<unknown> => {
    const response = await restRequest(options);
    if (!response.ok) throw await toHttpError(response, context);
    return readJson(response);
  };

  const executeGraphQL = async (
    query: string,
    variables: Record<string, unknown>,
  ): Promise<unknown> => {
    const token = await getInstallationToken();

    let response: Response;
    try {
      response = await fetchImpl(GITHUB_GRAPHQL_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: GITHUB_JSON_ACCEPT,
          "Content-Type": "application/json",
          "X-GitHub-Api-Version": GITHUB_API_VERSION,
          "User-Agent": GITHUB_USER_AGENT,
        },
        body: JSON.stringify({ query, variables }),
      });
    } catch (error) {
      throw networkError(error);
    }

    if (!response.ok) {
      throw await toHttpError(response, "executing a GitHub GraphQL request");
    }

    const body = await readJson(response);
    const record = asRecord(body);
    if (!record) throw unexpectedResponse("executing a GitHub GraphQL request");

    const errors = readArray(record.errors);
    if (errors.length > 0) throw toGraphQLError(errors);

    return record.data;
  };

  // -- Repository reads ----------------------------------------------------

  const fetchBranchHead = async (branch: string): Promise<string | null> => {
    const response = await restRequest({
      method: "GET",
      path: repositoryPath(repository, `/git/ref/heads/${encodeRef(branch)}`),
    });

    if (response.status === 404) return null;
    if (!response.ok) {
      throw await toHttpError(
        response,
        `fetching the head of branch "${branch}"`,
      );
    }

    const body = await readJson(response);
    const record = asRecord(body);
    const object = record ? asRecord(record.object) : null;
    const sha = object ? readString(object, "sha") : null;
    if (!sha)
      throw unexpectedResponse(`fetching the head of branch "${branch}"`);

    return sha;
  };

  const fetchPullRequestBody = async (
    pullRequestNumber: number,
  ): Promise<Record<string, unknown>> => {
    const context = `fetching pull request #${pullRequestNumber}`;
    const body = await restJson(
      {
        method: "GET",
        path: repositoryPath(repository, `/pulls/${pullRequestNumber}`),
      },
      context,
    );

    const record = asRecord(body);
    if (!record) throw unexpectedResponse(context);
    return record;
  };

  const fetchPullRequestState = async (
    pullRequestNumber: number,
  ): Promise<GitHubPullRequestState> => {
    const context = `fetching pull request #${pullRequestNumber}`;
    const body = await restJson(
      {
        method: "GET",
        path: repositoryPath(repository, `/pulls/${pullRequestNumber}`),
      },
      context,
    );

    return mapPullRequestState(body, pullRequestNumber);
  };

  // -- Public client -------------------------------------------------------

  const client: GitHubClient = {
    getRepository: () => ({ owner: repository.owner, name: repository.name }),

    getBranchHead: fetchBranchHead,

    createCommitOnBranch: async (
      input: GitHubCommitInput,
    ): Promise<GitHubCommitResult> => {
      for (const addition of input.additions) {
        assertRepositoryPath(addition.path);
      }
      for (const path of input.deletions) {
        assertRepositoryPath(path);
      }

      const message: Record<string, unknown> = {
        headline: input.headline,
      };
      if (input.body !== undefined) {
        message.body = input.body;
      }

      const data = await executeGraphQL(CREATE_COMMIT_ON_BRANCH_MUTATION, {
        input: {
          branch: {
            repositoryNameWithOwner,
            branchName: input.branch,
          },
          message,
          fileChanges: {
            additions: input.additions.map((addition) => ({
              path: addition.path,
              contents: addition.contentsBase64,
            })),
            deletions: input.deletions.map((path) => ({ path })),
          },
          expectedHeadOid: input.expectedHeadOid,
        },
      });

      const payload = asRecord(data);
      const payloadCommit = payload
        ? asRecord(payload.createCommitOnBranch)
        : null;
      const commit = payloadCommit ? asRecord(payloadCommit.commit) : null;
      const commitSha = commit ? readString(commit, "oid") : null;
      if (!commitSha) throw unexpectedResponse("creating a commit on a branch");

      // The returned commit is the new branch head, but read the ref back so a
      // concurrent write cannot be mistaken for our own head.
      const headSha = (await fetchBranchHead(input.branch)) ?? commitSha;

      return {
        commitSha,
        url: commit ? readString(commit, "url") : null,
        headSha,
      };
    },

    createPullRequest: async (
      input: GitHubPullRequestInput,
    ): Promise<GitHubPullRequestResult> => {
      const context = "creating a pull request";
      const body = await restJson(
        {
          method: "POST",
          path: repositoryPath(repository, "/pulls"),
          body: {
            title: input.title,
            body: input.body,
            head: input.head,
            base: input.base,
            draft: input.draft,
          },
        },
        context,
      );

      return mapPullRequestResult(body, input.draft, context);
    },

    updatePullRequest: async (
      input: GitHubUpdatePullRequestInput,
    ): Promise<GitHubPullRequestResult> => {
      const context = `updating pull request #${input.number}`;
      const payload: Record<string, unknown> = {};
      if (input.title !== undefined) payload.title = input.title;
      if (input.body !== undefined) payload.body = input.body;

      const body = await restJson(
        {
          method: "PATCH",
          path: repositoryPath(repository, `/pulls/${input.number}`),
          body: payload,
        },
        context,
      );

      return mapPullRequestResult(body, false, context);
    },

    markPullRequestReadyForReview: async (
      pullRequestNumber: number,
    ): Promise<GitHubPullRequestState> => {
      const pullRequest = await fetchPullRequestBody(pullRequestNumber);
      const nodeId = readString(pullRequest, "node_id");
      if (!nodeId) {
        throw unexpectedResponse(`fetching pull request #${pullRequestNumber}`);
      }

      try {
        await executeGraphQL(MARK_READY_FOR_REVIEW_MUTATION, {
          pullRequestId: nodeId,
        });
      } catch (error) {
        // Idempotent retry: a PR that is already ready is not an error.
        if (
          !(error instanceof GitHubError) ||
          !ALREADY_READY_PATTERN.test(error.message.toLowerCase())
        ) {
          throw error;
        }
      }

      return fetchPullRequestState(pullRequestNumber);
    },

    enableAutoMerge: async ({
      pullRequestNumber,
      expectedHeadSha,
      mergeMethod,
    }): Promise<void> => {
      const pullRequest = await fetchPullRequestBody(pullRequestNumber);
      const head = asRecord(pullRequest.head);
      const currentHeadSha = head ? readString(head, "sha") : null;
      if (!currentHeadSha) {
        throw unexpectedResponse(`fetching pull request #${pullRequestNumber}`);
      }

      if (currentHeadSha !== expectedHeadSha) {
        throw new GitHubError(
          `Pull request #${pullRequestNumber} head moved to ${currentHeadSha} (expected ${expectedHeadSha}); refusing to enable auto-merge.`,
          { status: 409, code: "head_mismatch", retryable: false },
        );
      }

      // Idempotent: auto-merge is already armed for the approved head SHA.
      if (hasAutoMerge(pullRequest.auto_merge)) return;

      const nodeId = readString(pullRequest, "node_id");
      if (!nodeId) {
        throw unexpectedResponse(`fetching pull request #${pullRequestNumber}`);
      }

      try {
        await executeGraphQL(ENABLE_AUTO_MERGE_MUTATION, {
          pullRequestId: nodeId,
          mergeMethod,
          expectedHeadOid: expectedHeadSha,
        });
      } catch (error) {
        if (error instanceof GitHubError && error.code === "already_exists") {
          return;
        }
        throw error;
      }
    },

    disableAutoMerge: async (pullRequestNumber: number): Promise<void> => {
      const pullRequest = await fetchPullRequestBody(pullRequestNumber);
      if (!hasAutoMerge(pullRequest.auto_merge)) return;

      const nodeId = readString(pullRequest, "node_id");
      if (!nodeId) {
        throw unexpectedResponse(`fetching pull request #${pullRequestNumber}`);
      }

      try {
        await executeGraphQL(DISABLE_AUTO_MERGE_MUTATION, {
          pullRequestId: nodeId,
        });
      } catch (error) {
        // Idempotent retry: auto-merge was already disabled concurrently.
        if (
          error instanceof GitHubError &&
          (error.code === "not_found" ||
            ALREADY_DISABLED_PATTERN.test(error.message.toLowerCase()))
        ) {
          return;
        }
        throw error;
      }
    },

    getPullRequest: fetchPullRequestState,

    getCheckRuns: async (ref: string): Promise<GitHubCheckRun[]> => {
      const checkRuns: GitHubCheckRun[] = [];

      for (let page = 1; page <= CHECK_RUNS_MAX_PAGES; page += 1) {
        const context = `fetching check runs for "${ref}"`;
        const body = await restJson(
          {
            method: "GET",
            path: repositoryPath(
              repository,
              `/commits/${encodeURIComponent(ref)}/check-runs?per_page=${CHECK_RUNS_PAGE_SIZE}&page=${page}`,
            ),
          },
          context,
        );

        const record = asRecord(body);
        if (!record) throw unexpectedResponse(context);

        const pageRuns = readArray(record.check_runs);
        checkRuns.push(...pageRuns.map(mapCheckRun));

        if (pageRuns.length < CHECK_RUNS_PAGE_SIZE) break;
        const totalCount = readNumber(record, "total_count");
        if (totalCount !== null && checkRuns.length >= totalCount) break;
      }

      return checkRuns;
    },

    listDirectory: async (
      path: string,
      ref?: string,
    ): Promise<GitHubDirectoryEntry[]> => {
      const normalized = normalizeContentsPath(path, true);
      const context = `listing directory "${normalized || "/"}"`;
      const suffixPath =
        normalized === ""
          ? "/contents"
          : `/contents/${encodeRepositoryPath(normalized)}`;
      const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";

      const response = await restRequest({
        method: "GET",
        path: repositoryPath(repository, `${suffixPath}${query}`),
      });

      if (response.status === 404) return [];
      if (!response.ok) throw await toHttpError(response, context);

      const body = await readJson(response);
      const entries = Array.isArray(body)
        ? body
        : isRecord(body)
          ? [body]
          : null;
      if (!entries) throw unexpectedResponse(context);

      return entries.map(mapDirectoryEntry);
    },

    getFile: async (
      path: string,
      ref?: string,
    ): Promise<GitHubRepositoryFile | null> => {
      const normalized = normalizeContentsPath(path, false);
      const context = `fetching file "${normalized}"`;
      const contentsPath = `/contents/${encodeRepositoryPath(normalized)}`;
      const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
      const fullPath = repositoryPath(repository, `${contentsPath}${query}`);

      const response = await restRequest({ method: "GET", path: fullPath });
      if (response.status === 404) return null;
      if (!response.ok) throw await toHttpError(response, context);

      const body = await readJson(response);
      if (Array.isArray(body)) {
        throw new GitHubError(
          `Path "${normalized}" is a directory, not a file.`,
          { status: 400, code: "invalid_path", retryable: false },
        );
      }

      const record = asRecord(body);
      if (!record) throw unexpectedResponse(context);

      const sha = readString(record, "sha");
      if (!sha) throw unexpectedResponse(context);

      const filePath = readString(record, "path") ?? normalized;
      const contents = readString(record, "content") ?? "";
      if (contents.length > 0) {
        // The contents API wraps base64 output at 60 characters.
        return {
          path: filePath,
          sha,
          contentBase64: contents.replace(/\s+/g, ""),
        };
      }

      if (readNumber(record, "size") === 0) {
        return { path: filePath, sha, contentBase64: "" };
      }

      // GitHub omits `content` for files larger than 1 MB; fetch the raw bytes
      // through the media-type override and encode them ourselves.
      const rawResponse = await restRequest({
        method: "GET",
        path: fullPath,
        accept: GITHUB_RAW_ACCEPT,
      });
      if (rawResponse.status === 404) return null;
      if (!rawResponse.ok) {
        throw await toHttpError(
          rawResponse,
          `fetching raw contents of "${normalized}"`,
        );
      }

      const bytes = new Uint8Array(await rawResponse.arrayBuffer());
      return { path: filePath, sha, contentBase64: bytesToBase64(bytes) };
    },
  };

  return client;
};
