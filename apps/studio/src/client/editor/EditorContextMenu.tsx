import type { Editor } from "@tiptap/react";
import {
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
  Table as TableIcon,
} from "lucide-react";
import { type ReactNode } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
} from "../components/ui/menu";

export type EditorContextMenuProps = {
  editor: Editor;
  onUploadImage: () => void;
  children: ReactNode;
};

const icon = (node: ReactNode) => <span data-icon="inline-start">{node}</span>;

/** Editor right-click menu, built on Base UI ContextMenu. */
export const EditorContextMenu = ({
  editor,
  onUploadImage,
  children,
}: EditorContextMenuProps) => {
  const inTable = editor.isActive("table");

  return (
    <ContextMenu>
      <ContextMenuTrigger className="flex flex-col">
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-60" aria-label="挿入メニュー">
        <MenuGroup>
          <MenuGroupLabel>見出し</MenuGroupLabel>
          <MenuItem
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 2 }).run()
            }
          >
            {icon(<Heading2 className="size-4" />)}見出し2
            <span className="text-muted ml-auto text-[11px]">H2</span>
          </MenuItem>
          <MenuItem
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 3 }).run()
            }
          >
            {icon(<Heading3 className="size-4" />)}見出し3
            <span className="text-muted ml-auto text-[11px]">H3</span>
          </MenuItem>
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel>ブロック</MenuGroupLabel>
          <MenuItem
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            {icon(<List className="size-4" />)}箇条書き
          </MenuItem>
          <MenuItem
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          >
            {icon(<ListOrdered className="size-4" />)}番号付き
          </MenuItem>
          <MenuItem
            onClick={() => editor.chain().focus().toggleTaskList().run()}
          >
            {icon(<ListTodo className="size-4" />)}タスク
          </MenuItem>
          <MenuItem
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
          >
            {icon(<Quote className="size-4" />)}引用
          </MenuItem>
          <MenuItem
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          >
            {icon(<Code className="size-4" />)}コードブロック
          </MenuItem>
          <MenuItem
            onClick={() => editor.chain().focus().setHorizontalRule().run()}
          >
            {icon(<Minus className="size-4" />)}水平線
          </MenuItem>
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel>挿入</MenuGroupLabel>
          <MenuItem
            onClick={() =>
              editor
                .chain()
                .focus()
                .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                .run()
            }
          >
            {icon(<TableIcon className="size-4" />)}テーブル（3×3）
          </MenuItem>
          <MenuItem onClick={onUploadImage}>
            {icon(<ImagePlus className="size-4" />)}画像を挿入…
          </MenuItem>
        </MenuGroup>
        {inTable ? (
          <>
            <MenuSeparator />
            <MenuGroup>
              <MenuGroupLabel>テーブル</MenuGroupLabel>
              <MenuItem
                onClick={() => editor.chain().focus().addRowAfter().run()}
              >
                {icon(<Plus className="size-4" />)}行を追加
              </MenuItem>
              <MenuItem
                variant="destructive"
                onClick={() => editor.chain().focus().deleteRow().run()}
              >
                {icon(<Minus className="size-4" />)}行を削除
              </MenuItem>
              <MenuItem
                onClick={() => editor.chain().focus().addColumnAfter().run()}
              >
                {icon(<Plus className="size-4" />)}列を追加
              </MenuItem>
              <MenuItem
                variant="destructive"
                onClick={() => editor.chain().focus().deleteColumn().run()}
              >
                {icon(<Minus className="size-4" />)}列を削除
              </MenuItem>
              <MenuItem
                variant="destructive"
                onClick={() => editor.chain().focus().deleteTable().run()}
              >
                {icon(<CodeXml className="size-4" />)}テーブルを削除
              </MenuItem>
            </MenuGroup>
          </>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  );
};
