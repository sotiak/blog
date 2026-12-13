import { SlidersHorizontal } from "lucide-react";
import { Tooltip } from "./ui";
import { Button } from "./ui/button";

/**
 * Floating entry point for properties, metadata and publishing.
 *
 * Visible only in the editor view (not on the home screen). The button has a
 * 48px hit area and its tooltip names the target dialog.
 */
export type PropertiesFabProps = {
  onClick: () => void;
};

export const PropertiesFab = ({ onClick }: PropertiesFabProps) => (
  <Tooltip delay={300}>
    <Button
      size="icon"
      variant="default"
      aria-label="プロパティ"
      onClick={onClick}
      className="shadow-overlay fixed right-5 bottom-5 z-30 size-12 min-h-12 min-w-12 rounded-full"
    >
      <SlidersHorizontal className="size-5" />
    </Button>
    <Tooltip.Content side="left">プロパティ / メタデータと公開</Tooltip.Content>
  </Tooltip>
);
