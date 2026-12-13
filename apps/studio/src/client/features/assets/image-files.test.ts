import { describe, expect, it } from "vitest";
import {
  ensureUniqueFilename,
  sanitizeImageFilename,
  validateImageFile,
} from "./image-files";

describe("image file helpers", () => {
  it("sanitizes unsafe file names while keeping the extension", () => {
    expect(sanitizeImageFilename("my photo (1).PNG")).toBe("my-photo-1.png");
    expect(sanitizeImageFilename("写真.png")).toBe("image.png");
    expect(sanitizeImageFilename("../../secret.png")).toBe("secret.png");
  });

  it("avoids duplicate names", () => {
    expect(ensureUniqueFilename("image.png", ["image.png"])).toBe(
      "image-1.png",
    );
    expect(
      ensureUniqueFilename("image.png", ["image.png", "image-1.png"]),
    ).toBe("image-2.png");
  });

  it("validates size and content type", () => {
    expect(
      validateImageFile({ name: "a.png", type: "image/png", size: 1024 }),
    ).toMatchObject({ ok: true, filename: "a.png" });

    expect(
      validateImageFile({ name: "a.svg", type: "image/svg+xml", size: 1024 })
        .ok,
    ).toBe(false);

    expect(
      validateImageFile({ name: "a.png", type: "image/png", size: 0 }).ok,
    ).toBe(false);
  });
});
