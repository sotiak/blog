/**
 * Publication processing failures.
 *
 * The code is persisted on the publication record and surfaced in Studio. A
 * failure never carries draft content or credentials.
 */
export class PublicationFailure extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PublicationFailure";
    this.code = code;
  }
}

export const HEAD_CHANGED = "head_changed";
export const SNAPSHOT_INVALID = "snapshot_invalid";
export const GITHUB_ERROR = "github_error";
