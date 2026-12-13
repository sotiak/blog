import { beforeAll, describe, expect, it } from "vitest";

import { createGitHubClient } from "../../../src/server/services/github/client";
import type { GitHubAppCredentials } from "../../../src/server/services/github/types";
import {
  GITHUB_GRAPHQL_URL,
  HEAD_SHA,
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
  pullRequestBody,
  repositoryApiPath,
  withTokenRoute,
} from "./fixtures";

const PR_NUMBER = 21;
const PR_NODE_ID = "PR_kwDOAutoMerge";
const PULL_URL = repositoryApiPath(`/pulls/${PR_NUMBER}`);

let credentials: GitHubAppCredentials;

beforeAll(async () => {
  const keys = await generateTestKeyPair();
  credentials = createTestCredentials(keys.privateKeyPem);
});

type AutoMergeFakeOptions = {
  pullRequest?: Record<string, unknown>;
  graphqlResponse?: unknown;
};

const createAutoMergeFake = ({
  pullRequest = pullRequestBody({
    number: PR_NUMBER,
    node_id: PR_NODE_ID,
    head: { sha: HEAD_SHA },
    auto_merge: null,
  }),
  graphqlResponse = graphqlData({
    enablePullRequestAutoMerge: { pullRequest: { number: PR_NUMBER } },
  }),
}: AutoMergeFakeOptions = {}) =>
  createFakeFetch(
    withTokenRoute((call) => {
      if (call.method === "GET" && call.url === PULL_URL) {
        return jsonResponse(pullRequest);
      }
      if (call.url === GITHUB_GRAPHQL_URL) {
        return jsonResponse(graphqlResponse);
      }
      throw new Error(`Unexpected request: ${call.method} ${call.url}`);
    }),
  );

const graphqlCall = (fake: ReturnType<typeof createAutoMergeFake>) => {
  const call = fake.calls.find((entry) => entry.url === GITHUB_GRAPHQL_URL);
  if (!call) throw new Error("Expected a GraphQL call.");
  return call;
};

describe("enableAutoMerge", () => {
  it("enables auto-merge for the approved head SHA", async () => {
    const fake = createAutoMergeFake();
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await client.enableAutoMerge({
      pullRequestNumber: PR_NUMBER,
      expectedHeadSha: HEAD_SHA,
      mergeMethod: "SQUASH",
    });

    expect(fake.calls).toHaveLength(3);
    const call = graphqlCall(fake);
    expect(bearerToken(call)).toBe(TEST_TOKEN);
    const body = jsonBody(call);
    expect(String(body.query)).toContain("enablePullRequestAutoMerge");
    expect(body.variables).toEqual({
      pullRequestId: PR_NODE_ID,
      mergeMethod: "SQUASH",
      expectedHeadOid: HEAD_SHA,
    });
  });

  it("refuses to enable auto-merge when the head moved", async () => {
    const fake = createAutoMergeFake({
      pullRequest: pullRequestBody({
        number: PR_NUMBER,
        node_id: PR_NODE_ID,
        head: { sha: OTHER_SHA },
        auto_merge: null,
      }),
    });
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(
      client.enableAutoMerge({
        pullRequestNumber: PR_NUMBER,
        expectedHeadSha: HEAD_SHA,
        mergeMethod: "SQUASH",
      }),
    );

    expect(error.code).toBe("head_mismatch");
    expect(error.status).toBe(409);
    expect(error.retryable).toBe(false);
    expect(error.message).toContain(OTHER_SHA);
    // The mutation must never be attempted.
    expect(fake.calls.some((call) => call.url === GITHUB_GRAPHQL_URL)).toBe(
      false,
    );
  });

  it("is idempotent when auto-merge is already enabled for the same head", async () => {
    const fake = createAutoMergeFake({
      pullRequest: pullRequestBody({
        number: PR_NUMBER,
        node_id: PR_NODE_ID,
        head: { sha: HEAD_SHA },
        auto_merge: { enabled_by: { login: "sotiak" } },
      }),
    });
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await expect(
      client.enableAutoMerge({
        pullRequestNumber: PR_NUMBER,
        expectedHeadSha: HEAD_SHA,
        mergeMethod: "SQUASH",
      }),
    ).resolves.toBeUndefined();

    expect(fake.calls.some((call) => call.url === GITHUB_GRAPHQL_URL)).toBe(
      false,
    );
  });

  it("maps GraphQL auto-merge restrictions", async () => {
    const fake = createAutoMergeFake({
      graphqlResponse: graphqlErrors([
        "Auto merge is not allowed for this repository",
      ]),
    });
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(
      client.enableAutoMerge({
        pullRequestNumber: PR_NUMBER,
        expectedHeadSha: HEAD_SHA,
        mergeMethod: "SQUASH",
      }),
    );

    expect(error.code).toBe("auto_merge_not_allowed");
    expect(error.retryable).toBe(false);
  });

  it("maps a GraphQL expected-head mismatch", async () => {
    const fake = createAutoMergeFake({
      graphqlResponse: graphqlErrors([
        "Expected head oid does not match the current head",
      ]),
    });
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(
      client.enableAutoMerge({
        pullRequestNumber: PR_NUMBER,
        expectedHeadSha: HEAD_SHA,
        mergeMethod: "SQUASH",
      }),
    );

    expect(error.code).toBe("head_mismatch");
  });

  it("treats an already-enabled GraphQL error as success", async () => {
    const fake = createAutoMergeFake({
      graphqlResponse: graphqlErrors(["Auto-merge is already enabled"]),
    });
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await expect(
      client.enableAutoMerge({
        pullRequestNumber: PR_NUMBER,
        expectedHeadSha: HEAD_SHA,
        mergeMethod: "SQUASH",
      }),
    ).resolves.toBeUndefined();
  });
});

describe("disableAutoMerge", () => {
  it("disables auto-merge through GraphQL", async () => {
    const fake = createAutoMergeFake({
      pullRequest: pullRequestBody({
        number: PR_NUMBER,
        node_id: PR_NODE_ID,
        head: { sha: HEAD_SHA },
        auto_merge: { enabled_by: { login: "sotiak" } },
      }),
      graphqlResponse: graphqlData({
        disablePullRequestAutoMerge: { pullRequest: { number: PR_NUMBER } },
      }),
    });
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await client.disableAutoMerge(PR_NUMBER);

    expect(fake.calls).toHaveLength(3);
    const body = jsonBody(graphqlCall(fake));
    expect(String(body.query)).toContain("disablePullRequestAutoMerge");
    expect(body.variables).toEqual({ pullRequestId: PR_NODE_ID });
  });

  it("does nothing when auto-merge is already off", async () => {
    const fake = createAutoMergeFake();
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await client.disableAutoMerge(PR_NUMBER);

    expect(fake.calls).toHaveLength(2);
    expect(fake.calls.some((call) => call.url === GITHUB_GRAPHQL_URL)).toBe(
      false,
    );
  });

  it("tolerates an already-disabled GraphQL error", async () => {
    const fake = createAutoMergeFake({
      pullRequest: pullRequestBody({
        number: PR_NUMBER,
        node_id: PR_NODE_ID,
        head: { sha: HEAD_SHA },
        auto_merge: { enabled_by: { login: "sotiak" } },
      }),
      graphqlResponse: graphqlErrors(["Auto merge is not enabled"]),
    });
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await expect(client.disableAutoMerge(PR_NUMBER)).resolves.toBeUndefined();
  });
});
