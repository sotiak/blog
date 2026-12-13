import { useEffect, useRef, useState } from "react";

/** Document header: title only. Created date lives in the property zone. */
export type DraftHeaderProps = {
  title: string;
  onTitleChange: (title: string) => void;
};

export const DraftHeader = ({ title, onTitleChange }: DraftHeaderProps) => {
  const [value, setValue] = useState(title);
  const focusedRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!focusedRef.current) setValue(title);
  }, [title]);

  useEffect(() => {
    if (title !== "無題") return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [title]);

  const commit = () => {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      setValue(title);
      return;
    }

    if (trimmed !== title) onTitleChange(trimmed);
  };

  return (
    <header className="mb-6 flex flex-col gap-3">
      <label className="sr-only" htmlFor="draft-title">
        記事タイトル
      </label>
      <input
        ref={inputRef}
        id="draft-title"
        type="text"
        value={value}
        maxLength={200}
        placeholder="記事タイトル"
        aria-label="記事タイトル"
        className="document-title-input placeholder:text-field-placeholder w-full border-0 bg-transparent px-0 outline-none"
        onFocus={() => {
          focusedRef.current = true;
        }}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => {
          focusedRef.current = false;
          commit();
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
            event.currentTarget.blur();
          }
        }}
      />
    </header>
  );
};
