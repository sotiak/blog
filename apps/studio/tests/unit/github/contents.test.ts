import { beforeAll, describe, expect, it } from "vitest";

import { createGitHubClient } from "../../../src/server/services/github/client";
import type { GitHubAppCredentials } from "../../../src/server/services/github/types";
import {
  TEST_TOKEN,
  binaryResponse,
  captureGitHubError,
  createFakeFetch,
  createTestCredentials,
  generateTestKeyPair,
  jsonResponse,
  repositoryApiPath,
  withTokenRoute,
} from "./fixtures";

let credentials: GitHubAppCredentials;

beforeAll(async () => {
  const keys = await generateTestKeyPair();
  credentials = createTestCredentials(keys.privateKeyPem);
});

describe("listDirectory", () => {
  it("maps directory entries", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse([
          {
            name: "hello",
            path: "content/posts/hello",
            type: "dir",
            sha: "dir-sha",
          },
          {
            name: "index.md",
            path: "content/posts/hello/index.md",
            type: "file",
            sha: "file-sha",
          },
        ]),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await expect(client.listDirectory("content/posts")).resolves.toEqual([
      {
        name: "hello",
        path: "content/posts/hello",
        type: "dir",
        sha: "dir-sha",
      },
      {
        name: "index.md",
        path: "content/posts/hello/index.md",
        type: "file",
        sha: "file-sha",
      },
    ]);
    expect(fake.calls[1].url).toBe(
      repositoryApiPath("/contents/content/posts"),
    );
  });

  it("normalizes redundant slashes and wraps a single file entry", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse({
          name: "index.md",
          path: "content/posts/hello/index.md",
          type: "file",
          sha: "file-sha",
        }),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const entries = await client.listDirectory("/content/posts/hello/");

    expect(entries).toEqual([
      {
        name: "index.md",
        path: "content/posts/hello/index.md",
        type: "file",
        sha: "file-sha",
      },
    ]);
    expect(fake.calls[1].url).toBe(
      repositoryApiPath("/contents/content/posts/hello"),
    );
  });

  it("lists the repository root", async () => {
    const fake = createFakeFetch(withTokenRoute(() => jsonResponse([])));
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await expect(client.listDirectory("")).resolves.toEqual([]);
    expect(fake.calls[1].url).toBe(repositoryApiPath("/contents"));
  });

  it("passes the ref query parameter", async () => {
    const fake = createFakeFetch(withTokenRoute(() => jsonResponse([])));
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await client.listDirectory("content/posts", "studio/posts/hello");

    expect(fake.calls[1].url).toBe(
      repositoryApiPath("/contents/content/posts?ref=studio%2Fposts%2Fhello"),
    );
  });

  it("returns an empty list for a missing directory", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() => jsonResponse({ message: "Not Found" }, 404)),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await expect(client.listDirectory("content/missing")).resolves.toEqual([]);
  });

  it("falls back to the file type for unknown entry types", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse([
          {
            name: "future",
            path: "content/future",
            type: "future-type",
            sha: "s",
          },
        ]),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const entries = await client.listDirectory("content");

    expect(entries[0]?.type).toBe("file");
  });

  it("rejects traversal paths before calling GitHub", async () => {
    const fake = createFakeFetch(withTokenRoute(() => jsonResponse([])));
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(
      client.listDirectory("../../etc/passwd"),
    );

    expect(error.code).toBe("invalid_path");
    expect(fake.calls).toHaveLength(0);
  });
});

describe("getFile", () => {
  it("maps a base64 file and strips line wrapping", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse({
          type: "file",
          path: "content/posts/hello/index.md",
          sha: "file-sha",
          size: 5,
          encoding: "base64",
          content: "aGVs\nbG8=\n",
        }),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await expect(
      client.getFile("content/posts/hello/index.md", "studio/posts/hello"),
    ).resolves.toEqual({
      path: "content/posts/hello/index.md",
      sha: "file-sha",
      contentBase64: "aGVsbG8=",
    });
    expect(fake.calls[1].url).toBe(
      repositoryApiPath("/contents/content/posts/hello/index.md") +
        "?ref=studio%2Fposts%2Fhello",
    );
  });

  it("returns null for a missing file", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() => jsonResponse({ message: "Not Found" }, 404)),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    await expect(
      client.getFile("content/posts/missing/index.md"),
    ).resolves.toBeNull();
  });

  it("falls back to the raw media type for files without inline content", async () => {
    const rawBytes = new TextEncoder().encode("hello world");
    const fake = createFakeFetch(
      withTokenRoute((call) => {
        if (call.headers.Accept === "application/vnd.github.raw") {
          return binaryResponse(rawBytes);
        }
        return jsonResponse({
          type: "file",
          path: "content/posts/hello/image.md",
          sha: "file-sha",
          size: 2_000_000,
          encoding: "none",
          content: "",
        });
      }),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const file = await client.getFile("content/posts/hello/image.md");

    expect(file).toEqual({
      path: "content/posts/hello/image.md",
      sha: "file-sha",
      contentBase64: "aGVsbG8gd29ybGQ=",
    });
    expect(fake.calls).toHaveLength(3);
    expect(fake.calls[2].headers.Accept).toBe("application/vnd.github.raw");
    expect(fake.calls[2].method).toBe("GET");
    expect(fake.calls[2].url).toBe(fake.calls[1].url);
  });

  it("returns empty base64 for an empty file without a raw fetch", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse({
          type: "file",
          path: "content/posts/hello/empty.md",
          sha: "empty-sha",
          size: 0,
          encoding: "none",
          content: "",
        }),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const file = await client.getFile("content/posts/hello/empty.md");

    expect(file).toEqual({
      path: "content/posts/hello/empty.md",
      sha: "empty-sha",
      contentBase64: "",
    });
    expect(fake.calls).toHaveLength(2);
  });

  it("rejects a directory response", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse([
          { name: "index.md", path: "dir/index.md", type: "file" },
        ]),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(
      client.getFile("content/posts/hello"),
    );

    expect(error.code).toBe("invalid_path");
    expect(error.message).toContain("directory, not a file");
  });

  it("rejects traversal paths before calling GitHub", async () => {
    const fake = createFakeFetch(withTokenRoute(() => jsonResponse({})));
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(
      client.getFile("content/../../../etc/passwd"),
    );

    expect(error.code).toBe("invalid_path");
    expect(fake.calls).toHaveLength(0);
  });

  it("rejects a payload without a blob SHA", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse({ type: "file", path: "a.md", content: "aGVsbG8=" }),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(client.getFile("a.md"));

    expect(error.code).toBe("github_error");
    expect(error.message).toContain("Unexpected response from GitHub");
  });

  it("does not leak the installation token in error messages", async () => {
    const fake = createFakeFetch(
      withTokenRoute(() =>
        jsonResponse(
          { message: `contents request failed with token ${TEST_TOKEN}` },
          500,
        ),
      ),
    );
    const client = createGitHubClient(credentials, fake.fetchImpl);

    const error = await captureGitHubError(client.getFile("a.md"));

    expect(error.status).toBe(500);
    expect(error.code).toBe("github_error");
    expect(error.retryable).toBe(true);
    expect(error.message).not.toContain(TEST_TOKEN);
    expect(error.message).toContain("[redacted]");
  });
});
