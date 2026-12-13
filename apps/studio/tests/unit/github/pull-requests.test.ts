import { beforeAll, describe, expect, it } from "vitest";

import { createGitHubClient } from "../../../src/server/services/github/client";
import type { GitHubAppCredentials } from "../../../src/server/services/github/types";
import {
  GITHUB_GRAPHQL_URL,
  HEAD_SHA,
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
  type TestKeyPair,
} from "./fixtures";

const PR_NUMBER = 12;
const PR_URL = `https://github.com/sotiak/blog/pull/${PR_NUMBER}`;
const PR_NODE_ID = "PR_kwDOExample";
const PULLS_URL = repositoryApiPath("/pulls");
const PULL_URL = repositoryApiPath(`/pulls/${PR_NUMBER}`);
const BRANCH = "studio/posts/hello";

let credentials: GitHubAppCredentials;

beforeAll(async () => {
  const keys: TestKeyPair = await generateTestKeyPair();
  credentials = createTestCredentials(keys.privateKeyPem);
});

const pullRequestResult = (
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => ({
  number: PR_NUMBER,
  html_url: PR_URL,
  head: { sha: HEAD_SHA },
  draft: false,
  ...overrides,
});

describe("createPullRequest", () => {
  it("creates a draft pull request and maps the response", async () => {
    const fake = createFakeFetch(
      withTokenRoute((call) => {
        if (call.method === "POST" && call.url === PULLS_URL) {
          return jsonResponse(pullRequestResult({ draft: true }));
        }
        throw new Error(`Unexpected request: ${call.method} ${call.url}`);
      }),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const result = await client.createPullRequest({
      title: "Hello post",
      body: "Adds the hello post.",
      head: BRANCH,
      base: "master",
      draft: true,
    });

    expect(fake.calls).toHaveLength(2);
    const request = fake.calls[1];
    expect(request.method).toBe("POST");
    expect(request.url).toBe(PULLS_URL);
    expect(bearerToken(request)).toBe(TEST_TOKEN);
    expect(jsonBody(request)).toEqual({
      title: "Hello post",
      body: "Adds the hello post.",
      head: BRANCH,
      base: "master",
      draft: true,
    });

    expect(result).toEqual({
      number: PR_NUMBER,
      url: PR_URL,
      headSha: HEAD_SHA,
      isDraft: true,
    });
  });

  it("falls back to the requested draft flag when GitHub omits it", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse({
          number: PR_NUMBER,
          html_url: PR_URL,
          head: { sha: HEAD_SHA },
        }),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const result = await client.createPullRequest({
      title: "Hello post",
      body: "",
      head: BRANCH,
      base: "master",
      draft: false,
    });

    expect(result.isDraft).toBe(false);
  });

  it("surfaces GitHub validation failures", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse(
          { message: "Validation Failed", errors: [{ code: "custom" }] },
          422,
        ),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(
      client.createPullRequest({
        title: "Hello post",
        body: "",
        head: BRANCH,
        base: "master",
        draft: true,
      }),
    );

    expect(error.status).toBe(422);
    expect(error.code).toBe("validation_failed");
    expect(error.message).toContain("Validation Failed");
  });
});

describe("updatePullRequest", () => {
  it("patches only the provided fields", async () => {
    const fake = createFakeFetch(
      withTokenRoute((call) => {
        if (call.method === "PATCH" && call.url === PULL_URL) {
          return jsonResponse(
            pullRequestResult({ title: "New title", draft: true }),
          );
        }
        throw new Error(`Unexpected request: ${call.method} ${call.url}`);
      }),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const result = await client.updatePullRequest({
      number: PR_NUMBER,
      title: "New title",
    });

    expect(fake.calls).toHaveLength(2);
    expect(fake.calls[1].method).toBe("PATCH");
    expect(fake.calls[1].url).toBe(PULL_URL);
    expect(jsonBody(fake.calls[1])).toEqual({ title: "New title" });
    expect(result).toEqual({
      number: PR_NUMBER,
      url: PR_URL,
      headSha: HEAD_SHA,
      isDraft: true,
    });
  });

  it("sends title and body when both are provided", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() => jsonResponse(pullRequestResult({ draft: true }))),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await client.updatePullRequest({
      number: PR_NUMBER,
      title: "New title",
      body: "New body",
    });

    expect(jsonBody(fake.calls[1])).toEqual({
      title: "New title",
      body: "New body",
    });
  });
});

describe("markPullRequestReadyForReview", () => {
  const setup = () => {
    let pullRequestReads = 0;
    return createFakeFetch(
      withTokenRoute((call) => {
        if (call.method === "GET" && call.url === PULL_URL) {
          pullRequestReads += 1;
          return jsonResponse(
            pullRequestBody({
              number: PR_NUMBER,
              html_url: PR_URL,
              node_id: PR_NODE_ID,
              draft: pullRequestReads === 1,
            }),
          );
        }
        if (call.url === GITHUB_GRAPHQL_URL) {
          return jsonResponse(
            graphqlData({
              markPullRequestReadyForReview: {
                pullRequest: {
                  number: PR_NUMBER,
                  url: PR_URL,
                  isDraft: false,
                  headRefOid: HEAD_SHA,
                  state: "OPEN",
                },
              },
            }),
          );
        }
        throw new Error(`Unexpected request: ${call.method} ${call.url}`);
      }),
    );
  };

  it("marks the PR ready with GraphQL and returns the fresh state", async () => {
    const fake = setup();
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const state = await client.markPullRequestReadyForReview(PR_NUMBER);

    // Token -> GET PR for node_id -> GraphQL mutation -> GET full state.
    expect(fake.calls).toHaveLength(4);
    const graphqlCall = fake.calls[2];
    expect(graphqlCall.url).toBe(GITHUB_GRAPHQL_URL);
    const body = jsonBody(graphqlCall);
    expect(String(body.query)).toContain("markPullRequestReadyForReview");
    expect(body.variables).toEqual({ pullRequestId: PR_NODE_ID });

    expect(state).toEqual({
      number: PR_NUMBER,
      url: PR_URL,
      state: "open",
      isDraft: false,
      merged: false,
      mergeCommitSha: null,
      headSha: HEAD_SHA,
      autoMergeEnabled: false,
    });
  });

  it("treats an already-ready PR as success", async () => {
    const fake = createFakeFetch(
      withTokenRoute((call) => {
        if (call.method === "GET" && call.url === PULL_URL) {
          return jsonResponse(
            pullRequestBody({
              number: PR_NUMBER,
              html_url: PR_URL,
              node_id: PR_NODE_ID,
              draft: false,
            }),
          );
        }
        if (call.url === GITHUB_GRAPHQL_URL) {
          return jsonResponse(
            graphqlErrors(["Pull request is already ready for review"]),
          );
        }
        throw new Error(`Unexpected request: ${call.method} ${call.url}`);
      }),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await expect(
      client.markPullRequestReadyForReview(PR_NUMBER),
    ).resolves.toMatchObject({ number: PR_NUMBER, isDraft: false });
  });

  it("propagates unrelated GraphQL failures", async () => {
    const fake = createFakeFetch(
      withTokenRoute((call) => {
        if (call.method === "GET" && call.url === PULL_URL) {
          return jsonResponse(
            pullRequestBody({
              number: PR_NUMBER,
              html_url: PR_URL,
              node_id: PR_NODE_ID,
            }),
          );
        }
        return jsonResponse(graphqlErrors(["Something unexpected happened"]));
      }),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(
      client.markPullRequestReadyForReview(PR_NUMBER),
    );

    expect(error.code).toBe("github_error");
    expect(error.message).toContain("Something unexpected happened");
  });
});
