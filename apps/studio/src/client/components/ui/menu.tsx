import { ContextMenu as BaseContextMenu } from "@base-ui/react/context-menu";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { mergeClassName } from "../../../lib/class-names";
import menuStyles from "./menu.module.css";
import { PopupSurface } from "./popup-surface";

/**
 * One menu module for the studio.
 *
 * Base UI builds the dropdown and context menus from the same menu parts
 * (`ContextMenu.Item` is `Menu.Item`), so items, groups, separators and radio
 * items are wrapped once. Only the roots, triggers and popup positioning
 * differ, and those stay as thin adapters here.
 */

export type MenuItemProps = BaseMenu.Item.Props & {
  inset?: boolean;
  variant?: "default" | "destructive";
};

export const MenuItem = ({
  className,
  inset,
  variant = "default",
  ...props
}: MenuItemProps) => (
  <BaseMenu.Item
    data-inset={inset}
    data-variant={variant}
    className={mergeClassName(menuStyles.item, className)}
    {...props}
  />
);

export const MenuRadioGroup = BaseMenu.RadioGroup;

export const MenuRadioItem = ({
  className,
  inset,
  ...props
}: BaseMenu.RadioItem.Props & { inset?: boolean }) => (
  <BaseMenu.RadioItem
    data-inset={inset}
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

export const MenuGroup = BaseMenu.Group;

export const MenuGroupLabel = ({
  className,
  ...props
}: BaseMenu.GroupLabel.Props) => (
  <BaseMenu.GroupLabel
    className={mergeClassName(menuStyles.label, className)}
    {...props}
  />
);

/** Dropdown menu root and trigger. */
export const DropdownMenu = BaseMenu.Root;
export const DropdownMenuTrigger = BaseMenu.Trigger;

export type DropdownMenuContentProps = BaseMenu.Popup.Props &
  Pick<
    BaseMenu.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset"
  >;

/** Dropdown popup: anchored to its trigger, sized like the trigger. */
export const DropdownMenuContent = ({
  align = "start",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 4,
  className,
  ...props
}: DropdownMenuContentProps) => (
  <BaseMenu.Portal>
    <BaseMenu.Positioner
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      className={menuStyles.positioner}
    >
      <BaseMenu.Popup
        data-menu="dropdown"
        render={<PopupSurface />}
        className={mergeClassName(menuStyles.content, className)}
        {...props}
      />
    </BaseMenu.Positioner>
  </BaseMenu.Portal>
);

/** Context-menu root and trigger. */
export const ContextMenu = BaseContextMenu.Root;

export const ContextMenuTrigger = ({
  className,
  ...props
}: BaseContextMenu.Trigger.Props) => (
  <BaseContextMenu.Trigger
    className={mergeClassName(menuStyles.trigger, className)}
    {...props}
  />
);

export type ContextMenuContentProps = BaseContextMenu.Popup.Props &
  Pick<
    BaseContextMenu.Positioner.Props,
    "align" | "alignOffset" | "anchor" | "side" | "sideOffset"
  >;

/** Context popup: positioned against the pointer (or an explicit anchor). */
export const ContextMenuContent = ({
  anchor,
  align = "start",
  alignOffset = 4,
  side = "right",
  sideOffset = 0,
  className,
  ...props
}: ContextMenuContentProps) => (
  <BaseContextMenu.Portal>
    <BaseContextMenu.Positioner
      anchor={anchor}
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      className={menuStyles.positioner}
    >
      <BaseContextMenu.Popup
        data-menu="context"
        render={<PopupSurface />}
        className={mergeClassName(menuStyles.content, className)}
        {...props}
      />
    </BaseContextMenu.Positioner>
  </BaseContextMenu.Portal>
);
