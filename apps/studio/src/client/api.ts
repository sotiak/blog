import type { ZodType } from "zod";
import {
  apiErrorSchema,
  assetListResponseSchema,
  assetResponseSchema,
  confirmIntentResponseSchema,
  draftListResponseSchema,
  draftResponseSchema,
  draftSchema,
  healthResponseSchema,
  intentResponseSchema,
  publicationListResponseSchema,
  publicationResponseSchema,
  publicationStatusResponseSchema,
  publishedPostListResponseSchema,
  publishedPostResponseSchema,
  taxonomyResponseSchema,
  type ApiErrorCode,
  type ConfirmIntentRequest,
  type CreateDraftRequest,
  type CreateIntentRequest,
  type Draft,
  type UpdateDraftRequest,
} from "../shared/contracts";

/**
 * Typed client for the Studio API.
 *
 * All responses are validated with the shared Zod contracts. Mutating
 * requests are sent with `credentials: "same-origin"` so Cloudflare Access
 * cookies are included, and no endpoint is retried automatically.
 */

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode | "network_error" | "invalid_response";
  readonly details: Record<string, unknown> | undefined;

  constructor(
    message: string,
    options: {
      status: number;
      code: ApiClientError["code"];
      details?: Record<string, unknown>;
    },
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
  }
}

const send = async (
  path: string,
  init: RequestInit = {},
): Promise<Response> => {
  try {
    return await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        ...(init.body instanceof FormData
          ? {}
          : { "Content-Type": "application/json" }),
        ...init.headers,
      },
      cache: "no-store",
    });
  } catch (error) {
    throw new ApiClientError(
      error instanceof Error ? error.message : "Network error",
      { status: 0, code: "network_error" },
    );
  }
};

const parseResponseBody = async (response: Response): Promise<unknown> => {
  if (response.status === 204) return undefined;

  const contentType = response.headers.get("Content-Type") ?? "";
  if (contentType.includes("application/json")) {
    return response.json().catch(() => null);
  }

  return response.text().catch(() => null);
};

const throwResponseError = (response: Response, body: unknown): never => {
  const parsedError = apiErrorSchema.safeParse(body);
  if (parsedError.success) {
    throw new ApiClientError(parsedError.data.error, {
      status: response.status,
      code: parsedError.data.code,
      details: parsedError.data.details,
    });
  }

  throw new ApiClientError(
    typeof body === "string" && body.length > 0
      ? body
      : `HTTP ${response.status}`,
    {
      status: response.status,
      code: response.status === 401 ? "unauthorized" : "internal_error",
    },
  );
};

const requestJson = async <T>(
  schema: ZodType<T>,
  path: string,
  init: RequestInit = {},
): Promise<T> => {
  const response = await send(path, init);
  const body = await parseResponseBody(response);

  if (!response.ok) {
    throwResponseError(response, body);
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected API response.", {
      status: response.status,
      code: "invalid_response",
      details: { issues: parsed.error.issues },
    });
  }

  return parsed.data;
};

const requestVoid = async (
  path: string,
  init: RequestInit = {},
): Promise<void> => {
  const response = await send(path, init);
  if (response.ok) return;

  const body = await parseResponseBody(response);
  throwResponseError(response, body);
};

const jsonBody = (value: unknown): string => JSON.stringify(value);

/** Returns the server draft from a revision conflict response. */
export const getRevisionConflictDraft = (error: unknown): Draft | undefined => {
  if (!(error instanceof ApiClientError)) return undefined;
  if (error.code !== "revision_conflict") return undefined;

  const parsed = draftSchema.safeParse(error.details?.["serverDraft"]);
  return parsed.success ? parsed.data : undefined;
};

export const api = {
  health: () => requestJson(healthResponseSchema, "/api/health"),

  listDrafts: () => requestJson(draftListResponseSchema, "/api/drafts"),

  getDraft: (draftId: string) =>
    requestJson(draftResponseSchema, `/api/drafts/${draftId}`),

  createDraft: (input: CreateDraftRequest) =>
    requestJson(draftResponseSchema, "/api/drafts", {
      method: "POST",
      body: jsonBody(input),
    }),

  updateDraft: (draftId: string, input: UpdateDraftRequest) =>
    requestJson(draftResponseSchema, `/api/drafts/${draftId}`, {
      method: "PUT",
      body: jsonBody(input),
    }),

  deleteDraft: (draftId: string) =>
    requestVoid(`/api/drafts/${draftId}`, { method: "DELETE" }),

  listAssets: (draftId: string) =>
    requestJson(assetListResponseSchema, `/api/drafts/${draftId}/assets`),

  uploadAsset: (draftId: string, file: File) => {
    const body = new FormData();
    body.set("file", file);
    return requestJson(assetResponseSchema, `/api/drafts/${draftId}/assets`, {
      method: "POST",
      body,
    });
  },

  deleteAsset: (draftId: string, assetId: string) =>
    requestVoid(`/api/drafts/${draftId}/assets/${assetId}`, {
      method: "DELETE",
    }),

  createIntent: (input: CreateIntentRequest) =>
    requestJson(intentResponseSchema, "/api/publication-intents", {
      method: "POST",
      body: jsonBody(input),
    }),

  confirmIntent: (intentId: string, input: ConfirmIntentRequest) =>
    requestJson(
      confirmIntentResponseSchema,
      `/api/publication-intents/${intentId}/confirm`,
      { method: "POST", body: jsonBody(input) },
    ),

  getPublication: (publicationId: string) =>
    requestJson(
      publicationStatusResponseSchema,
      `/api/publications/${publicationId}`,
    ),

  listPublications: (draftId: string) =>
    requestJson(
      publicationListResponseSchema,
      `/api/drafts/${draftId}/publications`,
    ),

  retryPublication: (publicationId: string) =>
    requestJson(
      publicationResponseSchema,
      `/api/publications/${publicationId}/retry`,
      { method: "POST" },
    ),

  cancelPublication: (publicationId: string) =>
    requestJson(
      publicationResponseSchema,
      `/api/publications/${publicationId}/cancel`,
      { method: "POST" },
    ),

  getTaxonomy: () => requestJson(taxonomyResponseSchema, "/api/taxonomy"),

  listPosts: () => requestJson(publishedPostListResponseSchema, "/api/posts"),

  getPost: (dirName: string) =>
    requestJson(
      publishedPostResponseSchema,
      `/api/posts/${encodeURIComponent(dirName)}`,
    ),
};
