/**
 * Shared fixtures for the GitHub client unit tests.
 *
 * The real client only talks to `fetch`, so the fake here records every call
 * and lets each test route responses by URL/method. Credentials use a freshly
 * generated RSA key pair so the JWT minted by the client can be verified.
 */

import { exportPKCS8, generateKeyPair } from "jose";
import { expect } from "vitest";

import {
  GitHubError,
  type GitHubAppCredentials,
} from "../../../src/server/services/github/types";

export const GITHUB_API_BASE = "https://api.github.com";
export const GITHUB_GRAPHQL_URL = `${GITHUB_API_BASE}/graphql`;

export const TEST_APP_ID = "123456";
export const TEST_INSTALLATION_ID = "7890123";
export const TEST_REPOSITORY = { owner: "sotiak", name: "blog" } as const;
export const TEST_TOKEN = "ghs_testInstallationToken0123456789abcdef";

export const TOKEN_URL = `${GITHUB_API_BASE}/app/installations/${TEST_INSTALLATION_ID}/access_tokens`;

export const repositoryApiPath = (suffix: string): string =>
  `${GITHUB_API_BASE}/repos/${TEST_REPOSITORY.owner}/${TEST_REPOSITORY.name}${suffix}`;

export const HEAD_SHA = "a".repeat(40);
export const NEXT_SHA = "b".repeat(40);
export const OTHER_SHA = "c".repeat(40);

export type RecordedCall = {
  url: string;
  method: string;
  headers: Record<string, string>;
  /** JSON-parsed request body when possible, otherwise the raw body value. */
  body: unknown;
};

export type FakeFetch = {
  calls: RecordedCall[];
  fetchImpl: typeof fetch;
};

type FakeHandler = (call: RecordedCall) => Response | Promise<Response>;

const normalizeHeaders = (
  headers: HeadersInit | undefined,
): Record<string, string> => {
  if (!headers) return {};
  if (headers instanceof Headers) {
    return Object.fromEntries(headers.entries());
  }
  if (Array.isArray(headers)) {
    return Object.fromEntries(headers);
  }
  return { ...headers };
};

const parseBody = (body: BodyInit | null | undefined): unknown => {
  if (typeof body !== "string") return body ?? null;
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
};

/** Creates a `fetch` that records calls and delegates responses to `handler`. */
export const createFakeFetch = (handler: FakeHandler): FakeFetch => {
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
      method: init?.method ?? "GET",
      headers: normalizeHeaders(init?.headers),
      body: parseBody(init?.body),
    };
    calls.push(call);
    return handler(call);
  };

  return { calls, fetchImpl };
};

/** Case-insensitive header lookup (the client sends canonical casing). */
export const headerValue = (
  call: RecordedCall,
  name: string,
): string | null => {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(call.headers)) {
    if (key.toLowerCase() === target) return value;
  }
  return null;
};

export const bearerToken = (call: RecordedCall): string | null => {
  const authorization = headerValue(call, "authorization");
  return authorization?.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length)
    : null;
};

export const isTokenRequest = (call: RecordedCall): boolean =>
  call.method === "POST" && call.url === TOKEN_URL;

export const jsonResponse = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

export const binaryResponse = (bytes: Uint8Array): Response =>
  // TS 6 distinguishes ArrayBufferLike from ArrayBuffer; copy into a plain
  // ArrayBuffer so the value satisfies `BodyInit`.
  new Response(Uint8Array.from(bytes).buffer, {
    status: 200,
    headers: { "content-type": "application/octet-stream" },
  });

export const emptyResponse = (status: number): Response =>
  new Response(null, { status });

/** Default token endpoint response. */
export const mintedTokenResponse = ({
  token = TEST_TOKEN,
  expiresAtMs = Date.now() + 60 * 60 * 1000,
}: {
  token?: string;
  expiresAtMs?: number;
} = {}): Response =>
  jsonResponse({
    token,
    expires_at: new Date(expiresAtMs).toISOString(),
  });

/**
 * Wraps a handler so installation-token requests are answered automatically.
 * Non-token requests go to the supplied handler.
 */
export const withTokenRoute =
  (handler: FakeHandler, token: string = TEST_TOKEN): FakeHandler =>
  (call) =>
    isTokenRequest(call) ? mintedTokenResponse({ token }) : handler(call);

export type TestKeyPair = {
  privateKeyPem: string;
  publicKey: CryptoKey;
};

/** Generates a throwaway RSA key pair usable for RS256 signing. */
export const generateTestKeyPair = async (): Promise<TestKeyPair> => {
  const { privateKey, publicKey } = await generateKeyPair("RS256", {
    extractable: true,
  });

  return {
    privateKeyPem: await exportPKCS8(privateKey),
    publicKey,
  };
};

export const createTestCredentials = (
  privateKeyPem: string,
): GitHubAppCredentials => ({
  appId: TEST_APP_ID,
  privateKeyPem,
  installationId: TEST_INSTALLATION_ID,
  repository: { ...TEST_REPOSITORY },
});

/** A representative REST pull request payload. */
export const pullRequestBody = (
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => ({
  number: 7,
  html_url: "https://github.com/sotiak/blog/pull/7",
  state: "open",
  draft: true,
  merged: false,
  merge_commit_sha: null,
  node_id: "PR_kwDOExample",
  auto_merge: null,
  head: { sha: HEAD_SHA },
  ...overrides,
});

/** A representative successful GraphQL envelope. */
export const graphqlData = (data: Record<string, unknown>): unknown => ({
  data,
});

export const graphqlErrors = (messages: readonly string[]): unknown => ({
  errors: messages.map((message) => ({ message })),
});

/** Extracts the JSON object body of a recorded call. */
export const jsonBody = (call: RecordedCall): Record<string, unknown> => {
  const body = call.body;
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new Error(
      `Expected a JSON object body for ${call.method} ${call.url}, received ${typeof body}.`,
    );
  }

  return body as Record<string, unknown>;
};

/** Awaits a promise that must reject with a `GitHubError` and returns it. */
export const captureGitHubError = async (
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
