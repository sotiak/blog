/**
 * GFM-style callout (GitHub alert) syntax helpers.
 *
 * Callouts are authored as blockquotes whose first paragraph starts with a
 * marker such as `[!NOTE]` or `[!WARNING/Custom title]`. The syntax is kept
 * from the existing blog implementation so published posts render unchanged.
 */

/** Supported callout types, mirroring GitHub alerts. */
export const CALLOUT_TYPES = [
  "note",
  "tip",
  "important",
  "warning",
  "caution",
] as const;

/** A supported callout type. */
export type CalloutType = (typeof CALLOUT_TYPES)[number];

/** Default titles rendered when a callout has no custom title. */
export const CALLOUT_TITLES: Readonly<Record<CalloutType, string>> = {
  caution: "Caution",
  important: "Important",
  note: "Note",
  tip: "Tip",
  warning: "Warning",
};

/** Marker at the start of the first paragraph inside an alert blockquote. */
export const CALLOUT_MARKER_PATTERN =
  /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)(?:\/([^\]]+))?\]/i;

/** A parsed callout marker. */
export type CalloutMarker = {
  type: CalloutType;
  /** Resolved display title (custom title or the type default). */
  title: string;
  /** Custom title exactly as authored, when present. */
  customTitle?: string;
};

/** Returns whether a string is a supported callout type. */
export const isCalloutType = (value: string): value is CalloutType =>
  Object.hasOwn(CALLOUT_TITLES, value);

/** Resolves a callout display title. */
export const getCalloutTitle = (
  type: CalloutType,
  customTitle?: string,
): string => customTitle?.trim() || CALLOUT_TITLES[type];

/** Parses a callout marker from the beginning of a text node. */
export const parseCalloutMarker = (text: string): CalloutMarker | undefined => {
  const match = CALLOUT_MARKER_PATTERN.exec(text);
  const rawType = match?.[1]?.toLowerCase();
  if (!match || !rawType || !isCalloutType(rawType)) {
    return undefined;
  }

  return {
    type: rawType,
    title: getCalloutTitle(rawType, match[2]),
    ...(match[2] === undefined ? {} : { customTitle: match[2] }),
  };
};

/** Parses a callout marker and returns the remaining paragraph text. */
export const consumeCalloutMarker = (
  text: string,
): { marker: CalloutMarker; rest: string } | undefined => {
  const marker = parseCalloutMarker(text);
  if (!marker) {
    return undefined;
  }

  return {
    marker,
    rest: text.replace(CALLOUT_MARKER_PATTERN, "").replace(/^\n+/, ""),
  };
};

/** Formats a callout marker for serialization back to Markdown. */
export const formatCalloutMarker = (
  type: CalloutType,
  customTitle?: string,
): string => {
  const trimmedTitle = customTitle?.trim();
  return trimmedTitle
    ? `[!${type.toUpperCase()}/${trimmedTitle}]`
    : `[!${type.toUpperCase()}]`;
};
