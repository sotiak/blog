import type { JSONContent } from "@tiptap/core";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BubbleToolbar } from "./BubbleToolbar";
import { EditorContextMenu } from "./EditorContextMenu";
import { buildEditorExtensions, parseMarkdownToEditorJson } from "./extensions";
import {
  createImageResolver,
  restoreMarkdownImageUrls,
  rewriteImageSources,
} from "./image-sources";
import {
  createSlashCommandExtension,
  SlashMenu,
  type SlashMenuController,
  type SlashMenuSnapshot,
  type SlashMenuState,
} from "./slash-command";

/** Result of uploading one pasted/dropped image. */
export type ImageUploadOutcome =
  | { ok: true; filename: string; objectUrl: string }
  | { ok: false; message: string };

export type RichEditorProps = {
  initialMarkdown: string;
  imageUrls: ReadonlyMap<string, string>;
  disabled?: boolean;
  onMarkdownChange: (markdown: string) => void;
  onRequestImageUpload: (file: File) => Promise<ImageUploadOutcome>;
  onUploadError: (message: string) => void;
};

const EMPTY_DOCUMENT: JSONContent = {
  type: "doc",
  content: [{ type: "paragraph" }],
};

const extractImageFiles = (data: DataTransfer | null): File[] => {
  if (!data) return [];
  return [...data.files].filter((file) => file.type.startsWith("image/"));
};

const loadInitialDocument = (
  markdown: string,
  imageUrls: ReadonlyMap<string, string>,
): JSONContent => {
  const parsed = parseMarkdownToEditorJson(markdown);
  if (!parsed) return EMPTY_DOCUMENT;
  return rewriteImageSources(parsed, createImageResolver(imageUrls));
};

/**
 * Rich-text editor (Tiptap 3 + official Markdown extension).
 *
 * The editor never persists Tiptap JSON: every update is serialized back to
 * Markdown, with local `blob:` image URLs restored to relative `./file` paths.
 * Mounting this component does not call `onMarkdownChange`, so opening a draft
 * cannot rewrite its body.
 */
export const RichEditor = ({
  initialMarkdown,
  imageUrls,
  disabled = false,
  onMarkdownChange,
  onRequestImageUpload,
  onUploadError,
}: RichEditorProps) => {
  const [slashSnapshot, setSlashSnapshot] = useState<SlashMenuSnapshot | null>(
    null,
  );
  const [slashSelection, setSlashSelection] = useState(0);

  const controllerRef = useRef<SlashMenuController | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadHandlerRef = useRef(onRequestImageUpload);
  const uploadErrorRef = useRef(onUploadError);
  const blobUrlsRef = useRef(new Map<string, string>());

  uploadHandlerRef.current = onRequestImageUpload;
  uploadErrorRef.current = onUploadError;

  // Built once per mount: the parent remounts this component when the draft or
  // the editing mode changes, and later image URL updates are applied below.
  const initialDocumentRef = useRef<JSONContent | null>(null);
  if (initialDocumentRef.current === null) {
    initialDocumentRef.current = loadInitialDocument(
      initialMarkdown,
      imageUrls,
    );
  }
  const initialDocument = initialDocumentRef.current;

  // Remember which blob URL belongs to which asset filename for serialization.
  useEffect(() => {
    for (const [filename, url] of imageUrls) {
      blobUrlsRef.current.set(url, filename);
    }
  }, [imageUrls]);

  const serialize = useCallback((editor: Editor): string => {
    const markdown = editor.getMarkdown();
    return restoreMarkdownImageUrls(markdown, blobUrlsRef.current);
  }, []);

  const insertImages = useCallback(async (files: readonly File[]) => {
    const editor = editorRef.current;
    if (!editor) return;

    for (const file of files) {
      const result = await uploadHandlerRef.current(file);
      if (!result.ok) {
        uploadErrorRef.current(result.message);
        continue;
      }

      blobUrlsRef.current.set(result.objectUrl, result.filename);
      editor
        .chain()
        .focus()
        .insertContent({
          type: "image",
          attrs: { src: result.objectUrl, alt: result.filename, title: null },
        })
        .run();
    }
  }, []);

  const insertImagesRef = useRef(insertImages);
  insertImagesRef.current = insertImages;

  const extensions = useMemo(
    () =>
      buildEditorExtensions().concat(
        createSlashCommandExtension({
          onStateChange: (snapshot) => {
            setSlashSnapshot(snapshot);
            setSlashSelection(0);
          },
          controllerRef,
          requestImageUpload: () => {
            fileInputRef.current?.click();
          },
        }),
      ),
    [],
  );

  const editor = useEditor({
    extensions,
    content: initialDocument,
    editable: !disabled,
    editorProps: {
      attributes: {
        class: "prose-editor tiptap-content min-h-96 outline-none",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "本文エディタ",
      },
      handlePaste: (_view, event) => {
        const files = extractImageFiles(event.clipboardData);
        if (files.length === 0) return false;
        event.preventDefault();
        void insertImagesRef.current(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = extractImageFiles(event.dataTransfer);
        if (files.length === 0) return false;
        event.preventDefault();
        void insertImagesRef.current(files);
        return true;
      },
    },
    onUpdate: ({ editor: current }) => {
      onMarkdownChange(serialize(current));
    },
  });

  useEffect(() => {
    editorRef.current = editor ?? null;
  }, [editor]);

  // Resolve relative image references once the locally stored blobs are known.
  useEffect(() => {
    if (!editor || imageUrls.size === 0) return;

    const json = editor.getJSON() as JSONContent;
    const resolved = rewriteImageSources(json, createImageResolver(imageUrls));
    if (JSON.stringify(json) === JSON.stringify(resolved)) return;

    editor.commands.setContent(resolved, { emitUpdate: false });
  }, [editor, imageUrls]);

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  const slashState: SlashMenuState | null = slashSnapshot
    ? {
        ...slashSnapshot,
        selectedIndex: Math.min(
          slashSelection,
          Math.max(0, slashSnapshot.items.length - 1),
        ),
      }
    : null;

  const moveSelection = useCallback(
    (delta: number) => {
      setSlashSelection((currentIndex) => {
        const count = slashSnapshot?.items.length ?? 0;
        if (count === 0) return 0;
        return (currentIndex + delta + count) % count;
      });
    },
    [slashSnapshot],
  );

  return (
    <div className="flex flex-col" aria-busy={disabled}>
      {editor ? (
        <EditorContextMenu
          editor={editor}
          onUploadImage={() => fileInputRef.current?.click()}
        >
          <BubbleToolbar editor={editor} />
          <EditorContent editor={editor} />
        </EditorContextMenu>
      ) : null}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
        multiple
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length > 0) void insertImagesRef.current(files);
        }}
      />
      {slashState ? (
        <SlashMenu
          state={slashState}
          controllerRef={controllerRef}
          onMoveSelection={moveSelection}
        />
      ) : null}
    </div>
  );
};
