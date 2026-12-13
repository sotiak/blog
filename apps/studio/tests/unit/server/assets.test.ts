import { describe, expect, it } from "vitest";
import {
  buildAssetObjectKey,
  detectImageType,
  validateImageUpload,
} from "../../../src/server/services/assets";
import { MAX_IMAGE_BYTES } from "../../../src/shared/contracts";

const pngBytes = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const gifBytes = new TextEncoder().encode("GIF89a----");
const webpBytes = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const avifBytes = new Uint8Array([
  0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66,
]);

const fileFrom = (bytes: Uint8Array, name: string, type: string): File =>
  new File(
    [
      bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer,
    ],
    name,
    {
      type,
    },
  );

describe("detectImageType", () => {
  it("detects supported image signatures", () => {
    expect(detectImageType(pngBytes)).toBe("image/png");
    expect(detectImageType(jpegBytes)).toBe("image/jpeg");
    expect(detectImageType(gifBytes)).toBe("image/gif");
    expect(detectImageType(webpBytes)).toBe("image/webp");
    expect(detectImageType(avifBytes)).toBe("image/avif");
  });

  it("rejects unknown data", () => {
    expect(detectImageType(new TextEncoder().encode("<svg>"))).toBeNull();
    expect(detectImageType(new Uint8Array([]))).toBeNull();
  });
});

describe("validateImageUpload", () => {
  it("accepts a matching file name, type and signature", async () => {
    const result = await validateImageUpload(
      fileFrom(pngBytes, "photo.png", "image/png"),
    );
    expect(result).toEqual({
      filename: "photo.png",
      contentType: "image/png",
      size: pngBytes.byteLength,
      extension: ".png",
    });
  });

  it("strips directory components from the file name", async () => {
    const result = await validateImageUpload(
      fileFrom(pngBytes, "../../etc/photo.png", "image/png"),
    );
    expect(result.filename).toBe("photo.png");
  });

  it("rejects an unsupported extension", async () => {
    await expect(
      validateImageUpload(fileFrom(pngBytes, "photo.svg", "image/svg+xml")),
    ).rejects.toThrow("Unsupported image type");
  });

  it("rejects a content type that does not match the extension", async () => {
    await expect(
      validateImageUpload(fileFrom(pngBytes, "photo.png", "image/jpeg")),
    ).rejects.toThrow("does not match the file extension");
  });

  it("rejects a file signature that does not match the extension", async () => {
    await expect(
      validateImageUpload(
        fileFrom(new TextEncoder().encode("hello"), "photo.png", "image/png"),
      ),
    ).rejects.toThrow("signature does not match");
  });

  it("rejects empty files", async () => {
    await expect(
      validateImageUpload(new File([], "empty.png", { type: "image/png" })),
    ).rejects.toThrow("empty");
  });

  it("rejects files over the size limit", async () => {
    const oversized = new File(
      [new Uint8Array(MAX_IMAGE_BYTES + 1).buffer as ArrayBuffer],
      "huge.png",
      { type: "image/png" },
    );
    await expect(validateImageUpload(oversized)).rejects.toThrow(
      "maximum size",
    );
  });

  it("accepts a missing declared content type", async () => {
    const result = await validateImageUpload(
      fileFrom(pngBytes, "photo.png", ""),
    );
    expect(result.contentType).toBe("image/png");
  });
});

describe("buildAssetObjectKey", () => {
  it("keeps assets in the draft namespace with a generated id", () => {
    expect(buildAssetObjectKey("draft-1", "asset-1", ".png")).toBe(
      "drafts/draft-1/asset-1.png",
    );
  });
});
