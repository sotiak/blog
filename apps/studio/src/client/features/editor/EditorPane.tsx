import { Alert } from "../../components/ui";
import { describeMarkdownSafety } from "../../editor/markdown-guard";
import { RichEditor, type ImageUploadOutcome } from "../../editor/RichEditor";
import { SourceEditor } from "../../editor/SourceEditor";
import type { DraftSession } from "./draft-session";

/**
 * Editing surface: rich mode, with Markdown source mode as the guard fallback.
 *
 * No permanent toolbar: inline formatting appears in the selection bubble and
 * block insertions live in the editor's right-click menu. Mode/safety data
 * attributes on the wrapper are used by tests.
 */
export type EditorPaneProps = {
  session: DraftSession;
  imageUrls: ReadonlyMap<string, string>;
  onMarkdownChange: (markdown: string) => void;
  onUploadImage: (file: File) => Promise<ImageUploadOutcome>;
  onUploadError: (message: string) => void;
};

export const EditorPane = ({
  session,
  imageUrls,
  onMarkdownChange,
  onUploadImage,
  onUploadError,
}: EditorPaneProps) => {
  const warnings = describeMarkdownSafety(session.safety);
  const richAvailable = session.safety.canUseRichEditor;

  return (
    <div
      className="flex flex-col"
      data-editor-mode={session.mode}
      data-safety={richAvailable ? "ok" : "blocked"}
    >
      {session.mode === "source" && warnings.length > 0 ? (
        <Alert status="warning" className="mb-4 text-sm" role="alert">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>リッチテキスト編集は無効です</Alert.Title>
            <Alert.Description>
              <ul className="list-disc pl-4">
                {warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}

      {session.mode === "rich" ? (
        <RichEditor
          key={`rich-${session.draftId}`}
          initialMarkdown={session.content.markdown}
          imageUrls={imageUrls}
          onMarkdownChange={onMarkdownChange}
          onRequestImageUpload={onUploadImage}
          onUploadError={onUploadError}
        />
      ) : (
        <SourceEditor
          value={session.content.markdown}
          onChange={onMarkdownChange}
        />
      )}
    </div>
  );
};
