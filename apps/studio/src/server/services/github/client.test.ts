import { generateKeyPairSync } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

import { createGitHubClient } from "./client";
import { GitHubError, type GitHubAppCredentials } from "./types";

/**
 * Behavioral tests for the Octokit adapter. Only repository policy is pinned
 * here (redaction, error codes, idempotency, path allowlist); GitHub protocol
 * details belong to Octokit and the integration tests are the oracle.
 */

const TOKEN = "ghs_testInstallationToken0123456789abcdef";
const INSTALLATION_ID = "7890123";
const REPOSITORY = { owner: "sotiak", name: "blog" } as const;
const API = "https://api.github.com";
const TOKEN_URL = `${API}/app/installations/${INSTALLATION_ID}/access_tokens`;
const GRAPHQL_URL = `${API}/graphql`;
const PULL_URL = `${API}/repos/${REPOSITORY.owner}/${REPOSITORY.name}/pulls/7`;
const HEAD_SHA = "a".repeat(40);
const OTHER_SHA = "b".repeat(40);
const COMMIT_SHA = "c".repeat(40);

let privateKeyPem: string;
let credentials: GitHubAppCredentials;

beforeAll(() => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  privateKeyPem = privateKey
    .export({ type: "pkcs8", format: "pem" })
    .toString();
  credentials = {
    appId: "123456",
    privateKeyPem,
    installationId: INSTALLATION_ID,
    repository: { ...REPOSITORY },
  };
});

type RecordedCall = {
  url: string;
  headers: Record<string, string>;
  body: unknown;
};
type Handler = (call: RecordedCall) => Response | Promise<Response>;

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

/** Records requests and answers the installation-token exchange automatically. */
const createTestClient = (
  handler: Handler,
  options: { tokenResponse?: () => Response } = {},
) => {
  const calls: RecordedCall[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const call: RecordedCall = {
      url,
      headers: Object.fromEntries(
        Object.entries(init?.headers ?? {}).map(([key, value]) => [
          key.toLowerCase(),
          String(value),
        ]),
      ),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    };
    calls.push(call);
    if (url === TOKEN_URL) {
      return (
        options.tokenResponse?.() ??
        jsonResponse(
          {
            token: TOKEN,
            expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          },
          201,
        )
      );
    }
    return handler(call);
  };

  return { client: createGitHubClient(credentials, fetchImpl), calls };
};

const pullRequest = (
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => ({
  number: 7,
  html_url: PULL_URL,
  state: "open",
  draft: true,
  merged: false,
  merge_commit_sha: null,
  node_id: "PR_kwDOExample",
  auto_merge: null,
  head: { sha: HEAD_SHA },
  ...overrides,
});

const captureError = async (
  promise: Promise<unknown>,
): Promise<GitHubError> => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GitHubError);
    return error as GitHubError;
  }
  throw new Error("Expected the promise to reject with a GitHubError.");
};

const graphqlCall = (calls: readonly RecordedCall[]): RecordedCall => {
  const call = calls.find((entry) => entry.url === GRAPHQL_URL);
  if (!call) throw new Error("Expected a GraphQL call.");
  return call;
};

describe("authentication", () => {
  it("mints and caches an installation token through the injected fetch", async () => {
    const { client, calls } = createTestClient(() =>
      jsonResponse({ object: { sha: HEAD_SHA } }),
    );

    await client.getBranchHead("master");
    await client.getBranchHead("master");

    expect(calls.filter((call) => call.url === TOKEN_URL)).toHaveLength(1);
    expect(
      calls.find((call) => call.url.includes("/git/ref/"))?.headers
        .authorization,
    ).toBe(`token ${TOKEN}`);
  });

  it("never leaks the installation token or private key in errors", async () => {
    const { client } = createTestClient(() =>
      jsonResponse(
        { message: `denied for ${TOKEN} with ${privateKeyPem}` },
        500,
      ),
    );

    const error = await captureError(client.getPullRequest(7));

    expect(error.status).toBe(500);
    expect(error.retryable).toBe(true);
    expect(error.message).not.toContain(TOKEN);
    expect(error.message).not.toContain(privateKeyPem);
    expect(error.message).toContain("[redacted");
  });
});

describe("error mapping", () => {
  it.each([
    { status: 403, code: "forbidden", retryable: false },
    { status: 404, code: "not_found", retryable: false },
    { status: 409, code: "conflict", retryable: false },
    { status: 422, code: "validation_failed", retryable: false },
    { status: 429, code: "rate_limited", retryable: true },
    { status: 500, code: "github_error", retryable: true },
  ])(
    "maps HTTP $status to $code (retryable=$retryable)",
    async ({ status, code, retryable }) => {
      const { client } = createTestClient(() =>
        jsonResponse({ message: `upstream ${status}` }, status),
      );

      const error = await captureError(client.getPullRequest(7));

      expect(error.status).toBe(status);
      expect(error.code).toBe(code);
      expect(error.retryable).toBe(retryable);
      expect(error.message).toContain(`upstream ${status}`);
    },
  );

  it("maps a rejected installation token exchange to 401 unauthorized", async () => {
    const { client } = createTestClient(
      () => jsonResponse({ message: "not reached" }, 500),
      {
        tokenResponse: () => jsonResponse({ message: "Bad credentials" }, 401),
      },
    );

    const error = await captureError(client.getPullRequest(7));

    expect(error.status).toBe(401);
    expect(error.code).toBe("unauthorized");
  });

  it("classifies rate-limited 403 responses as rate_limited", async () => {
    const { client } = createTestClient(
      () =>
        new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
          status: 403,
          headers: {
            "content-type": "application/json",
            "x-ratelimit-remaining": "0",
          },
        }),
    );

    expect((await captureError(client.getPullRequest(7))).code).toBe(
      "rate_limited",
    );
  });

  it("maps GraphQL head mismatches to 409 head_mismatch", async () => {
    const { client } = createTestClient((call) =>
      call.url === PULL_URL
        ? jsonResponse(pullRequest())
        : jsonResponse({
            errors: [
              { message: "Expected head oid does not match the current head" },
            ],
          }),
    );

    const error = await captureError(
      client.enableAutoMerge({
        pullRequestNumber: 7,
        expectedHeadSha: HEAD_SHA,
        mergeMethod: "SQUASH",
      }),
    );

    expect(error.code).toBe("head_mismatch");
    expect(error.status).toBe(409);
  });
});

describe("auto-merge", () => {
  it("refuses to enable auto-merge when the head moved", async () => {
    const { client, calls } = createTestClient(() =>
      jsonResponse(pullRequest({ head: { sha: OTHER_SHA } })),
    );

    const error = await captureError(
      client.enableAutoMerge({
        pullRequestNumber: 7,
        expectedHeadSha: HEAD_SHA,
        mergeMethod: "SQUASH",
      }),
    );

    expect(error.code).toBe("head_mismatch");
    expect(error.status).toBe(409);
    expect(calls.some((call) => call.url === GRAPHQL_URL)).toBe(false);
  });

  it("passes the approved head SHA and skips an already armed PR", async () => {
    const pending = createTestClient((call) =>
      call.url === PULL_URL
        ? jsonResponse(pullRequest())
        : jsonResponse({ data: { enablePullRequestAutoMerge: {} } }),
    );
    await pending.client.enableAutoMerge({
      pullRequestNumber: 7,
      expectedHeadSha: HEAD_SHA,
      mergeMethod: "SQUASH",
    });
    const variables = (
      graphqlCall(pending.calls).body as {
        variables?: Record<string, unknown>;
      }
    ).variables;
    expect(variables).toEqual({
      pullRequestId: "PR_kwDOExample",
      mergeMethod: "SQUASH",
      expectedHeadOid: HEAD_SHA,
    });

    const armed = createTestClient(() =>
      jsonResponse(
        pullRequest({ auto_merge: { enabled_by: { login: "sotiak" } } }),
      ),
    );
    await armed.client.enableAutoMerge({
      pullRequestNumber: 7,
      expectedHeadSha: HEAD_SHA,
      mergeMethod: "SQUASH",
    });
    expect(armed.calls.some((call) => call.url === GRAPHQL_URL)).toBe(false);
  });

  it("tolerates an already-enabled GraphQL error", async () => {
    const { client } = createTestClient((call) =>
      call.url === PULL_URL
        ? jsonResponse(pullRequest())
        : jsonResponse({
            errors: [{ message: "Auto-merge is already enabled" }],
          }),
    );

    await expect(
      client.enableAutoMerge({
        pullRequestNumber: 7,
        expectedHeadSha: HEAD_SHA,
        mergeMethod: "SQUASH",
      }),
    ).resolves.toBeUndefined();
  });
});

describe("markPullRequestReadyForReview", () => {
  it("is idempotent when the pull request is already ready", async () => {
    const { client, calls } = createTestClient(() =>
      jsonResponse(pullRequest({ draft: false })),
    );

    await expect(
      client.markPullRequestReadyForReview(7),
    ).resolves.toMatchObject({ number: 7, isDraft: false });
    expect(calls.some((call) => call.url === GRAPHQL_URL)).toBe(false);
  });
});

describe("getCheckRuns", () => {
  const checkRunsPage = (totalCount: number) =>
    jsonResponse({
      total_count: totalCount,
      check_runs: Array.from({ length: 100 }, (_, index) => ({
        name: `check-${index}`,
        status: "completed",
        conclusion: "success",
        details_url: `https://example.com/${index}`,
        external_id: String(index),
        app: { slug: "github-actions" },
      })),
    });

  it("caps pagination at five pages and stops at total_count", async () => {
    const capped = createTestClient(() => checkRunsPage(600));
    expect(await capped.client.getCheckRuns(COMMIT_SHA)).toHaveLength(500);
    expect(
      capped.calls.filter((call) => call.url.includes("/check-runs")),
    ).toHaveLength(5);

    const complete = createTestClient(() => checkRunsPage(100));
    expect(await complete.client.getCheckRuns(COMMIT_SHA)).toHaveLength(100);
    expect(
      complete.calls.filter((call) => call.url.includes("/check-runs")),
    ).toHaveLength(1);
  });
});

describe("repository reads", () => {
  it("returns null for a missing branch and a missing file", async () => {
    const { client } = createTestClient(() =>
      jsonResponse({ message: "Not Found" }, 404),
    );

    await expect(client.getBranchHead("missing")).resolves.toBeNull();
    await expect(
      client.getFile("content/posts/missing/index.md"),
    ).resolves.toBeNull();
  });

  it("returns base64 contents and rejects a directory response", async () => {
    const file = createTestClient(() =>
      jsonResponse({
        type: "file",
        path: "content/posts/hello/index.md",
        sha: "file-sha",
        size: 5,
        encoding: "base64",
        content: "aGVs\nbG8=\n",
      }),
    );
    await expect(
      file.client.getFile("content/posts/hello/index.md"),
    ).resolves.toEqual({
      path: "content/posts/hello/index.md",
      sha: "file-sha",
      contentBase64: "aGVsbG8=",
    });

    const directory = createTestClient(() =>
      jsonResponse([
        { name: "index.md", path: "dir/index.md", type: "file", sha: "s" },
      ]),
    );
    expect(
      (await captureError(directory.client.getFile("content/posts/hello")))
        .code,
    ).toBe("invalid_path");
  });
});

describe("createCommitOnBranch", () => {
  const commit = (path: string) => ({
    branch: "studio/posts/hello",
    expectedHeadOid: HEAD_SHA,
    headline: "Publish hello",
    additions: [{ path, contentsBase64: "aGVsbG8=" }],
    deletions: [],
  });

  it("rejects files outside the published-post allowlist before any request", async () => {
    const { client, calls } = createTestClient(() =>
      jsonResponse({ message: "not reached" }, 500),
    );

    const error = await captureError(
      client.createCommitOnBranch(commit("package.json")),
    );

    expect(error.code).toBe("invalid_path");
    expect(calls).toHaveLength(0);
  });

  it("commits post files with the expected head and reads the branch head back", async () => {
    const { client, calls } = createTestClient((call) =>
      call.url === GRAPHQL_URL
        ? jsonResponse({
            data: {
              createCommitOnBranch: {
                commit: {
                  oid: COMMIT_SHA,
                  url: `${API}/commits/${COMMIT_SHA}`,
                },
              },
            },
          })
        : jsonResponse({ object: { sha: COMMIT_SHA } }),
    );

    await expect(
      client.createCommitOnBranch(commit("content/posts/hello/index.md")),
    ).resolves.toEqual({
      commitSha: COMMIT_SHA,
      url: `${API}/commits/${COMMIT_SHA}`,
      headSha: COMMIT_SHA,
    });
    const input = (
      graphqlCall(calls).body as {
        variables?: { input?: Record<string, unknown> };
      }
    ).variables?.input;
    expect(input).toMatchObject({
      expectedHeadOid: HEAD_SHA,
      fileChanges: {
        additions: [
          { path: "content/posts/hello/index.md", contents: "aGVsbG8=" },
        ],
      },
    });
  });
});
