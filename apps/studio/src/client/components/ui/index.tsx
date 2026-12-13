/* Local component primitives (Base UI + CSS Modules). No component library. */
import { Popover as BasePopover } from "@base-ui/react/popover";
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import {
  Children,
  Fragment,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";
import { cx, mergeClassName } from "../../../lib/class-names";
import styles from "./primitives.module.css";

export { Button } from "./button";
export { Dialog, type DialogProps } from "./dialog";
export {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
} from "./menu";

export const Card = ({
  children,
  className,
  ...rest
}: {
  children?: ReactNode;
  className?: string;
  [key: string]: unknown;
}) => (
  <div className={mergeClassName(styles.card, className)} {...rest}>
    {children}
  </div>
);
Card.Header = ({
  children,
  className,
  style,
}: {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}) => (
  <div className={mergeClassName(styles.cardHeader, className)} style={style}>
    {children}
  </div>
);
Card.Title = ({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) => (
  <h3 className={mergeClassName(styles.cardTitle, className)}>{children}</h3>
);
Card.Description = ({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) => <p className={cx("text-muted text-xs", className)}>{children}</p>;
Card.Content = ({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) => (
  <div className={mergeClassName(styles.cardContent, className)}>
    {children}
  </div>
);
Card.Footer = ({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) => (
  <div className={mergeClassName(styles.cardFooter, className)}>{children}</div>
);

export const Chip = ({
  children,
  color = "default",
  variant = "soft",
  className,
  ...rest
}: {
  children?: ReactNode;
  color?: string;
  variant?: string;
  className?: string;
  [key: string]: unknown;
}) => (
  <span
    className={mergeClassName(styles.chip, className)}
    data-color={color}
    data-variant={variant}
    {...rest}
  >
    {children}
  </span>
);

export const Alert = ({
  children,
  status = "status",
  className,
  ...rest
}: {
  children?: ReactNode;
  status?: string;
  className?: string;
  [key: string]: unknown;
}) => (
  <div
    className={mergeClassName(styles.alert, className)}
    data-status={status}
    {...rest}
  >
    {children}
  </div>
);
Alert.Indicator = () => null;
Alert.Content = ({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) => (
  <div className={mergeClassName(styles.alertContent, className)}>
    {children}
  </div>
);
Alert.Title = ({ children }: { children?: ReactNode }) => (
  <strong className="text-xs font-semibold">{children}</strong>
);
Alert.Description = ({ children }: { children?: ReactNode }) => (
  <span>{children}</span>
);

export const Spinner = ({ label }: { label?: string }) => (
  <span
    role="status"
    aria-label={label ?? "読み込み中"}
    className={styles.spinner}
  />
);
export const ProgressBar = ({
  children,
  value,
  ...rest
}: {
  children?: ReactNode;
  value?: number;
  [key: string]: unknown;
}) => (
  <div
    className={styles.progress}
    role="progressbar"
    aria-valuenow={value}
    aria-valuemin={0}
    aria-valuemax={100}
    {...rest}
  >
    {children}
  </div>
);
ProgressBar.Track = ({ children }: { children?: ReactNode }) => (
  <div className={styles.progressTrack}>{children}</div>
);
ProgressBar.Fill = () => (
  <div className={styles.progressFill} style={{ width: "100%" }} />
);
export const Separator = ({ className }: { className?: string }) => (
  <div
    role="separator"
    className={mergeClassName(styles.separator, className)}
  />
);

import type { ComponentProps } from "react";
export const Input = ({
  className,
  variant,
  ...rest
}: Omit<ComponentProps<"input">, "className"> & {
  className?: string;
  variant?: string;
}) => (
  <input
    data-variant={variant}
    className={mergeClassName(styles.input, className)}
    {...rest}
  />
);
export const TextArea = ({
  className,
  variant,
  ...rest
}: Omit<ComponentProps<"textarea">, "className"> & {
  className?: string;
  variant?: string;
}) => (
  <textarea
    data-variant={variant}
    className={mergeClassName(styles.textarea, className)}
    {...rest}
  />
);
export const Label = ({
  children,
  className,
  ...rest
}: Omit<ComponentProps<"label">, "className"> & { className?: string }) => (
  <label className={mergeClassName(styles.label, className)} {...rest}>
    {children}
  </label>
);

export const Checkbox = ({
  children,
  isSelected,
  isDisabled,
  onChange,
  className,
}: {
  children?: ReactNode;
  isSelected?: boolean;
  isDisabled?: boolean;
  onChange?: (selected: boolean) => void;
  className?: string;
}) => (
  <label className={mergeClassName(styles.checkbox, className)}>
    <input
      type="checkbox"
      className={styles.checkboxInput}
      checked={isSelected}
      disabled={isDisabled}
      onChange={(event) => onChange?.(event.target.checked)}
    />
    <span>{children}</span>
  </label>
);
Checkbox.Content = ({ children }: { children?: ReactNode }) => <>{children}</>;
Checkbox.Control = ({ children }: { children?: ReactNode }) => <>{children}</>;
Checkbox.Indicator = () => null;

const TableContext = ({ children }: { children?: ReactNode }) => (
  <>{children}</>
);
export const Table = ({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) => (
  <div className={mergeClassName(styles.tableWrap, className)}>{children}</div>
);
Table.ScrollContainer = ({ children }: { children?: ReactNode }) => (
  <>{children}</>
);
Table.Content = ({
  children,
  ["aria-label"]: ariaLabel,
}: {
  children?: ReactNode;
  "aria-label"?: string;
  className?: string;
}) => (
  <table className={styles.table} aria-label={ariaLabel}>
    {children}
  </table>
);
Table.Header = ({ children }: { children?: ReactNode }) => (
  <thead>
    <tr>{children}</tr>
  </thead>
);
Table.Column = ({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
  isRowHeader?: boolean;
}) => <th className={className}>{children}</th>;
Table.Body = ({ children }: { children?: ReactNode }) => (
  <tbody>{children}</tbody>
);
Table.Row = ({
  children,
}: {
  children?: ReactNode;
  [key: string]: unknown;
}) => <tr>{children}</tr>;
Table.Cell = ({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) => <td className={className}>{children}</td>;
void TableContext;

export const Link = ({
  children,
  className,
  ...rest
}: {
  children?: ReactNode;
  className?: string;
  [key: string]: unknown;
}) => (
  <a className={mergeClassName(styles.link, className)} {...(rest as object)}>
    {children}
  </a>
);

export const Breadcrumbs = ({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
  ["aria-label"]?: string;
}) => (
  <span className={mergeClassName(styles.breadcrumbs, className)}>
    {children}
  </span>
);
Breadcrumbs.Item = ({
  children,
  href,
  className,
  ...rest
}: {
  children?: ReactNode;
  href?: string;
  className?: string;
  [key: string]: unknown;
}) => {
  const current = typeof rest["aria-current"] === "string";
  return (
    <span
      className={mergeClassName(styles.breadcrumbsItem, className)}
      data-current={current || undefined}
      {...rest}
    >
      {href ? <a href={href}>{children}</a> : children}
    </span>
  );
};

export const CloseButton = ({
  onPress,
  onClick,
  "aria-label": ariaLabel,
}: {
  onPress?: () => void;
  onClick?: () => void;
  "aria-label"?: string;
}) => (
  <button
    type="button"
    aria-label={ariaLabel ?? "閉じる"}
    className="hover:bg-default ml-auto inline-flex size-7 items-center justify-center rounded-md"
    onClick={onClick ?? onPress}
  >
    ✕
  </button>
);

const tooltipTrigger = (children: ReactNode): ReactElement | null => {
  const list = Children.toArray(children) as ReactElement[];
  return list[0] ?? null;
};
type TooltipSide = "top" | "right" | "bottom" | "left";

export const Tooltip = ({
  children,
  delay = 300,
  placement,
  side = "top",
}: {
  children?: ReactNode;
  delay?: number;
  placement?: TooltipSide;
  side?: TooltipSide;
}) => {
  const trigger = tooltipTrigger(children);
  const content = Children.toArray(children).slice(1);
  if (!trigger) return <>{children}</>;
  return (
    <BaseTooltip.Provider delay={delay}>
      <BaseTooltip.Root>
        <BaseTooltip.Trigger render={<span className="inline-flex" />}>
          {trigger}
        </BaseTooltip.Trigger>
        <BaseTooltip.Portal>
          <BaseTooltip.Positioner side={placement ?? side} sideOffset={6}>
            <BaseTooltip.Popup className={styles.tooltip}>
              {content}
            </BaseTooltip.Popup>
          </BaseTooltip.Positioner>
        </BaseTooltip.Portal>
      </BaseTooltip.Root>
    </BaseTooltip.Provider>
  );
};
Tooltip.Content = ({
  children,
  shortcut,
}: {
  children?: ReactNode;
  shortcut?: string;
  placement?: string;
  side?: string;
}) => (
  <span className={styles.tooltipContent}>
    {children}
    {shortcut ? <kbd className={styles.tooltipKbd}>{shortcut}</kbd> : null}
  </span>
);

export const Popover = ({
  children,
  isOpen,
  onOpenChange,
}: {
  children?: ReactNode;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}) => (
  <BasePopover.Root open={isOpen} onOpenChange={onOpenChange}>
    {children}
  </BasePopover.Root>
);
Popover.Trigger = ({
  children,
  className,
  ...rest
}: {
  children?: ReactNode;
  className?: string;
  [key: string]: unknown;
}) => (
  <BasePopover.Trigger
    render={<div className={className} />}
    {...(rest as object)}
  >
    {children}
  </BasePopover.Trigger>
);
const parsePlacement = (placement?: string) => {
  const [side = "bottom", align = "start"] = (
    placement ?? "bottom start"
  ).split(" ");
  return {
    side: side as "top" | "bottom" | "left" | "right",
    align: align as "start" | "center" | "end",
  };
};
Popover.Content = ({
  children,
  className,
  placement,
  offset,
  ...rest
}: {
  children?: ReactNode;
  className?: string;
  placement?: string;
  offset?: number;
  [key: string]: unknown;
}) => {
  const { side, align } = parsePlacement(placement);
  return (
    <BasePopover.Portal>
      <BasePopover.Positioner
        side={side}
        align={align}
        sideOffset={offset ?? 4}
      >
        <BasePopover.Popup
          className={mergeClassName(styles.popover, className)}
          {...(rest as object)}
        >
          {children}
        </BasePopover.Popup>
      </BasePopover.Positioner>
    </BasePopover.Portal>
  );
};
Popover.Dialog = ({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
  ["aria-label"]?: string;
}) => <div className={className}>{children}</div>;

export const useOverlayState = ({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) => ({
  isOpen,
  setOpen: onOpenChange,
  open: () => onOpenChange(true),
  close: () => onOpenChange(false),
  toggle: () => onOpenChange(!isOpen),
});

export const FragmentWrapper = Fragment;
