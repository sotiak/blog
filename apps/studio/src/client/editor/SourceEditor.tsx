/** Plain Markdown source editor. */
export type SourceEditorProps = {
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
};

/**
 * Textarea-based Markdown editor.
 *
 * The value is the raw body only (frontmatter has its own form). No automatic
 * formatting is applied, so the exact bytes the user sees are saved.
 */
export const SourceEditor = ({
  value,
  onChange,
  readOnly = false,
}: SourceEditorProps) => (
  <div className="flex flex-col gap-1">
    <label className="sr-only" htmlFor="studio-source-editor">
      Markdown ソース
    </label>
    <textarea
      id="studio-source-editor"
      className="text-foreground min-h-[60vh] w-full resize-none border-0 bg-transparent px-0 font-mono text-sm leading-relaxed outline-none"
      value={value}
      readOnly={readOnly}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      aria-describedby="studio-source-editor-help"
      onChange={(event) => onChange(event.target.value)}
    />
    <p id="studio-source-editor-help" className="text-muted text-xs">
      本文の Markdown
      を直接編集しています。フロントマターはメタデータパネルで編集します。
    </p>
  </div>
);
