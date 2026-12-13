/** UTF-8 and base64 helpers shared by the studio server services. */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const encodeUtf8 = (value: string): Uint8Array => encoder.encode(value);

export const decodeUtf8 = (bytes: Uint8Array): string => decoder.decode(bytes);

/**
 * Decodes base64 into raw bytes.
 *
 * GitHub's contents API wraps base64 output at 60 characters, so whitespace is
 * tolerated. `atob` is available in both the Worker runtime and Node tests, so
 * this avoids a Node-only Buffer dependency.
 */
export const decodeBase64 = (value: string): Uint8Array => {
  const binary = atob(value.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
};

/** Decodes base64-encoded text into a UTF-8 string. */
export const decodeBase64Text = (value: string): string =>
  decodeUtf8(decodeBase64(value));
