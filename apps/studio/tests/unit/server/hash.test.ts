import { describe, expect, it } from "vitest";
import {
  canonicalJson,
  gitBlobSha,
  hashSnapshotPayload,
  sha256Hex,
  toBase64,
} from "../../../src/server/lib/hash";

describe("canonicalJson", () => {
  it("sorts object keys recursively", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3, 1] } })).toBe(
      '{"a":{"c":[3,1],"d":2},"b":1}',
    );
  });

  it("drops undefined values and keeps array order", () => {
    expect(canonicalJson({ a: undefined, b: [2, 1], c: null })).toBe(
      '{"b":[2,1],"c":null}',
    );
  });

  it("serializes dates as ISO strings", () => {
    expect(canonicalJson({ when: new Date("2026-12-11T00:00:00Z") })).toBe(
      '{"when":"2026-12-11T00:00:00.000Z"}',
    );
  });
});

describe("sha256Hex", () => {
  it("hashes text deterministically", async () => {
    const digest = await sha256Hex("hello");
    expect(digest).toBe(
      "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
    );
  });

  it("hashes bytes and ArrayBuffers", async () => {
    const bytes = new TextEncoder().encode("hello");
    expect(await sha256Hex(bytes)).toBe(await sha256Hex(bytes.buffer));
  });

  it("hashes snapshot payloads deterministically regardless of key order", async () => {
    expect(await hashSnapshotPayload({ a: 1, b: 2 })).toBe(
      await hashSnapshotPayload({ b: 2, a: 1 }),
    );
  });
});

describe("gitBlobSha", () => {
  it("computes the git blob SHA for file contents", async () => {
    const bytes = new TextEncoder().encode("hello world\n");
    expect(await gitBlobSha(bytes)).toBe(
      "3b18e512dba79e4c8300dd08aeb37f8e728b8dad",
    );
  });
});

describe("toBase64", () => {
  it("encodes bytes in base64", () => {
    expect(toBase64(new TextEncoder().encode("hello"))).toBe("aGVsbG8=");
  });
});
