import type { SerializedFrontmatter } from "../../../shared/contracts";
import type { MarkdownSafety } from "../../editor/markdown-guard";
import {
  contentFromLocalDraft,
  draftContentsEqual,
  type DraftContent,
  type LocalDraft,
} from "../../storage/draft-model";

/**
 * Pure editor session state.
 *
 * The session separates three contents:
 * - `original`: the body loaded when the draft was opened (never rewritten on
 *   load, spec §6.4),
 * - `content`: the current editing buffer,
 * - `lastSaved`: the content last written to IndexedDB.
 *
 * Autosave only runs when `getPendingAutosave` returns a value, which makes the
 * "loading a draft never writes" invariant explicit and testable.
 */

export type EditorMode = "rich" | "source";

export type DraftSession = {
  draftId: string;
  mode: EditorMode;
  /** True when rich mode must not be entered for this draft. */
  richBlocked: boolean;
  safety: MarkdownSafety;
  original: DraftContent;
  content: DraftContent;
  lastSaved: DraftContent;
  editCount: number;
};

export type DraftSessionAction =
  | { type: "edit-markdown"; markdown: string }
  | { type: "edit-frontmatter"; frontmatter: SerializedFrontmatter }
  | { type: "mark-saved"; content: DraftContent }
  | { type: "switch-mode"; mode: EditorMode; safety?: MarkdownSafety }
  | { type: "force-source"; safety: MarkdownSafety }
  | { type: "reload"; content: DraftContent; safety: MarkdownSafety };

/** Creates the session for a freshly loaded draft. Performs no I/O. */
export const createDraftSession = (input: {
  draftId: string;
  content: DraftContent;
  safety: MarkdownSafety;
}): DraftSession => ({
  draftId: input.draftId,
  mode: input.safety.canUseRichEditor ? "rich" : "source",
  richBlocked: !input.safety.canUseRichEditor,
  safety: input.safety,
  original: input.content,
  content: input.content,
  lastSaved: input.content,
  editCount: 0,
});

/** Creates a session from a local record. Performs no I/O. */
export const createSessionFromRecord = (
  record: LocalDraft,
  safety: MarkdownSafety,
): DraftSession =>
  createDraftSession({
    draftId: record.id,
    content: contentFromLocalDraft(record),
    safety,
  });

const applyContent = (
  session: DraftSession,
  content: DraftContent,
): DraftSession => {
  if (draftContentsEqual(session.content, content)) {
    return session;
  }

  return {
    ...session,
    content,
    editCount: session.editCount + 1,
  };
};

/** Reduces a session action. */
export const reduceDraftSession = (
  session: DraftSession,
  action: DraftSessionAction,
): DraftSession => {
  switch (action.type) {
    case "edit-markdown":
      return applyContent(session, {
        markdown: action.markdown,
        frontmatter: session.content.frontmatter,
      });

    case "edit-frontmatter":
      return applyContent(session, {
        markdown: session.content.markdown,
        frontmatter: action.frontmatter,
      });

    case "mark-saved":
      return {
        ...session,
        lastSaved: action.content,
      };

    case "switch-mode": {
      if (action.mode === "source") {
        return { ...session, mode: "source" };
      }

      const safety = action.safety ?? session.safety;
      if (!safety.canUseRichEditor) {
        return {
          ...session,
          mode: "source",
          richBlocked: true,
          safety,
        };
      }

      return { ...session, mode: "rich", richBlocked: false, safety };
    }

    case "force-source":
      return {
        ...session,
        mode: "source",
        richBlocked: true,
        safety: action.safety,
      };

    case "reload":
      return {
        ...createDraftSession({
          draftId: session.draftId,
          content: action.content,
          safety: action.safety,
        }),
      };

    default:
      return session;
  }
};

/** Content that the autosave timer must persist, or `null` when clean. */
export const getPendingAutosave = (
  session: DraftSession,
): DraftContent | null =>
  draftContentsEqual(session.content, session.lastSaved)
    ? null
    : session.content;

/** True when the loaded body was edited in this session. */
export const hasEdits = (session: DraftSession): boolean =>
  !draftContentsEqual(session.content, session.original);
