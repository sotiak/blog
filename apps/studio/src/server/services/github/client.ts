/**
 * GitHub App client for the Studio Worker, implemented over Octokit.
 *
 * `@octokit/auth-app`, `@octokit/rest` and `@octokit/graphql` own the GitHub
 * protocol (App authentication, installation-token caching, REST/GraphQL
 * transport, media types, pagination). This adapter keeps only the policy that
 * must not move: the writable-path allowlist, GitHub error coding, idempotent
 * mark-ready/auto-merge handling and secret redaction. See
 * `docs/adr/0001-github-app-client-octokit.md`.
 *
 * Security invariants:
 * - The App private key and any token/JWT are redacted from error messages and
 *   Octokit request logging (which prints the Authorization header at debug
 *   level) is disabled.
 * - There is no generic "write file" method: only published-post paths pass
 *   `isPostContentPath`, and commits are the only write path.
 * - Commits require `expectedHeadOid` and auto-merge a matching head SHA, so a
 *   stale approval cannot silently land on a newer branch head.
 */

import { isPostContentPath } from "@blog/content/paths";
import { createAppAuth } from "@octokit/auth-app";
import { GraphqlResponseError } from "@octokit/graphql";
import { Octokit } from "@octokit/rest";

import { toBase64 } from "../../lib/hash";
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
  type GitHubRepositoryFile,
} from "./types";

const GITHUB_API_VERSION = "2022-11-28";
const GITHUB_USER_AGENT = "blog-studio-worker";
const CHECK_RUNS_PAGE_SIZE = 100;
/** Bound on check-run pagination: five pages is far beyond a real pipeline. */
const CHECK_RUNS_MAX_PAGES = 5;

const CREATE_COMMIT_ON_BRANCH_MUTATION = `mutation CreateCommitOnBranch($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) { commit { oid url } }
}`;
const MARK_READY_FOR_REVIEW_MUTATION = `mutation MarkPullRequestReadyForReview($pullRequestId: ID!) {
  markPullRequestReadyForReview(input: { pullRequestId: $pullRequestId }) { pullRequest { number } }
}`;
const ENABLE_AUTO_MERGE_MUTATION = `mutation EnablePullRequestAutoMerge($pullRequestId: ID!, $mergeMethod: PullRequestMergeMethod!, $expectedHeadOid: GitObjectID) {
  enablePullRequestAutoMerge(input: { pullRequestId: $pullRequestId, mergeMethod: $mergeMethod, expectedHeadOid: $expectedHeadOid }) { pullRequest { number } }
}`;
const DISABLE_AUTO_MERGE_MUTATION = `mutation DisablePullRequestAutoMerge($pullRequestId: ID!) {
  disablePullRequestAutoMerge(input: { pullRequestId: $pullRequestId }) { pullRequest { number } }
}`;

const ALREADY_READY_PATTERN = /already (?:ready|marked)|not a draft/;
const ALREADY_DISABLED_PATTERN = /already disabled|not enabled|no auto-merge/;

const STATUS_CODES: Readonly<Record<number, string>> = {
  400: "bad_request",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  409: "conflict",
  422: "validation_failed",
  429: "rate_limited",
};

const noop = () => undefined;
/** Request logging would print the Authorization header at debug level. */
const SILENT_LOG = { debug: noop, info: noop, warn: noop, error: noop };

const JWT_PATTERN = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const PRIVATE_KEY_PATTERN =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;
/** Installation (`ghs_`), user, OAuth, refresh and fine-grained GitHub tokens. */
const GITHUB_TOKEN_PATTERN =
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g;

/** Strips known secrets and generic credential shapes from arbitrary text. */
const redactSecrets = (text: string, secrets: readonly string[]): string => {
  let redacted = text;
  for (const secret of secrets) {
    if (secret.length < 8) continue;
    redacted = redacted.split(secret).join("[redacted]");
  }
  return redacted
    .replace(PRIVATE_KEY_PATTERN, "[redacted-private-key]")
    .replace(JWT_PATTERN, "[redacted-jwt]")
    .replace(GITHUB_TOKEN_PATTERN, "[redacted-token]");
};

const unexpectedResponse = (context: string): GitHubError =>
  new GitHubError(`Unexpected response from GitHub while ${context}.`, {
    status: 502,
    code: "github_error",
  });

const invalidPathError = (path: string): GitHubError =>
  new GitHubError(`Rejected repository path "${path}".`, {
    status: 400,
    code: "invalid_path",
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

/** A commit may only contain published-post files; nothing else is writable. */
const assertWritablePath = (path: string): void => {
  if (!isSafeRepositoryPath(path) || !isPostContentPath(path)) {
    throw invalidPathError(path);
  }
};

const normalizeContentsPath = (path: string, allowRoot: boolean): string => {
  const trimmed = path.replace(/^\/+/, "").replace(/\/+$/, "");
  if (trimmed === "") {
    if (allowRoot) return "";
    throw invalidPathError(path);
  }
  if (!isSafeRepositoryPath(trimmed)) throw invalidPathError(path);
  return trimmed;
};

/** Raw contents are text (decoded) or binary (`ArrayBuffer`); re-encode both. */
const toBytes = (value: unknown): Uint8Array | null => {
  if (typeof value === "string") return new TextEncoder().encode(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
};

type OctokitHttpError = Error & {
  status: number;
  response?: { data?: unknown; headers?: Record<string, string> };
  request?: unknown;
};

/** Octokit raises `RequestError` (status + request) for GitHub failures. */
const isOctokitHttpError = (error: unknown): error is OctokitHttpError =>
  error instanceof Error &&
  typeof (error as { status?: unknown }).status === "number" &&
  "request" in error;

const isRetryableStatus = (status: number): boolean =>
  status === 429 || status === 408 || status >= 500;

const readMessage = (value: unknown): string =>
  typeof value === "object" && value !== null && "message" in value
    ? String((value as { message: unknown }).message)
    : "";

/**
 * HTTP-status policy for REST failures. Rate limiting is detected from the
 * status, the `x-ratelimit-remaining` header and the upstream message.
 */
const toHttpError = (error: OctokitHttpError, context: string): GitHubError => {
  const status = error.status;
  const githubMessage = readMessage(error.response?.data);
  const rateLimited =
    status === 429 ||
    (status === 403 &&
      (error.response?.headers?.["x-ratelimit-remaining"] === "0" ||
        /rate limit/i.test(githubMessage)));
  const detail = redactSecrets(githubMessage, []);

  return new GitHubError(
    `GitHub request failed while ${context} (status ${status})${
      detail ? `: ${detail}` : ""
    }`,
    {
      status,
      code: rateLimited
        ? "rate_limited"
        : (STATUS_CODES[status] ?? "github_error"),
      retryable: isRetryableStatus(status),
    },
  );
};

/** A fetch-level failure has no HTTP response, only a cause. */
const toNetworkError = (error: OctokitHttpError): GitHubError => {
  const detail =
    error.cause instanceof Error ? error.cause.message : error.message;
  return new GitHubError(
    detail ? `Could not reach GitHub: ${detail}` : "Could not reach GitHub.",
    { status: 502, code: "network_error", retryable: true },
  );
};

/**
 * GraphQL policy: GitHub reports domain failures as a 200 response with an
 * `errors` array whose message text is the only signal for the
 * `head_mismatch` / `already_exists` / `not_found` / `auto_merge_not_allowed` /
 * `rate_limited` codes, so this mapping is intentionally message-based.
 */
const toGraphQLError = (errors: readonly unknown[]): GitHubError => {
  const details =
    errors
      .map(readMessage)
      .filter((message) => message.length > 0)
      .join("; ") || "unknown GraphQL error";
  const message = redactSecrets(`GitHub GraphQL error: ${details}`, []);
  const lower = details.toLowerCase();

  if (
    /(expected ?head|expectedheadoid|headsha|head sha)/.test(lower) &&
    /match|mismatch|outdated|stale|changed/.test(lower)
  ) {
    return new GitHubError(message, { status: 409, code: "head_mismatch" });
  }
  if (/already exists|already_exists|already enabled/.test(lower)) {
    return new GitHubError(message, { status: 409, code: "already_exists" });
  }
  if (/not found|could not resolve/.test(lower)) {
    return new GitHubError(message, { status: 404, code: "not_found" });
  }
  if (/auto[- ]merge|not mergeable|not allowed/.test(lower)) {
    return new GitHubError(message, {
      status: 422,
      code: "auto_merge_not_allowed",
    });
  }
  if (/rate limit/.test(lower)) {
    return new GitHubError(message, {
      status: 429,
      code: "rate_limited",
      retryable: true,
    });
  }
  return new GitHubError(message, { status: 422, code: "github_error" });
};

type Rest = Octokit["rest"];
type PullRequestData = Awaited<ReturnType<Rest["pulls"]["get"]>>["data"];
type CheckRunData = Awaited<
  ReturnType<Rest["checks"]["listForRef"]>
>["data"]["check_runs"][number];
type ContentData = Awaited<ReturnType<Rest["repos"]["getContent"]>>["data"];
type DirectoryEntryData = Extract<ContentData, unknown[]>[number];

const mapCheckRun = (run: CheckRunData): GitHubCheckRun => ({
  name: run.name,
  status: run.status,
  conclusion: run.conclusion,
  detailsUrl: run.details_url,
  externalId: run.external_id,
  appSlug: run.app?.slug ?? null,
});

const mapDirectoryEntry = (
  entry: DirectoryEntryData,
): GitHubDirectoryEntry => ({
  name: entry.name,
  path: entry.path,
  type: entry.type,
  sha: entry.sha,
});

const mapPullRequestState = (
  pull: PullRequestData,
  fallbackNumber: number,
): GitHubPullRequestState => {
  const headSha = pull.head.sha;
  if (!headSha || !pull.html_url) {
    throw unexpectedResponse(`fetching pull request #${fallbackNumber}`);
  }
  return {
    number: pull.number,
    url: pull.html_url,
    state: pull.state === "closed" ? "closed" : "open",
    isDraft: pull.draft === true,
    merged: pull.merged === true,
    mergeCommitSha: pull.merge_commit_sha || null,
    headSha,
    autoMergeEnabled: Boolean(pull.auto_merge),
  };
};

/** Creates a GitHub client bound to one App installation and repository. */
export const createGitHubClient = (
  credentials: GitHubAppCredentials,
  fetchImpl: typeof fetch = globalThis.fetch,
): GitHubClient => {
  const repository = credentials.repository;
  const repositoryTarget = {
    owner: repository.owner,
    repo: repository.name,
  } as const;

  const sanitize = (text: string): string =>
    redactSecrets(text, [credentials.privateKeyPem]);

  const toGitHubError = (error: unknown, context: string): GitHubError => {
    if (error instanceof GitHubError) return error;
    if (error instanceof GraphqlResponseError) {
      return toGraphQLError(error.errors ?? []);
    }
    if (isOctokitHttpError(error)) {
      return error.response === undefined
        ? toNetworkError(error)
        : toHttpError(error, context);
    }
    const detail = error instanceof Error ? sanitize(error.message) : "";
    return new GitHubError(
      detail
        ? `Unexpected error while ${context}: ${detail}`
        : `Unexpected response from GitHub while ${context}.`,
      { status: 502, code: "github_error" },
    );
  };

  const call = async <Value>(
    context: string,
    operation: () => Promise<Value>,
  ): Promise<Value> => {
    try {
      return await operation();
    } catch (error) {
      throw toGitHubError(error, context);
    }
  };

  // Lazily constructed so bad App credentials surface as a `GitHubError` on the
  // first call instead of escaping `createGitHubClient` synchronously.
  let octokit: Octokit | null = null;
  let initializationError: GitHubError | null = null;

  const getOctokit = (): Octokit => {
    if (initializationError) throw initializationError;
    if (octokit) return octokit;
    try {
      const instance = new Octokit({
        authStrategy: createAppAuth,
        auth: {
          appId: credentials.appId,
          privateKey: credentials.privateKeyPem,
          installationId: credentials.installationId,
        },
        request: { fetch: fetchImpl },
        userAgent: GITHUB_USER_AGENT,
        log: SILENT_LOG,
      });
      instance.hook.wrap("request", (request, options) =>
        request({
          ...options,
          headers: {
            ...options.headers,
            "x-github-api-version": GITHUB_API_VERSION,
          },
        }),
      );
      octokit = instance;
      return instance;
    } catch (error) {
      initializationError = toGitHubError(
        error,
        "initializing the GitHub App authentication",
      );
      throw initializationError;
    }
  };

  const rest = () => getOctokit().rest;

  const graphql = async <Data>(
    context: string,
    query: string,
    variables: Record<string, unknown>,
  ): Promise<Data> =>
    call(context, () => getOctokit().graphql<Data>(query, variables));

  const fetchBranchHead = async (branch: string): Promise<string | null> => {
    const context = `fetching the head of branch "${branch}"`;
    try {
      const { data } = await call(context, () =>
        rest().git.getRef({
          ...repositoryTarget,
          ref: `heads/${branch}`,
        }),
      );
      return data.object.sha;
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) return null;
      throw error;
    }
  };

  const fetchPullRequest = async (
    pullRequestNumber: number,
  ): Promise<PullRequestData> => {
    const context = `fetching pull request #${pullRequestNumber}`;
    const { data } = await call(context, () =>
      rest().pulls.get({
        ...repositoryTarget,
        pull_number: pullRequestNumber,
      }),
    );
    return data;
  };

  const fetchPullRequestState = async (
    pullRequestNumber: number,
  ): Promise<GitHubPullRequestState> =>
    mapPullRequestState(
      await fetchPullRequest(pullRequestNumber),
      pullRequestNumber,
    );

  const fetchRawFile = async (
    path: string,
    ref: string | undefined,
    sha: string,
  ): Promise<GitHubRepositoryFile | null> => {
    const context = `fetching raw contents of "${path}"`;
    try {
      const { data } = await call(context, () =>
        rest().repos.getContent({
          ...repositoryTarget,
          path,
          ...(ref === undefined ? {} : { ref }),
          mediaType: { format: "raw" },
        }),
      );
      const bytes = toBytes(data);
      if (!bytes) throw unexpectedResponse(context);
      return { path, sha, contentBase64: toBase64(bytes) };
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) return null;
      throw error;
    }
  };

  return {
    getRepository: () => ({ owner: repository.owner, name: repository.name }),

    getBranchHead: fetchBranchHead,

    createCommitOnBranch: async (
      input: GitHubCommitInput,
    ): Promise<GitHubCommitResult> => {
      // Defense in depth: only published-post files are writable here.
      for (const addition of input.additions) assertWritablePath(addition.path);
      for (const path of input.deletions) assertWritablePath(path);

      const data = await graphql<{
        createCommitOnBranch?: {
          commit?: { oid?: string; url?: string | null } | null;
        } | null;
      }>("creating a commit on a branch", CREATE_COMMIT_ON_BRANCH_MUTATION, {
        input: {
          branch: {
            repositoryNameWithOwner: `${repository.owner}/${repository.name}`,
            branchName: input.branch,
          },
          message: {
            headline: input.headline,
            ...(input.body === undefined ? {} : { body: input.body }),
          },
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

      const commit = data.createCommitOnBranch?.commit;
      if (!commit?.oid) {
        throw unexpectedResponse("creating a commit on a branch");
      }
      // Read the ref back so a concurrent write cannot be mistaken for our head.
      const headSha = (await fetchBranchHead(input.branch)) ?? commit.oid;
      return { commitSha: commit.oid, url: commit.url ?? null, headSha };
    },

    createPullRequest: async (
      input: GitHubPullRequestInput,
    ): Promise<GitHubPullRequestResult> => {
      const context = "creating a pull request";
      const { data } = await call(context, () =>
        rest().pulls.create({
          ...repositoryTarget,
          title: input.title,
          body: input.body,
          head: input.head,
          base: input.base,
          draft: input.draft,
        }),
      );
      return {
        number: data.number,
        url: data.html_url,
        headSha: data.head.sha,
        isDraft: typeof data.draft === "boolean" ? data.draft : input.draft,
      };
    },

    markPullRequestReadyForReview: async (
      pullRequestNumber: number,
    ): Promise<GitHubPullRequestState> => {
      const pull = await fetchPullRequest(pullRequestNumber);
      // Idempotent: a PR that is already ready needs no mutation.
      if (pull.draft !== false) {
        try {
          await graphql(
            `marking pull request #${pullRequestNumber} ready for review`,
            MARK_READY_FOR_REVIEW_MUTATION,
            { pullRequestId: pull.node_id },
          );
        } catch (error) {
          // A concurrent mark-ready is not a failure.
          if (
            !(error instanceof GitHubError) ||
            !ALREADY_READY_PATTERN.test(error.message.toLowerCase())
          ) {
            throw error;
          }
        }
      }
      return fetchPullRequestState(pullRequestNumber);
    },

    enableAutoMerge: async ({
      pullRequestNumber,
      expectedHeadSha,
      mergeMethod,
    }): Promise<void> => {
      const pull = await fetchPullRequest(pullRequestNumber);
      const currentHeadSha = pull.head.sha;
      if (currentHeadSha !== expectedHeadSha) {
        throw new GitHubError(
          `Pull request #${pullRequestNumber} head moved to ${currentHeadSha} (expected ${expectedHeadSha}); refusing to enable auto-merge.`,
          { status: 409, code: "head_mismatch" },
        );
      }
      // Idempotent: auto-merge is already armed for the approved head SHA.
      if (pull.auto_merge) return;

      try {
        await graphql(
          `enabling auto-merge for pull request #${pullRequestNumber}`,
          ENABLE_AUTO_MERGE_MUTATION,
          {
            pullRequestId: pull.node_id,
            mergeMethod,
            expectedHeadOid: expectedHeadSha,
          },
        );
      } catch (error) {
        if (error instanceof GitHubError && error.code === "already_exists") {
          return;
        }
        throw error;
      }
    },

    disableAutoMerge: async (pullRequestNumber: number): Promise<void> => {
      const pull = await fetchPullRequest(pullRequestNumber);
      if (!pull.auto_merge) return;

      try {
        await graphql(
          `disabling auto-merge for pull request #${pullRequestNumber}`,
          DISABLE_AUTO_MERGE_MUTATION,
          { pullRequestId: pull.node_id },
        );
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
        const { data } = await call(context, () =>
          rest().checks.listForRef({
            ...repositoryTarget,
            ref,
            per_page: CHECK_RUNS_PAGE_SIZE,
            page,
          }),
        );
        checkRuns.push(...data.check_runs.map(mapCheckRun));
        if (data.check_runs.length < CHECK_RUNS_PAGE_SIZE) break;
        if (checkRuns.length >= data.total_count) break;
      }
      return checkRuns;
    },

    listDirectory: async (
      path: string,
      ref?: string,
    ): Promise<GitHubDirectoryEntry[]> => {
      const normalized = normalizeContentsPath(path, true);
      const context = `listing directory "${normalized || "/"}"`;
      let data: ContentData;
      try {
        ({ data } = await call(context, () =>
          rest().repos.getContent({
            ...repositoryTarget,
            path: normalized,
            ...(ref === undefined ? {} : { ref }),
          }),
        ));
      } catch (error) {
        if (error instanceof GitHubError && error.status === 404) return [];
        throw error;
      }
      const entries: DirectoryEntryData[] = Array.isArray(data) ? data : [data];
      return entries.map(mapDirectoryEntry);
    },

    getFile: async (
      path: string,
      ref?: string,
    ): Promise<GitHubRepositoryFile | null> => {
      const normalized = normalizeContentsPath(path, false);
      const context = `fetching file "${normalized}"`;
      let data: ContentData;
      try {
        ({ data } = await call(context, () =>
          rest().repos.getContent({
            ...repositoryTarget,
            path: normalized,
            ...(ref === undefined ? {} : { ref }),
          }),
        ));
      } catch (error) {
        if (error instanceof GitHubError && error.status === 404) return null;
        throw error;
      }
      if (Array.isArray(data)) {
        throw new GitHubError(
          `Path "${normalized}" is a directory, not a file.`,
          {
            status: 400,
            code: "invalid_path",
          },
        );
      }
      // The contents API wraps base64 output at 60 characters.
      const contents = "content" in data ? data.content : "";
      if (contents.length > 0) {
        return {
          path: data.path,
          sha: data.sha,
          contentBase64: contents.replace(/\s+/g, ""),
        };
      }
      if (data.size === 0) {
        return { path: data.path, sha: data.sha, contentBase64: "" };
      }
      // GitHub omits `content` for files larger than 1 MB; fetch raw bytes.
      return fetchRawFile(normalized, ref, data.sha);
    },
  };
};
