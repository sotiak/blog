import { Extension, type Editor, type Range } from "@tiptap/core";
import Suggestion from "@tiptap/suggestion";
import { useEffect, useRef, type MutableRefObject } from "react";
import menuStyles from "../components/ui/menu.module.css";
import popupStyles from "../components/ui/popup-surface.module.css";

/**
 * Slash command menu (typed `/` at the start of a block).
 *
 * Items are plain data with a `run` callback. The popup is a React component
 * positioned from the suggestion's cursor rect, so focus stays in the editor.
 * Keyboard handling is IME-safe: keys are only intercepted while not composing.
 */

export type SlashCommandContext = {
  editor: Editor;
  range: Range;
  requestImageUpload: () => void;
};

export type SlashCommandItem = {
  id: string;
  label: string;
  description: string;
  keywords: string[];
  run: (context: SlashCommandContext) => void;
};

const replaceWith = (
  editor: Editor,
  range: Range,
  insert: () => void,
): void => {
  editor.chain().focus().deleteRange(range).run();
  insert();
};

export const SLASH_COMMANDS: readonly SlashCommandItem[] = [
  {
    id: "heading2",
    label: "見出し2",
    description: "セクションの見出し",
    keywords: ["h2", "heading", "見出し"],
    run: ({ editor, range }) =>
      replaceWith(editor, range, () => {
        editor.chain().focus().setHeading({ level: 2 }).run();
      }),
  },
  {
    id: "heading3",
    label: "見出し3",
    description: "小さな見出し",
    keywords: ["h3", "heading", "見出し"],
    run: ({ editor, range }) =>
      replaceWith(editor, range, () => {
        editor.chain().focus().setHeading({ level: 3 }).run();
      }),
  },
  {
    id: "bulletList",
    label: "箇条書き",
    description: "番号なしリスト",
    keywords: ["list", "bullet", "リスト", "箇条書き"],
    run: ({ editor, range }) =>
      replaceWith(editor, range, () => {
        editor.chain().focus().toggleBulletList().run();
      }),
  },
  {
    id: "orderedList",
    label: "番号付きリスト",
    description: "順序のあるリスト",
    keywords: ["list", "ordered", "番号"],
    run: ({ editor, range }) =>
      replaceWith(editor, range, () => {
        editor.chain().focus().toggleOrderedList().run();
      }),
  },
  {
    id: "taskList",
    label: "タスクリスト",
    description: "チェックボックス付きリスト",
    keywords: ["task", "todo", "チェック"],
    run: ({ editor, range }) =>
      replaceWith(editor, range, () => {
        editor.chain().focus().toggleTaskList().run();
      }),
  },
  {
    id: "table",
    label: "表",
    description: "3 行 3 列のテーブル",
    keywords: ["table", "テーブル", "表"],
    run: ({ editor, range }) =>
      replaceWith(editor, range, () => {
        editor
          .chain()
          .focus()
          .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
          .run();
      }),
  },
  {
    id: "codeBlock",
    label: "コードブロック",
    description: "言語付きのコード",
    keywords: ["code", "コード", "pre"],
    run: ({ editor, range }) =>
      replaceWith(editor, range, () => {
        editor.chain().focus().toggleCodeBlock().run();
      }),
  },
  {
    id: "calloutNote",
    label: "Callout (Note)",
    description: "補足情報の注記",
    keywords: ["callout", "note", "注記"],
    run: ({ editor, range }) =>
      replaceWith(editor, range, () => {
        editor.chain().focus().insertCallout("note").run();
      }),
  },
  {
    id: "calloutWarning",
    label: "Callout (Warning)",
    description: "警告の注記",
    keywords: ["callout", "warning", "警告"],
    run: ({ editor, range }) =>
      replaceWith(editor, range, () => {
        editor.chain().focus().insertCallout("warning").run();
      }),
  },
  {
    id: "calloutCaution",
    label: "Callout (Caution)",
    description: "注意喚起の注記",
    keywords: ["callout", "caution", "注意"],
    run: ({ editor, range }) =>
      replaceWith(editor, range, () => {
        editor.chain().focus().insertCallout("caution").run();
      }),
  },
  {
    id: "image",
    label: "画像をアップロード",
    description: "端末から画像を選択",
    keywords: ["image", "画像", "upload"],
    run: ({ editor, range, requestImageUpload }) => {
      editor.chain().focus().deleteRange(range).run();
      requestImageUpload();
    },
  },
];

/** Filters the slash menu items by label or keyword. */
export const filterSlashCommands = (query: string): SlashCommandItem[] => {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) return [...SLASH_COMMANDS];

  return SLASH_COMMANDS.filter(
    (item) =>
      item.label.toLowerCase().includes(normalized) ||
      item.keywords.some((keyword) =>
        keyword.toLowerCase().includes(normalized),
      ),
  );
};

/** Snapshot of the open slash menu. */
export type SlashMenuState = {
  items: SlashCommandItem[];
  selectedIndex: number;
  query: string;
  getRect: (() => DOMRect | null) | null;
  select: (item: SlashCommandItem) => void;
};

/** A snapshot without the React-owned selection index. */
export type SlashMenuSnapshot = Omit<SlashMenuState, "selectedIndex">;

/** Imperative keyboard handler exposed by the menu component. */
export type SlashMenuController = {
  onKeyDown: (event: KeyboardEvent) => boolean;
};

export type SlashCommandExtensionOptions = {
  onStateChange: (snapshot: SlashMenuSnapshot | null) => void;
  controllerRef: MutableRefObject<SlashMenuController | null>;
  requestImageUpload: () => void;
};

/** Creates the suggestion plugin extension for the slash menu. */
export const createSlashCommandExtension = (
  options: SlashCommandExtensionOptions,
): Extension =>
  Extension.create({
    name: "slashCommand",

    addProseMirrorPlugins() {
      return [
        Suggestion<SlashCommandItem>({
          editor: this.editor,
          char: "/",
          startOfLine: true,
          allowSpaces: false,
          items: ({ query }) => filterSlashCommands(query),
          command: ({ editor, range, props }) => {
            props.run({
              editor,
              range,
              requestImageUpload: options.requestImageUpload,
            });
          },
          render: () => ({
            onStart: (props) => {
              options.onStateChange({
                items: props.items,
                query: props.query,
                getRect: props.clientRect ?? null,
                select: props.command,
              });
            },
            onUpdate: (props) => {
              options.onStateChange({
                items: props.items,
                query: props.query,
                getRect: props.clientRect ?? null,
                select: props.command,
              });
            },
            onExit: () => options.onStateChange(null),
            onKeyDown: ({ event }) => {
              if (event.isComposing) return false;
              return options.controllerRef.current?.onKeyDown(event) ?? false;
            },
          }),
        }),
      ];
    },
  });

export type SlashMenuProps = {
  state: SlashMenuState;
  controllerRef: MutableRefObject<SlashMenuController | null>;
  onMoveSelection: (delta: number) => void;
};

/** Renders the slash menu popup and wires arrow/enter keys. */
export const SlashMenu = ({
  state,
  controllerRef,
  onMoveSelection,
}: SlashMenuProps) => {
  const stateRef = useRef(state);
  const moveRef = useRef(onMoveSelection);

  useEffect(() => {
    stateRef.current = state;
    moveRef.current = onMoveSelection;

    controllerRef.current = {
      onKeyDown: (event: KeyboardEvent): boolean => {
        const current = stateRef.current;
        if (current.items.length === 0) return false;

        switch (event.key) {
          case "ArrowDown":
            event.preventDefault();
            moveRef.current(1);
            return true;
          case "ArrowUp":
            event.preventDefault();
            moveRef.current(-1);
            return true;
          case "Enter":
          case "Tab": {
            const item = current.items[current.selectedIndex];
            if (!item) return false;
            event.preventDefault();
            current.select(item);
            return true;
          }
          default:
            return false;
        }
      },
    };
  }, [state, controllerRef, onMoveSelection]);

  useEffect(
    () => () => {
      controllerRef.current = null;
    },
    [controllerRef],
  );

  const rect = state.getRect?.() ?? null;
  if (!rect || state.items.length === 0) return null;

  const selectedId = state.items[state.selectedIndex]?.id;

  return (
    <div
      className={`${popupStyles.surface} ${menuStyles.content} fixed z-[90] min-w-56`}
      role="listbox"
      aria-label="挿入メニュー"
      style={{ left: rect.left, top: rect.bottom + 4 }}
    >
      {state.items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="option"
          aria-selected={item.id === selectedId}
          data-menu-item="true"
          data-highlighted={item.id === selectedId ? "true" : undefined}
          className={`${menuStyles.item} flex-col items-start gap-0.5`}
          data-selected={item.id === selectedId ? "true" : undefined}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => state.select(item)}
        >
          <span className="text-[13px] font-medium">{item.label}</span>
          <span className="text-muted text-[11px]">{item.description}</span>
        </button>
      ))}
    </div>
  );
};
