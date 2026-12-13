import { Button as BaseButton } from "@base-ui/react/button";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { mergeClassName } from "../../../lib/class-names";
import styles from "./button.module.css";

type Variant =
  "default" | "outline" | "secondary" | "ghost" | "destructive" | "link";
type Size = "default" | "xs" | "sm" | "lg" | "icon" | "icon-sm";

export type ButtonProps = {
  children?: ReactNode;
  variant?: Variant;
  size?: Size;
  fullWidth?: boolean;
  isDisabled?: boolean;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
  type?: "button" | "submit" | "reset";
  onPress?: () => void;
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  "aria-label"?: string;
  "aria-haspopup"?: string;
  "aria-expanded"?: boolean;
  "aria-pressed"?: boolean;
  "aria-description"?: string | undefined;
  "aria-invalid"?: boolean;
  "aria-controls"?: string;
  "aria-labelledby"?: string;
  "data-testid"?: string;
};

export const Button = ({
  children,
  variant = "default",
  size = "default",
  fullWidth = false,
  isDisabled = false,
  disabled = false,
  className,
  style,
  type = "button",
  onPress,
  onClick,
  ...rest
}: ButtonProps) => (
  <BaseButton
    type={type}
    disabled={isDisabled || disabled}
    data-variant={variant}
    data-size={size}
    data-full-width={fullWidth || undefined}
    className={mergeClassName(styles.button, className)}
    style={style}
    onClick={onClick ?? (onPress ? () => onPress() : undefined)}
    {...(rest as ComponentProps<typeof BaseButton>)}
  >
    {children}
  </BaseButton>
);
