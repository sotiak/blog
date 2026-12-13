import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { type ReactNode, useEffect } from "react";
import styles from "./dialog.module.css";

export type DialogProps = {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  variant?: "modal" | "sheet";
  width?: "sm" | "md" | "lg";
  preventEscape?: boolean;
};

const sizes = { sm: "sm", md: "md", lg: "lg" } as const;

/** Shared dialog: Base UI Dialog, scrollable body + pinned footer/header. */
export const Dialog = ({
  open,
  title,
  description,
  onClose,
  children,
  footer,
  variant = "modal",
  width = "md",
  preventEscape = false,
}: DialogProps) => {
  useEffect(() => {
    if (!open || !preventEscape) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("keydown", handler, true);
    return () => document.removeEventListener("keydown", handler, true);
  }, [open, preventEscape]);

  return (
    <BaseDialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className={styles.overlay} />
        <div className={styles.viewport}>
          <BaseDialog.Popup
            className={styles.dialog}
            data-slot="modal-dialog"
            data-size={sizes[width]}
            data-variant={variant}
            aria-label={title}
          >
            <div className={styles.header} data-slot="modal-header">
              <div>
                <BaseDialog.Title className={styles.heading}>
                  {title}
                </BaseDialog.Title>
                {description ? (
                  <p className={styles.description}>{description}</p>
                ) : null}
              </div>
              <BaseDialog.Close
                aria-label="閉じる"
                className="text-muted hover:bg-default inline-flex size-7 items-center justify-center rounded-md"
              >
                ✕
              </BaseDialog.Close>
            </div>
            <div className={styles.body} data-slot="modal-body">
              {children}
            </div>
            {footer ? (
              <div className={styles.footer} data-slot="modal-footer">
                {footer}
              </div>
            ) : null}
          </BaseDialog.Popup>
        </div>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
};
