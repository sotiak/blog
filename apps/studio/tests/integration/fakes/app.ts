import { env } from "cloudflare:test";
import { createApp, type AppType } from "../../../src/server/app";
import type { AccessVerifier } from "../../../src/server/services/access";
import type { FakeGitHubClient } from "./github";

/**
 * Integration test helpers.
 *
 * The app is built with an injected fake GitHub client while D1, R2 and the
 * Worker runtime are real local Miniflare instances from cloudflare.config.ts.
 */

export const createTestApp = (
  fake: FakeGitHubClient | null,
  options: { verifyAccess?: AccessVerifier } = {},
): AppType =>
  createApp({
    ...(options.verifyAccess ? { verifyAccess: options.verifyAccess } : {}),
    createGitHubClient: async () => {
      if (!fake) {
        throw new Error("Fake GitHub client is not configured.");
      }
      return fake;
    },
  });

type RequestOptions = {
  body?: unknown;
  origin?: string | null;
  headers?: Record<string, string>;
};

const workerEnv = env as unknown as Env;

/** Calls the app with same-origin headers by default. */
export const apiRequest = async (
  app: AppType,
  method: string,
  path: string,
  options: RequestOptions = {},
): Promise<Response> => {
  const headers: Record<string, string> = {
    ...(options.headers ?? {}),
  };

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (options.origin !== null) {
    headers["Origin"] = options.origin ?? "http://localhost";
  }

  return app.request(
    `http://localhost${path}`,
    {
      method,
      headers,
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    },
    workerEnv,
  );
};

/** Uploads a file through multipart/form-data. */
export const uploadFile = async (
  app: AppType,
  draftId: string,
  file: File,
): Promise<Response> => {
  const form = new FormData();
  form.set("file", file);

  return app.request(
    `http://localhost/api/drafts/${draftId}/assets`,
    {
      method: "POST",
      headers: { Origin: "http://localhost" },
      body: form,
    },
    workerEnv,
  );
};

/** Removes all rows and R2 objects so each test starts from a clean slate. */
export const resetStorage = async (): Promise<void> => {
  for (const statement of [
    "DELETE FROM audit_logs",
    "DELETE FROM publications",
    "DELETE FROM publication_intents",
    "DELETE FROM assets",
    "DELETE FROM drafts",
  ]) {
    await env.DB.prepare(statement).run();
  }

  let cursor: string | undefined;
  do {
    const listed = await env.ASSETS.list({ cursor });
    for (const object of listed.objects) {
      await env.ASSETS.delete(object.key);
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
};

/** A minimal valid PNG file (header + IHDR chunk start). */
export const createPngFile = (name = "image.png"): File =>
  new File(
    [
      new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
        0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
        0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
      ]),
    ],
    name,
    { type: "image/png" },
  );

export const json = async <T>(response: Response): Promise<T> =>
  (await response.json()) as T;
