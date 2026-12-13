import type { CalloutType } from "@blog/content";
import type { Editor } from "@tiptap/react";
import {
  ChevronRight,
  CircleExclamationPoint,
  Code,
  CodeXml,
  Heading2,
  Heading3,
  ImagePlus,
  List,
  ListOrdered,
  ListTodo,
  Minus,
  Plus,
  Quote,
  StickyNote,
  Table as TableIcon,
  TriangleExclamationPoint,
} from "lucide-react";
import { type ReactNode } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuGroupLabel,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSubmenuContent,
  ContextMenuSubmenuRoot,
  ContextMenuSubmenuTrigger,
  ContextMenuTrigger,
} from "../components/ui/context-menu";

export type EditorContextMenuProps = {
  editor: Editor;
  onUploadImage: () => void;
  children: ReactNode;
};

const icon = (node: ReactNode) => <span data-icon="inline-start">{node}</span>;

/** Editor right-click menu, built on Base UI ContextMenu (+ submenu). */
export const EditorContextMenu = ({
  editor,
  onUploadImage,
  children,
}: EditorContextMenuProps) => {
  const callout = (type: CalloutType) => () =>
    editor.chain().focus().insertCallout(type).run();
  const inTable = editor.isActive("table");

  return (
    <ContextMenu>
      <ContextMenuTrigger className="flex flex-col">
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-60" aria-label="挿入メニュー">
        <ContextMenuGroup>
          <ContextMenuGroupLabel>見出し</ContextMenuGroupLabel>
          <ContextMenuItem
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 2 }).run()
            }
          >
            {icon(<Heading2 className="size-4" />)}見出し2
            <span className="text-muted ml-auto text-[11px]">H2</span>
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 3 }).run()
            }
          >
            {icon(<Heading3 className="size-4" />)}見出し3
            <span className="text-muted ml-auto text-[11px]">H3</span>
          </ContextMenuItem>
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuGroup>
          <ContextMenuGroupLabel>ブロック</ContextMenuGroupLabel>
          <ContextMenuItem
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            {icon(<List className="size-4" />)}箇条書き
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          >
            {icon(<ListOrdered className="size-4" />)}番号付き
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() => editor.chain().focus().toggleTaskList().run()}
          >
            {icon(<ListTodo className="size-4" />)}タスク
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
          >
            {icon(<Quote className="size-4" />)}引用
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          >
            {icon(<Code className="size-4" />)}コードブロック
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() => editor.chain().focus().setHorizontalRule().run()}
          >
            {icon(<Minus className="size-4" />)}水平線
          </ContextMenuItem>
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuGroup>
          <ContextMenuGroupLabel>挿入</ContextMenuGroupLabel>
          <ContextMenuItem
            onClick={() =>
              editor
                .chain()
                .focus()
                .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                .run()
            }
          >
            {icon(<TableIcon className="size-4" />)}テーブル（3×3）
          </ContextMenuItem>
          <ContextMenuItem onClick={onUploadImage}>
            {icon(<ImagePlus className="size-4" />)}画像を挿入…
          </ContextMenuItem>
          <ContextMenuSubmenuRoot>
            <ContextMenuSubmenuTrigger>
              {icon(<StickyNote className="size-4" />)}Callout
              <span className="ml-auto">
                <ChevronRight className="size-3.5" />
              </span>
            </ContextMenuSubmenuTrigger>
            <ContextMenuSubmenuContent
              className="min-w-40"
              aria-label="Calloutのサブメニュー"
            >
              <ContextMenuItem onClick={callout("note")}>
                {icon(<StickyNote className="size-4" />)}Note
              </ContextMenuItem>
              <ContextMenuItem onClick={callout("warning")}>
                {icon(<TriangleExclamationPoint className="size-4" />)}Warning
              </ContextMenuItem>
              <ContextMenuItem onClick={callout("caution")}>
                {icon(<CircleExclamationPoint className="size-4" />)}Caution
              </ContextMenuItem>
            </ContextMenuSubmenuContent>
          </ContextMenuSubmenuRoot>
        </ContextMenuGroup>
        {inTable ? (
          <>
            <ContextMenuSeparator />
            <ContextMenuGroup>
              <ContextMenuGroupLabel>テーブル</ContextMenuGroupLabel>
              <ContextMenuItem
                onClick={() => editor.chain().focus().addRowAfter().run()}
              >
                {icon(<Plus className="size-4" />)}行を追加
              </ContextMenuItem>
              <ContextMenuItem
                variant="destructive"
                onClick={() => editor.chain().focus().deleteRow().run()}
              >
                {icon(<Minus className="size-4" />)}行を削除
              </ContextMenuItem>
              <ContextMenuItem
                onClick={() => editor.chain().focus().addColumnAfter().run()}
              >
                {icon(<Plus className="size-4" />)}列を追加
              </ContextMenuItem>
              <ContextMenuItem
                variant="destructive"
                onClick={() => editor.chain().focus().deleteColumn().run()}
              >
                {icon(<Minus className="size-4" />)}列を削除
              </ContextMenuItem>
              <ContextMenuItem
                variant="destructive"
                onClick={() => editor.chain().focus().deleteTable().run()}
              >
                {icon(<CodeXml className="size-4" />)}テーブルを削除
              </ContextMenuItem>
            </ContextMenuGroup>
          </>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  );
};
