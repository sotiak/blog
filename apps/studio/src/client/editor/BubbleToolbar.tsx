import { useEditorState, type Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import {
  Bold,
  ChevronDown,
  ChevronLeft,
  Code,
  Ellipsis,
  ExternalLink,
  Italic,
  Link,
  List,
  Strikethrough,
  Trash2,
  Underline,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ToolbarButton } from "../components/ToolbarButton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import styles from "./BubbleToolbar.module.css";

const isMac = () =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform);
const mod = (key: string) => (isMac() ? `⌘${key}` : `Ctrl+${key}`);

type TextStyle = "paragraph" | "h1" | "h2" | "h3" | "h4";
type ListStyle = "bullet" | "ordered" | "task" | "none";

const textStyleLabels: Record<TextStyle, string> = {
  paragraph: "通常のテキスト",
  h1: "見出し 1",
  h2: "見出し 2",
  h3: "見出し 3",
  h4: "見出し 4",
};
const listLabels: Record<ListStyle, string> = {
  bullet: "箇条書き",
  ordered: "番号付きリスト",
  task: "チェックリスト",
  none: "なし",
};

export type BubbleToolbarProps = { editor: Editor | null };

const currentTextStyle = (editor: Editor): TextStyle => {
  for (const level of [1, 2, 3, 4] as const) {
    if (editor.isActive("heading", { level })) return `h${level}` as TextStyle;
  }
  return "paragraph";
};
const currentList = (editor: Editor): ListStyle =>
  editor.isActive("bulletList")
    ? "bullet"
    : editor.isActive("orderedList")
      ? "ordered"
      : editor.isActive("taskList")
        ? "task"
        : "none";

const applyTextStyle = (editor: Editor, style: TextStyle) => {
  const chain = editor.chain().focus();
  if (style === "paragraph") chain.setParagraph().run();
  else
    chain
      .toggleHeading({ level: Number(style.slice(1)) as 1 | 2 | 3 | 4 })
      .run();
};
const applyList = (editor: Editor, list: ListStyle) => {
  const chain = editor.chain().focus();
  if (list === "bullet") chain.toggleBulletList().run();
  else if (list === "ordered") chain.toggleOrderedList().run();
  else if (list === "task") chain.toggleTaskList().run();
  else chain.setParagraph().run();
};

const normalizeHref = (raw: string): string =>
  /^(https?:\/\/|mailto:)/i.test(raw) ? raw : `https://${raw}`;

const isValidHref = (raw: string): boolean =>
  raw.length > 0 && !/\s/.test(raw) && !/^\s*javascript:/i.test(raw);

const LinkForm = ({
  editor,
  onClose,
}: {
  editor: Editor;
  onClose: () => void;
}) => {
  const existing = editor.getAttributes("link")["href"];
  const existingHref = typeof existing === "string" ? existing : "";
  const [href, setHref] = useState(existingHref);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const remove = () => {
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    onClose();
  };

  const apply = () => {
    const value = href.trim();
    if (value.length === 0) {
      if (existingHref.length > 0) remove();
      else onClose();
      return;
    }
    if (!isValidHref(value)) return;

    const url = normalizeHref(value);
    const selection = editor.state.selection;
    if (selection.empty) {
      editor
        .chain()
        .focus()
        .insertContent({
          type: "text",
          text: url,
          marks: [{ type: "link", attrs: { href: url } }],
        })
        .run();
    } else {
      editor
        .chain()
        .focus()
        .extendMarkRange("link")
        .setLink({ href: url })
        .run();
    }
    onClose();
  };

  const canOpen = isValidHref(href.trim());

  return (
    <form
      className={styles.linkForm}
      aria-label="リンクを編集"
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
    >
      <button
        type="button"
        className={styles.iconButton}
        aria-label="リンク編集を閉じる"
        onClick={onClose}
      >
        <ChevronLeft aria-hidden="true" />
      </button>
      <input
        ref={inputRef}
        type="url"
        className={styles.linkInlineInput}
        placeholder="Enter link URL"
        aria-label="URL"
        value={href}
        aria-invalid={href.trim().length > 0 && !canOpen}
        onChange={(event) => setHref(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
      />
      <span aria-hidden="true" className={styles.linkDivider} />
      <button
        type="button"
        className={styles.iconButton}
        aria-label="リンクを開く"
        disabled={!canOpen}
        onClick={() => {
          if (canOpen) {
            window.open(
              normalizeHref(href.trim()),
              "_blank",
              "noopener,noreferrer",
            );
          }
        }}
      >
        <ExternalLink aria-hidden="true" />
      </button>
      <button
        type="button"
        className={styles.iconButton}
        aria-label="リンクを解除"
        onClick={remove}
      >
        <Trash2 aria-hidden="true" />
      </button>
    </form>
  );
};

const BubbleContent = ({ editor }: { editor: Editor }) => {
  const [openMenu, setOpenMenu] = useState<"text" | "list" | "more" | null>(
    null,
  );
  const [editingLink, setEditingLink] = useState(false);
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      strike: current.isActive("strike"),
      underline: current.isActive("underline"),
      code: current.isActive("code"),
      link: current.isActive("link"),
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
    }),
  });
  if (editingLink) {
    return (
      <LinkForm
        editor={editor}
        onClose={() => {
          setEditingLink(false);
          editor.chain().focus().run();
        }}
      />
    );
  }

  return (
    <>
      <DropdownMenu
        open={openMenu === "text"}
        onOpenChange={(open) => setOpenMenu(open ? "text" : null)}
      >
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              className={styles.menuTrigger}
              aria-label="テキストスタイル"
              title="テキストスタイル"
            >
              Aa
              <ChevronDown aria-hidden="true" className="size-3.5" />
            </button>
          }
        />
        <DropdownMenuContent
          align="start"
          className={styles.menu}
          style={{ inlineSize: "13.75rem" }}
        >
          <DropdownMenuRadioGroup
            value={currentTextStyle(editor)}
            onValueChange={(value) => {
              applyTextStyle(editor, value as TextStyle);
              setOpenMenu(null);
            }}
          >
            {(["paragraph", "h1", "h2", "h3", "h4"] as const).map((style) => (
              <DropdownMenuRadioItem key={style} value={style}>
                <span className={styles.check}>
                  {currentTextStyle(editor) === style ? "✓" : ""}
                </span>
                {textStyleLabels[style]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu
        open={openMenu === "list"}
        onOpenChange={(open) => setOpenMenu(open ? "list" : null)}
      >
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              className={styles.menuTrigger}
              aria-label="リスト"
              title="リスト"
            >
              <List aria-hidden="true" className="size-4" />
              <ChevronDown aria-hidden="true" className="size-3.5" />
            </button>
          }
        />
        <DropdownMenuContent
          align="start"
          className={styles.menu}
          style={{ inlineSize: "13.75rem" }}
        >
          <DropdownMenuRadioGroup
            value={currentList(editor)}
            onValueChange={(value) => {
              applyList(editor, value as ListStyle);
              setOpenMenu(null);
            }}
          >
            {(["bullet", "ordered", "task"] as const).map((list) => (
              <DropdownMenuRadioItem key={list} value={list}>
                <span className={styles.check}>
                  {currentList(editor) === list ? "✓" : ""}
                </span>
                {listLabels[list]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <span aria-hidden="true" className={styles.divider} />
      <ToolbarButton
        label="太字"
        shortcut={mod("B")}
        pressed={state.bold}
        onClick={() => editor.chain().focus().toggleBold().run()}
      >
        <Bold aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        label="斜体"
        shortcut={mod("I")}
        pressed={state.italic}
        onClick={() => editor.chain().focus().toggleItalic().run()}
      >
        <Italic aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        label="打ち消し線"
        shortcut={mod("⇧S")}
        pressed={state.strike}
        onClick={() => editor.chain().focus().toggleStrike().run()}
      >
        <Strikethrough aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        label="下線"
        shortcut={mod("U")}
        pressed={state.underline}
        onClick={() => editor.chain().focus().toggleUnderline().run()}
      >
        <Underline aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        label="インラインコード"
        shortcut={mod("E")}
        pressed={state.code}
        onClick={() => editor.chain().focus().toggleCode().run()}
      >
        <Code aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        label="リンク"
        shortcut={mod("K")}
        pressed={state.link}
        onClick={() => {
          setOpenMenu(null);
          setEditingLink(true);
        }}
      >
        <Link aria-hidden="true" />
      </ToolbarButton>
      <span aria-hidden="true" className={styles.divider} />
      <DropdownMenu
        open={openMenu === "more"}
        onOpenChange={(open) => setOpenMenu(open ? "more" : null)}
      >
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              className={styles.iconButton}
              aria-label="その他の書式"
              title="その他"
            >
              <Ellipsis aria-hidden="true" />
            </button>
          }
        />
        <DropdownMenuContent
          align="end"
          className={styles.menu}
          style={{ inlineSize: "13.75rem" }}
        >
          <DropdownMenuItem
            disabled={!state.canUndo}
            onClick={() => {
              editor.chain().focus().undo().run();
              setOpenMenu(null);
            }}
          >
            <span className={styles.check} />
            元に戻す<span className={styles.shortcut}>{mod("Z")}</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!state.canRedo}
            onClick={() => {
              editor.chain().focus().redo().run();
              setOpenMenu(null);
            }}
          >
            <span className={styles.check} />
            やり直す<span className={styles.shortcut}>{mod("⇧Z")}</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => {
              editor.chain().focus().clearNodes().unsetAllMarks().run();
              setOpenMenu(null);
            }}
          >
            <span className={styles.check} />
            書式をクリア
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
};

export const BubbleToolbar = ({ editor }: BubbleToolbarProps) => {
  if (!editor) return null;
  return (
    <BubbleMenu editor={editor} className={styles.toolbar}>
      <BubbleContent editor={editor} />
    </BubbleMenu>
  );
};
