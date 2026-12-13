import { Menu as BaseMenu } from "@base-ui/react/menu";

import { mergeClassName } from "../../../lib/class-names";

import menuStyles from "./menu.module.css";
import { PopupSurface } from "./popup-surface";

function DropdownMenu({ ...props }: BaseMenu.Root.Props) {
  return <BaseMenu.Root data-slot="dropdown-menu" {...props} />;
}

function DropdownMenuTrigger({ ...props }: BaseMenu.Trigger.Props) {
  return <BaseMenu.Trigger data-slot="dropdown-menu-trigger" {...props} />;
}

function DropdownMenuContent({
  align = "start",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 4,
  className,
  ...props
}: BaseMenu.Popup.Props &
  Pick<
    BaseMenu.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset"
  >) {
  return (
    <BaseMenu.Portal>
      <BaseMenu.Positioner
        className={menuStyles.positioner}
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
      >
        <BaseMenu.Popup
          data-slot="dropdown-menu-content"
          data-menu="dropdown"
          render={<PopupSurface />}
          className={mergeClassName(menuStyles.content, className)}
          {...props}
        />
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

function DropdownMenuItem({
  className,
  inset,
  variant = "default",
  ...props
}: BaseMenu.Item.Props & {
  inset?: boolean;
  variant?: "default" | "destructive";
}) {
  return (
    <BaseMenu.Item
      data-slot="dropdown-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={mergeClassName(menuStyles.item, className)}
      {...props}
    />
  );
}

export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
};

export const DropdownMenuRadioGroup = BaseMenu.RadioGroup;
export const DropdownMenuRadioItem = ({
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
export const DropdownMenuSeparator = ({
  className,
  ...props
}: BaseMenu.Separator.Props) => (
  <BaseMenu.Separator
    className={mergeClassName(menuStyles.separator, className)}
    {...props}
  />
);
export const DropdownMenuGroupLabel = ({
  className,
  ...props
}: BaseMenu.GroupLabel.Props) => (
  <BaseMenu.GroupLabel
    className={mergeClassName(menuStyles.label, className)}
    {...props}
  />
);
