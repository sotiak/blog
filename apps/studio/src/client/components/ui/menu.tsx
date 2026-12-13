import { Menu as BaseMenu } from "@base-ui/react/menu";
import type { ReactNode } from "react";
import { mergeClassName } from "../../../lib/class-names";
import menuStyles from "./menu.module.css";
import { PopupSurface } from "./popup-surface";

/** Base UI menu content helpers (Portal + Positioner + PopupSurface). */
export type MenuContentProps = BaseMenu.Popup.Props & {
  align?: "start" | "center" | "end";
  alignOffset?: number;
  side?: "top" | "bottom" | "left" | "right";
  sideOffset?: number;
  className?: string;
  children?: ReactNode;
};

export const MenuContent = ({
  children,
  className,
  align = "start",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 4,
  ...props
}: MenuContentProps) => (
  <BaseMenu.Portal>
    <BaseMenu.Positioner
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      className={menuStyles.positioner}
    >
      <BaseMenu.Popup
        render={<PopupSurface />}
        className={mergeClassName(menuStyles.content, className)}
        {...props}
      >
        {children}
      </BaseMenu.Popup>
    </BaseMenu.Positioner>
  </BaseMenu.Portal>
);

export const MenuItem = ({
  className,
  inset,
  variant = "default",
  ...props
}: BaseMenu.Item.Props & {
  inset?: boolean;
  variant?: "default" | "destructive";
}) => (
  <BaseMenu.Item
    data-inset={inset}
    data-variant={variant}
    className={mergeClassName(menuStyles.item, className)}
    {...props}
  />
);
export const MenuSeparator = ({
  className,
  ...props
}: BaseMenu.Separator.Props) => (
  <BaseMenu.Separator
    className={mergeClassName(menuStyles.separator, className)}
    {...props}
  />
);
export const MenuGroup = (props: BaseMenu.Group.Props) => (
  <BaseMenu.Group {...props} />
);
export const MenuGroupLabel = ({
  className,
  ...props
}: BaseMenu.GroupLabel.Props) => (
  <BaseMenu.GroupLabel
    className={mergeClassName(menuStyles.label, className)}
    {...props}
  />
);
export const Menu = BaseMenu;
