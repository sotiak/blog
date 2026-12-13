import { getExtension, getImageContentType } from "@blog/content";
import {
  MAX_IMAGE_BYTES,
  type ImageContentType,
} from "../../../shared/contracts";

/**
 * Client-side image validation and file naming.
 *
 * The Markdown body references images as `./<filename>`, so names must be
 * URL-safe and match the server's reference pattern (no whitespace or
 * parentheses). The server performs its own validation; this only prevents
 * avoidable round trips and gives immediate Japanese feedback.
 */

export type ImageFileInput = {
  name: string;
  type: string;
  size: number;
};

export type ImageFileValidation =
  | {
      ok: true;
      filename: string;
      contentType: ImageContentType;
      size: number;
    }
  | { ok: false; message: string };

const formatMegabytes = (bytes: number): string =>
  `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;

/** Converts an arbitrary file name into a safe `<stem>.<ext>` name. */
export const sanitizeImageFilename = (originalName: string): string => {
  const base = originalName.split(/[\\/]/).pop() ?? "";
  const extension = getExtension(base);
  const extensionLength = extension?.length ?? 0;
  const stem = base.slice(0, base.length - extensionLength);
  const safeStem =
    stem
      .normalize("NFKC")
      .replace(/[^A-Za-z0-9._-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^[-.]+|[-.]+$/g, "")
      .slice(0, 100) || "image";

  return `${safeStem}${(extension ?? "").toLowerCase()}`;
};

/** Returns a file name that is not yet used in the draft. */
export const ensureUniqueFilename = (
  filename: string,
  existingNames: Iterable<string>,
): string => {
  const taken = new Set(existingNames);
  if (!taken.has(filename)) return filename;

  const extension = getExtension(filename) ?? "";
  const stem = filename.slice(0, filename.length - extension.length);
  for (let index = 1; index < 1000; index += 1) {
    const candidate = `${stem}-${index}${extension}`;
    if (!taken.has(candidate)) return candidate;
  }

  return `${stem}-${Date.now()}${extension}`;
};

/** Validates an image before it is stored locally. */
export const validateImageFile = (
  file: ImageFileInput,
): ImageFileValidation => {
  if (file.size <= 0) {
    return { ok: false, message: "画像ファイルが空です。" };
  }

  if (file.size > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      message: `画像が大きすぎます。上限は ${formatMegabytes(MAX_IMAGE_BYTES)} です。`,
    };
  }

  const filename = sanitizeImageFilename(file.name);
  const contentType = getImageContentType(filename);
  if (!contentType) {
    return {
      ok: false,
      message: "PNG / JPEG / WebP / GIF / AVIF の画像のみ使用できます。",
    };
  }

  const declaredType = file.type.trim().toLowerCase();
  if (declaredType.length > 0 && declaredType !== contentType) {
    return {
      ok: false,
      message: "画像の種類と拡張子が一致しません。",
    };
  }

  return {
    ok: true,
    filename,
    contentType: contentType as ImageContentType,
    size: file.size,
  };
};
