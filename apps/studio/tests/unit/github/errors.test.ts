import { beforeAll, describe, expect, it } from "vitest";

import { createGitHubClient } from "../../../src/server/services/github/client";
import type { GitHubAppCredentials } from "../../../src/server/services/github/types";
import {
  GITHUB_GRAPHQL_URL,
  TEST_TOKEN,
  captureGitHubError,
  createFakeFetch,
  createTestCredentials,
  generateTestKeyPair,
  headerValue,
  jsonResponse,
  mintedTokenResponse,
  repositoryApiPath,
  withTokenRoute,
} from "./fixtures";

const PULL_URL = repositoryApiPath("/pulls/5");

let credentials: GitHubAppCredentials;

beforeAll(async () => {
  const keys = await generateTestKeyPair();
  credentials = createTestCredentials(keys.privateKeyPem);
});

type ErrorRouteOptions = {
  tokenResponse?: Response;
  pullResponse?: Response | (() => Response);
};

const createErrorClient = (options: ErrorRouteOptions) => {
  const fake = createFakeFetch((call) => {
    if (call.method === "POST" && call.url.includes("/access_tokens")) {
      return options.tokenResponse ?? mintedTokenResponse();
    }
    if (call.url === PULL_URL) {
      return typeof options.pullResponse === "function"
        ? options.pullResponse()
        : (options.pullResponse ?? jsonResponse({}));
    }
    throw new Error(`Unexpected request: ${call.method} ${call.url}`);
  });

  return { client: createGitHubClient(credentials, fake.fetchImpl), fake };
};

describe("REST error mapping", () => {
  it.each([
    { label: "401", status: 401, code: "unauthorized", retryable: false },
    { label: "404", status: 404, code: "not_found", retryable: false },
    { label: "408", status: 408, code: "github_error", retryable: true },
    { label: "429", status: 429, code: "rate_limited", retryable: true },
    { label: "500", status: 500, code: "github_error", retryable: true },
    { label: "503", status: 503, code: "github_error", retryable: true },
  ])(
    "maps HTTP $label to code $code with retryable=$retryable",
    async ({ status, code, retryable }) => {
      const { client } = createErrorClient({
        pullResponse: () =>
          jsonResponse({ message: `upstream ${status}` }, status),
      });

      const error = await captureGitHubError(client.getPullRequest(5));

      expect(error.status).toBe(status);
      expect(error.code).toBe(code);
      expect(error.retryable).toBe(retryable);
      expect(error.message).toContain(`upstream ${status}`);
      expect(error.name).toBe("GitHubError");
    },
  );

  it("classifies rate-limit 403 responses as rate_limited", async () => {
    const { client } = createErrorClient({
      pullResponse: () =>
        jsonResponse({ message: "API rate limit exceeded" }, 403, {
          "x-ratelimit-remaining": "0",
        }),
    });

    const error = await captureGitHubError(client.getPullRequest(5));

    expect(error.status).toBe(403);
    expect(error.code).toBe("rate_limited");
  });

  it("redacts the installation token from GitHub error messages", async () => {
    const { client } = createErrorClient({
      pullResponse: () =>
        jsonResponse({ message: `request failed for ${TEST_TOKEN}` }, 500),
    });

    const error = await captureGitHubError(client.getPullRequest(5));

    expect(error.message).not.toContain(TEST_TOKEN);
    expect(error.message).toContain("[redacted]");
  });

  it("redacts the private key from GitHub error messages", async () => {
    const privateKey = credentials.privateKeyPem;
    const { client } = createErrorClient({
      pullResponse: () =>
        jsonResponse({ message: `bad request with key ${privateKey}` }, 400),
    });

    const error = await captureGitHubError(client.getPullRequest(5));

    expect(error.message).not.toContain("BEGIN PRIVATE KEY");
    expect(error.message).not.toContain("MII");
    expect(error.message).not.toContain(privateKey);
  });

  it("never includes Authorization header material in token error messages", async () => {
    const { client } = createErrorClient({
      tokenResponse: jsonResponse(
        { message: `Bad credentials for key ${credentials.privateKeyPem}` },
        401,
      ),
    });

    const error = await captureGitHubError(client.getPullRequest(5));

    expect(error.code).toBe("unauthorized");
    expect(error.message).not.toContain("Bearer");
    expect(error.message).not.toContain("eyJ");
    expect(error.message).not.toContain("PRIVATE KEY");
    expect(error.message).not.toContain("MII");
  });
});

describe("network error mapping", () => {
  it("maps a thrown fetch to a retryable network_error", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() => {
        throw new TypeError("fetch failed: connection reset");
      }),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(client.getPullRequest(5));

    expect(error.code).toBe("network_error");
    expect(error.retryable).toBe(true);
    expect(error.message).toContain("connection reset");
  });
});

describe("GraphQL error mapping", () => {
  const createGraphQLClient = (response: Response) => {
    const fake = createFakeFetch(
      withTokenRoute((call) => {
        if (call.url === PULL_URL) {
          return jsonResponse({
            number: 5,
            html_url: "https://github.com/sotiak/blog/pull/5",
            state: "open",
            draft: false,
            head: { sha: "a".repeat(40) },
            node_id: "PR_node",
          });
        }
        return response;
      }),
    );

    return { client: createGitHubClient(credentials, fake.fetchImpl), fake };
  };

  it("maps GraphQL errors to GitHubError with sanitized messages", async () => {
    const { client } = createGraphQLClient(
      jsonResponse({
        errors: [
          {
            message: `Something failed for ${credentials.privateKeyPem} and ${TEST_TOKEN}`,
          },
        ],
      }),
    );

    const error = await captureGitHubError(
      client.markPullRequestReadyForReview(5),
    );

    expect(error.code).toBe("github_error");
    expect(error.message).toContain("Something failed");
    expect(error.message).not.toContain("PRIVATE KEY");
    expect(error.message).not.toContain(TEST_TOKEN);
  });

  it("maps not-found GraphQL errors", async () => {
    const { client } = createGraphQLClient(
      jsonResponse({
        errors: [
          { message: "Could not resolve to a PullRequest with the number 5." },
        ],
      }),
    );

    const error = await captureGitHubError(
      client.markPullRequestReadyForReview(5),
    );

    expect(error.code).toBe("not_found");
    expect(error.status).toBe(404);
  });

  it("maps GraphQL HTTP failures through the HTTP error mapper", async () => {
    const { client } = createGraphQLClient(
      jsonResponse({ message: "Bad credentials" }, 401),
    );

    const error = await captureGitHubError(
      client.markPullRequestReadyForReview(5),
    );

    expect(error.code).toBe("unauthorized");
    expect(error.status).toBe(401);
  });

  it("rejects malformed GraphQL envelopes", async () => {
    const { client } = createGraphQLClient(
      jsonResponse(["not", "an", "object"]),
    );

    const error = await captureGitHubError(
      client.markPullRequestReadyForReview(5),
    );

    expect(error.code).toBe("github_error");
    expect(error.message).toContain("Unexpected response from GitHub");
  });

  it("sends GraphQL requests with the API headers", async () => {
    const { client, fake } = createGraphQLClient(
      jsonResponse({ errors: [{ message: "boom" }] }),
    );

    await captureGitHubError(client.markPullRequestReadyForReview(5));

    const graphqlCall = fake.calls.find(
      (call) => call.url === GITHUB_GRAPHQL_URL,
    );
    expect(graphqlCall).toBeDefined();
    if (!graphqlCall) throw new Error("Expected a GraphQL call.");
    expect(graphqlCall.method).toBe("POST");
    expect(headerValue(graphqlCall, "content-type")).toBe("application/json");
    expect(headerValue(graphqlCall, "accept")).toBe(
      "application/vnd.github+json",
    );
    expect(headerValue(graphqlCall, "x-github-api-version")).toBe("2022-11-28");
    expect(headerValue(graphqlCall, "user-agent")).toBeTruthy();
  });
});
