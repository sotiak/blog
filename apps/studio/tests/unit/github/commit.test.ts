import { beforeAll, describe, expect, it } from "vitest";

import { createGitHubClient } from "../../../src/server/services/github/client";
import type { GitHubAppCredentials } from "../../../src/server/services/github/types";
import {
  GITHUB_GRAPHQL_URL,
  HEAD_SHA,
  NEXT_SHA,
  OTHER_SHA,
  TEST_TOKEN,
  bearerToken,
  captureGitHubError,
  createFakeFetch,
  createTestCredentials,
  generateTestKeyPair,
  graphqlData,
  graphqlErrors,
  jsonBody,
  jsonResponse,
  repositoryApiPath,
  withTokenRoute,
} from "./fixtures";

const COMMIT_URL = `https://github.com/sotiak/blog/commit/${NEXT_SHA}`;
const BRANCH = "studio/posts/hello";
const BRANCH_HEAD_URL = repositoryApiPath(`/git/ref/heads/${BRANCH}`);

let credentials: GitHubAppCredentials;

beforeAll(async () => {
  const keys = await generateTestKeyPair();
  credentials = createTestCredentials(keys.privateKeyPem);
});

const createCommitFake = () =>
  createFakeFetch(
    withTokenRoute((call) => {
      if (call.url === GITHUB_GRAPHQL_URL) {
        return jsonResponse(
          graphqlData({
            createCommitOnBranch: {
              commit: { oid: NEXT_SHA, url: COMMIT_URL },
            },
          }),
        );
      }
      if (call.url === BRANCH_HEAD_URL) {
        return jsonResponse({ object: { sha: OTHER_SHA } });
      }
      throw new Error(`Unexpected request: ${call.method} ${call.url}`);
    }),
  );

describe("createCommitOnBranch", () => {
  it("sends the GraphQL mutation with expected head and file changes", async () => {
    const fake = createCommitFake();
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const result = await client.createCommitOnBranch({
      branch: BRANCH,
      expectedHeadOid: HEAD_SHA,
      headline: "publish: hello",
      body: "Adds the hello post.",
      additions: [
        {
          path: "content/posts/hello/index.md",
          contentsBase64: "aGVsbG8=",
        },
      ],
      deletions: ["content/posts/old/index.md"],
    });

    // Token -> GraphQL mutation -> branch head read.
    expect(fake.calls).toHaveLength(3);
    const graphqlCall = fake.calls[1];
    expect(graphqlCall.url).toBe(GITHUB_GRAPHQL_URL);
    expect(graphqlCall.method).toBe("POST");
    expect(bearerToken(graphqlCall)).toBe(TEST_TOKEN);

    const body = jsonBody(graphqlCall);
    expect(typeof body.query).toBe("string");
    expect(String(body.query)).toContain("createCommitOnBranch");
    expect(String(body.query)).toContain("CreateCommitOnBranchInput");
    expect(body.variables).toEqual({
      input: {
        branch: {
          repositoryNameWithOwner: "sotiak/blog",
          branchName: BRANCH,
        },
        message: {
          headline: "publish: hello",
          body: "Adds the hello post.",
        },
        fileChanges: {
          additions: [
            {
              path: "content/posts/hello/index.md",
              contents: "aGVsbG8=",
            },
          ],
          deletions: [{ path: "content/posts/old/index.md" }],
        },
        expectedHeadOid: HEAD_SHA,
      },
    });

    expect(fake.calls[2].url).toBe(BRANCH_HEAD_URL);
    expect(result).toEqual({
      commitSha: NEXT_SHA,
      url: COMMIT_URL,
      headSha: OTHER_SHA,
    });
  });

  it("omits the commit body when it is not provided", async () => {
    const fake = createCommitFake();
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await client.createCommitOnBranch({
      branch: BRANCH,
      expectedHeadOid: HEAD_SHA,
      headline: "publish: hello",
      additions: [],
      deletions: [],
    });

    const variables = jsonBody(fake.calls[1]).variables as {
      input: { message: Record<string, unknown> };
    };
    expect(variables.input.message).toEqual({ headline: "publish: hello" });
  });

  it("falls back to the commit oid when the branch ref has disappeared", async () => {
    const fake = createFakeFetch(
      withTokenRoute((call) => {
        if (call.url === GITHUB_GRAPHQL_URL) {
          return jsonResponse(
            graphqlData({
              createCommitOnBranch: {
                commit: { oid: NEXT_SHA, url: null },
              },
            }),
          );
        }
        return jsonResponse({ message: "Not Found" }, 404);
      }),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const result = await client.createCommitOnBranch({
      branch: BRANCH,
      expectedHeadOid: HEAD_SHA,
      headline: "publish: hello",
      additions: [],
      deletions: [],
    });

    expect(result).toEqual({
      commitSha: NEXT_SHA,
      url: null,
      headSha: NEXT_SHA,
    });
  });

  it.each([
    "../../etc/passwd",
    "content/posts/../../secrets.md",
    "/etc/passwd",
    "content\\posts\\hello.md",
    "content/posts/./hello.md",
  ])(
    "rejects the unsafe addition path %s before calling GitHub",
    async (path) => {
      const fake = createCommitFake();
      const client = createGitHubClient(credentials, fake.fetchImpl);

      const error = await captureGitHubError(
        client.createCommitOnBranch({
          branch: BRANCH,
          expectedHeadOid: HEAD_SHA,
          headline: "publish: hello",
          additions: [{ path, contentsBase64: "aGVsbG8=" }],
          deletions: [],
        }),
      );

      expect(error.code).toBe("invalid_path");
      expect(error.status).toBe(400);
      expect(error.retryable).toBe(false);
      // No token was even requested.
      expect(fake.calls).toHaveLength(0);
    },
  );

  it("rejects unsafe deletion paths before calling GitHub", async () => {
    const fake = createCommitFake();
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(
      client.createCommitOnBranch({
        branch: BRANCH,
        expectedHeadOid: HEAD_SHA,
        headline: "publish: hello",
        additions: [],
        deletions: ["content/posts/../../etc/passwd"],
      }),
    );

    expect(error.code).toBe("invalid_path");
    expect(fake.calls).toHaveLength(0);
  });

  it("maps GraphQL errors to a head mismatch without leaking the token", async () => {
    const fake = createFakeFetch(
      withTokenRoute((call) => {
        if (call.url === GITHUB_GRAPHQL_URL) {
          return jsonResponse(
            graphqlErrors([
              `expectedHeadOid ${HEAD_SHA} does not match the current head for token ${TEST_TOKEN}`,
            ]),
          );
        }
        return jsonResponse({ object: { sha: HEAD_SHA } });
      }),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(
      client.createCommitOnBranch({
        branch: BRANCH,
        expectedHeadOid: HEAD_SHA,
        headline: "publish: hello",
        additions: [],
        deletions: [],
      }),
    );

    expect(error.code).toBe("head_mismatch");
    expect(error.status).toBe(409);
    expect(error.retryable).toBe(false);
    expect(error.message).not.toContain(TEST_TOKEN);
    expect(error.message).toContain("[redacted]");
  });

  it("rejects a GraphQL response without a commit", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse(graphqlData({ createCommitOnBranch: null })),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(
      client.createCommitOnBranch({
        branch: BRANCH,
        expectedHeadOid: HEAD_SHA,
        headline: "publish: hello",
        additions: [],
        deletions: [],
      }),
    );

    expect(error.code).toBe("github_error");
    expect(error.message).toContain("Unexpected response from GitHub");
  });
});
