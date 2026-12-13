import type { ApiErrorCode } from "../../shared/contracts";

/**
 * Application error with an HTTP status and a stable API error code.
 *
 * Routes throw these and the Hono error handler serializes them. Messages must
 * never include draft bodies, tokens or private keys.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(
    message: string,
    options: {
      status?: number;
      code?: ApiErrorCode;
      details?: Record<string, unknown>;
    } = {},
  ) {
    super(message);
    this.name = "AppError";
    this.status = options.status ?? 500;
    this.code = options.code ?? "internal_error";
    this.details = options.details;
  }
}

export const badRequest = (
  message: string,
  details?: Record<string, unknown>,
) => new AppError(message, { status: 400, code: "bad_request", details });

export const unauthorized = (message = "Authentication required.") =>
  new AppError(message, { status: 401, code: "unauthorized" });

export const forbidden = (message = "Forbidden.") =>
  new AppError(message, { status: 403, code: "forbidden" });

export const notFound = (message = "Not found.") =>
  new AppError(message, { status: 404, code: "not_found" });

export const conflict = (message: string, details?: Record<string, unknown>) =>
  new AppError(message, { status: 409, code: "conflict", details });

export const revisionConflict = (details: Record<string, unknown>) =>
  new AppError("Draft revision conflict.", {
    status: 409,
    code: "revision_conflict",
    details,
  });

export const intentConflict = (
  message: string,
  details?: Record<string, unknown>,
) => new AppError(message, { status: 409, code: "intent_conflict", details });

export const intentExpired = (message = "Publication intent expired.") =>
  new AppError(message, { status: 409, code: "intent_expired" });

export const preconditionFailed = (message: string) =>
  new AppError(message, { status: 412, code: "precondition_failed" });

export const payloadTooLarge = (message: string) =>
  new AppError(message, { status: 413, code: "payload_too_large" });

export const unsupportedMediaType = (message: string) =>
  new AppError(message, { status: 415, code: "unsupported_media_type" });

export const githubError = (message: string) =>
  new AppError(message, { status: 502, code: "github_error" });

export const internalError = (message = "Internal server error.") =>
  new AppError(message, { status: 500, code: "internal_error" });
