/**
 * Hashing helpers for immutable publication snapshots.
 *
 * SHA-256 is computed with the Web Crypto API so the same code runs in the
 * Worker and in Node-based tests.
 */

const encoder = new TextEncoder();

const toHex = (buffer: ArrayBuffer): string =>
  [...new Uint8Array(buffer)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

/** Computes a SHA-256 hex digest for text or binary data. */
export const sha256Hex = async (
  data: string | ArrayBuffer | Uint8Array,
): Promise<string> => {
  const input =
    typeof data === "string"
      ? encoder.encode(data)
      : data instanceof Uint8Array
        ? data
        : new Uint8Array(data);

  const buffer = new Uint8Array(input).buffer;
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return toHex(digest);
};

/**
 * Serializes a value into canonical JSON.
 *
 * Object keys are sorted recursively so hashing the same snapshot twice
 * always produces the same digest. Arrays keep their order.
 */
export const canonicalJson = (value: unknown): string => {
  const sortValue = (input: unknown): unknown => {
    if (Array.isArray(input)) {
      return input.map(sortValue);
    }

    if (input instanceof Date) {
      return input.toISOString();
    }

    if (typeof input === "object" && input !== null) {
      const record = input as Record<string, unknown>;
      const sorted: Record<string, unknown> = {};
      for (const key of Object.keys(record).sort()) {
        const entry = record[key];
        if (entry === undefined) continue;
        sorted[key] = sortValue(entry);
      }
      return sorted;
    }

    return input;
  };

  return JSON.stringify(sortValue(value));
};

/** Computes the SHA-256 digest of a snapshot object's canonical JSON. */
export const hashSnapshotPayload = async (payload: unknown): Promise<string> =>
  sha256Hex(canonicalJson(payload));

/**
 * Computes the git blob SHA (SHA-1) for file contents.
 *
 * The GitHub contents API exposes blob SHAs, so comparing a snapshot file's
 * blob SHA with the current branch file tells us whether a commit is needed.
 */
export const gitBlobSha = async (bytes: Uint8Array): Promise<string> => {
  const header = encoder.encode(`blob ${bytes.byteLength}\u0000`);
  const combined = new Uint8Array(header.byteLength + bytes.byteLength);
  combined.set(header, 0);
  combined.set(bytes, header.byteLength);

  const buffer = combined.buffer.slice(
    combined.byteOffset,
    combined.byteOffset + combined.byteLength,
  ) as ArrayBuffer;
  const digest = await crypto.subtle.digest("SHA-1", buffer);
  return toHex(digest);
};

/** Base64-encodes bytes for the GitHub contents API. */
export const toBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }

  return btoa(binary);
};
