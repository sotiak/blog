import type { Extensions, JSONContent } from "@tiptap/core";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import Image from "@tiptap/extension-image";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extension-placeholder";
import { TableKit } from "@tiptap/extension-table";
import { Markdown, MarkdownManager } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { common, createLowlight } from "lowlight";
import { Callout } from "./callout";
import { LooseBulletList, LooseOrderedList } from "./list-extensions";

/**
 * Tiptap extension kit shared by the editor, the preview and the Markdown
 * round-trip guard.
 *
 * The same extension list must be used everywhere, otherwise the guard would
 * validate a different conversion than the one the editor performs.
 */

export const DEFAULT_EDITOR_PLACEHOLDER =
  "本文を入力してください。「/」で挿入メニューを開きます。";

let lowlight: ReturnType<typeof createLowlight> | null = null;

const getLowlight = (): ReturnType<typeof createLowlight> => {
  lowlight ??= createLowlight(common);
  return lowlight;
};

export type EditorExtensionsOptions = {
  /** Placeholder shown for an empty document. */
  placeholder?: string;
};

/** Builds the extension list used by every Tiptap instance in Studio. */
export const buildEditorExtensions = (
  options: EditorExtensionsOptions = {},
): Extensions => [
  StarterKit.configure({
    // Lowlight replaces the plain code block; list nodes are replaced by
    // extensions that preserve loose lists.
    codeBlock: false,
    bulletList: false,
    orderedList: false,
    link: {
      openOnClick: false,
      autolink: true,
      linkOnPaste: true,
      defaultProtocol: "https",
    },
  }),
  CodeBlockLowlight.configure({ lowlight: getLowlight() }),
  LooseBulletList,
  LooseOrderedList,
  TaskList,
  TaskItem.configure({ nested: true }),
  TableKit.configure({ table: { resizable: false } }),
  Image.configure({ inline: false, allowBase64: false }),
  Callout,
  Placeholder.configure({
    placeholder: options.placeholder ?? DEFAULT_EDITOR_PLACEHOLDER,
  }),
  Markdown,
];

/** Returns a Markdown manager backed by the shared extension kit. */
export const createMarkdownManager = (): MarkdownManager =>
  new MarkdownManager({
    extensions: buildEditorExtensions(),
    indentation: { style: "space", size: 2 },
  });

let roundTripManager: MarkdownManager | null = null;

const getRoundTripManager = (): MarkdownManager => {
  roundTripManager ??= createMarkdownManager();
  return roundTripManager;
};

/**
 * Converts Markdown through the rich editor's parser and serializer.
 *
 * Returns `null` when the conversion fails. The browser must never be left with
 * a partially converted document, so callers must treat `null` as "rich editing
 * is not available".
 */
export const roundTripMarkdown = (markdown: string): string | null => {
  try {
    const manager = getRoundTripManager();
    return manager.serialize(manager.parse(markdown));
  } catch {
    return null;
  }
};

/** Parses Markdown into Tiptap JSON without needing a DOM. */
export const parseMarkdownToEditorJson = (
  markdown: string,
): JSONContent | null => {
  try {
    return getRoundTripManager().parse(markdown);
  } catch {
    return null;
  }
};
