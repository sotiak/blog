/** UTF-8 helpers shared by the publication services. */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const encodeUtf8 = (value: string): Uint8Array => encoder.encode(value);

export const decodeUtf8 = (bytes: Uint8Array): string => decoder.decode(bytes);
