import { useEffect, useState } from "react";
import { Dialog } from "../components/Dialog";
import { Input, Label } from "../components/ui";
import { Button } from "../components/ui/button";

/** Link insertion/editing dialog for the rich editor. */
export type LinkDialogProps = {
  open: boolean;
  initialHref: string;
  onClose: () => void;
  /** `null` removes the link mark. */
  onSubmit: (href: string | null) => void;
};

export const LinkDialog = ({
  open,
  initialHref,
  onClose,
  onSubmit,
}: LinkDialogProps) => {
  const [href, setHref] = useState(initialHref);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setHref(initialHref);
      setError(null);
    }
  }, [open, initialHref]);

  const submit = () => {
    const value = href.trim();
    if (value.length > 0 && /\s/.test(value)) {
      setError("URL に空白は使用できません。");
      return;
    }

    onSubmit(value.length > 0 ? value : null);
  };

  return (
    <Dialog
      open={open}
      title="リンク"
      description="選択したテキストにリンクを設定します。空欄で保存するとリンクを解除します。"
      onClose={onClose}
      width="sm"
      footer={
        <>
          <Button size="sm" variant="secondary" onClick={onClose}>
            キャンセル
          </Button>
          <Button size="sm" variant="default" onClick={submit}>
            適用
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Label htmlFor="link-dialog-href">URL</Label>
        <Input
          id="link-dialog-href"
          type="text"
          aria-label="URL"
          value={href}
          autoFocus
          placeholder="https://example.com"
          aria-invalid={error !== null}
          onChange={(event) => {
            setHref(event.target.value);
            setError(null);
          }}
        />
        {error ? (
          <p className="text-danger text-sm" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
};
