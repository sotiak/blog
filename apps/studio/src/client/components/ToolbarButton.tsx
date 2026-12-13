import type { ReactNode } from "react";
import { Tooltip } from "./ui";
import { Button } from "./ui/button";

/** Small icon-only button used by the selection bubble. */
export type ToolbarButtonProps = {
  label: string;
  shortcut?: string;
  className?: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
};

export const ToolbarButton = ({
  label,
  shortcut,
  className,
  pressed = false,
  disabled = false,
  onClick,
  children,
}: ToolbarButtonProps) => (
  <Tooltip delay={300}>
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label={label}
      aria-pressed={pressed}
      isDisabled={disabled}
      onClick={onClick}
      className={className}
    >
      {children}
    </Button>
    <Tooltip.Content shortcut={shortcut}>{label}</Tooltip.Content>
  </Tooltip>
);
