import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";

import { cx } from "../../../lib/class-names";

import styles from "./popup-surface.module.css";

function PopupSurface({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cx(styles.surface, className),
      },
      props,
    ),
    render,
  });
}

export { PopupSurface };
