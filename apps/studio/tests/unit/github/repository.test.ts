import { beforeAll, describe, expect, it } from "vitest";

import { createGitHubClient } from "../../../src/server/services/github/client";
import type { GitHubAppCredentials } from "../../../src/server/services/github/types";
import {
  HEAD_SHA,
  NEXT_SHA,
  TEST_REPOSITORY,
  captureGitHubError,
  createFakeFetch,
  createTestCredentials,
  generateTestKeyPair,
  jsonResponse,
  pullRequestBody,
  repositoryApiPath,
  withTokenRoute,
} from "./fixtures";

const PULL_URL = repositoryApiPath("/pulls/31");

let credentials: GitHubAppCredentials;

beforeAll(async () => {
  const keys = await generateTestKeyPair();
  credentials = createTestCredentials(keys.privateKeyPem);
});

describe("getRepository", () => {
  it("returns the configured repository coordinates", () => {
    const fake = createFakeFetch(() => jsonResponse({}));
    const client = createGitHubClient(credentials, fake.fetchImpl);

    expect(client.getRepository()).toEqual({
      owner: TEST_REPOSITORY.owner,
      name: TEST_REPOSITORY.name,
    });
    expect(fake.calls).toHaveLength(0);
  });
});

describe("getBranchHead", () => {
  it("reads the branch ref and maps object.sha", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse({
          ref: "refs/heads/studio/posts/hello",
          object: { sha: HEAD_SHA, type: "commit" },
        }),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await expect(client.getBranchHead("studio/posts/hello")).resolves.toBe(
      HEAD_SHA,
    );
    expect(fake.calls[1].url).toBe(
      repositoryApiPath("/git/ref/heads/studio/posts/hello"),
    );
  });

  it("returns null for a missing branch", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() => jsonResponse({ message: "Not Found" }, 404)),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await expect(client.getBranchHead("studio/missing")).resolves.toBeNull();
  });

  it("maps branch read failures", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() => jsonResponse({ message: "Server Error" }, 500)),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(client.getBranchHead("master"));

    expect(error.status).toBe(500);
    expect(error.code).toBe("github_error");
    expect(error.retryable).toBe(true);
    expect(error.message).toContain("Server Error");
  });

  it("rejects a branch ref without a SHA", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() => jsonResponse({ object: {} })),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(client.getBranchHead("master"));

    expect(error.code).toBe("github_error");
    expect(error.message).toContain("Unexpected response from GitHub");
  });
});

describe("getPullRequest", () => {
  it("maps a merged pull request", async () => {
    const mergeCommitSha = "d".repeat(40);
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse(
          pullRequestBody({
            number: 31,
            url: "https://api.github.com/repos/sotiak/blog/pulls/31",
            html_url: "https://github.com/sotiak/blog/pull/31",
            state: "closed",
            merged: true,
            merge_commit_sha: mergeCommitSha,
            draft: false,
            auto_merge: { enabled_by: { login: "sotiak" } },
            head: { sha: HEAD_SHA },
          }),
        ),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await expect(client.getPullRequest(31)).resolves.toEqual({
      number: 31,
      url: "https://github.com/sotiak/blog/pull/31",
      state: "closed",
      isDraft: false,
      merged: true,
      mergeCommitSha,
      headSha: HEAD_SHA,
      autoMergeEnabled: true,
    });
    expect(fake.calls[1].url).toBe(PULL_URL);
  });

  it("normalizes nullable merge commit and disabled auto-merge", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse(
          pullRequestBody({
            number: 31,
            draft: false,
            merged: false,
            merge_commit_sha: null,
            auto_merge: null,
            head: { sha: NEXT_SHA },
          }),
        ),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const state = await client.getPullRequest(31);

    expect(state.mergeCommitSha).toBeNull();
    expect(state.autoMergeEnabled).toBe(false);
    expect(state.merged).toBe(false);
    expect(state.isDraft).toBe(false);
    expect(state.state).toBe("open");
    expect(state.headSha).toBe(NEXT_SHA);
  });

  it("rejects a malformed pull request payload", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() => jsonResponse({ number: 31 })),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(client.getPullRequest(31));

    expect(error.code).toBe("github_error");
    expect(error.message).toContain("Unexpected response from GitHub");
  });
});

describe("getCheckRuns", () => {
  it("maps check runs including a fallback for unknown statuses", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse({
          total_count: 2,
          check_runs: [
            {
              name: "ci / build",
              status: "completed",
              conclusion: "success",
              details_url: "https://github.com/sotiak/blog/runs/1",
              external_id: "deployment-1",
              app: { slug: "github-actions" },
            },
            {
              name: "legacy-check",
              status: "some-future-status",
              conclusion: "some-future-conclusion",
              details_url: null,
              external_id: null,
              app: null,
            },
          ],
        }),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await expect(client.getCheckRuns("studio/posts/hello")).resolves.toEqual([
      {
        name: "ci / build",
        status: "completed",
        conclusion: "success",
        detailsUrl: "https://github.com/sotiak/blog/runs/1",
        externalId: "deployment-1",
        appSlug: "github-actions",
      },
      {
        name: "legacy-check",
        status: "pending",
        conclusion: null,
        detailsUrl: null,
        externalId: null,
        appSlug: null,
      },
    ]);
    expect(fake.calls[1].url).toBe(
      repositoryApiPath(
        "/commits/studio%2Fposts%2Fhello/check-runs?per_page=100&page=1",
      ),
    );
  });

  it("follows pagination until the last page", async () => {
    const makeRuns = (count: number, prefix: string) =>
      Array.from({ length: count }, (_, index) => ({
        name: `${prefix}-${index}`,
        status: "completed",
        conclusion: "success",
        details_url: null,
        external_id: null,
        app: { slug: "github-actions" },
      }));

    const fake = createFakeFetch(
      withTokenRoute((call) => {
        if (/[?&]page=1$/.test(call.url)) {
          return jsonResponse({
            total_count: 101,
            check_runs: makeRuns(100, "page-one"),
          });
        }
        return jsonResponse({
          total_count: 101,
          check_runs: makeRuns(1, "page-two"),
        });
      }),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const runs = await client.getCheckRuns(HEAD_SHA);

    expect(runs).toHaveLength(101);
    expect(runs[0].name).toBe("page-one-0");
    expect(runs[100].name).toBe("page-two-0");
    const checkRunCalls = fake.calls.filter((call) =>
      call.url.includes("/check-runs"),
    );
    expect(checkRunCalls).toHaveLength(2);
    expect(checkRunCalls[1].url).toContain("page=2");
  });

  it("caps pagination at five pages", async () => {
    const pageRuns = Array.from({ length: 100 }, (_, index) => ({
      name: `ci-${index}`,
      status: "completed",
      conclusion: "success",
    }));
    let checkRunRequests = 0;
    const fake = createFakeFetch(
      withTokenRoute((call) => {
        if (!call.url.includes("/check-runs")) {
          throw new Error(`Unexpected request: ${call.method} ${call.url}`);
        }
        checkRunRequests += 1;
        return jsonResponse({ total_count: 1000, check_runs: pageRuns });
      }),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const result = await client.getCheckRuns(HEAD_SHA);

    expect(result).toHaveLength(500);
    expect(checkRunRequests).toBe(5);
    expect(fake.calls.at(-1)?.url).toContain("page=5");
  });

  it("stops once total_count is covered", async () => {
    const runs = Array.from({ length: 100 }, (_, index) => ({
      name: `ci-${index}`,
      status: "completed",
      conclusion: "success",
    }));
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse({ total_count: 100, check_runs: runs }),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const result = await client.getCheckRuns(HEAD_SHA);

    expect(result).toHaveLength(100);
    expect(
      fake.calls.filter((call) => call.url.includes("/check-runs")),
    ).toHaveLength(1);
  });

  it("returns an empty list when the ref has no checks", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() => jsonResponse({ total_count: 0, check_runs: [] })),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await expect(client.getCheckRuns(HEAD_SHA)).resolves.toEqual([]);
  });
});
