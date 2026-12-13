/** Joins truthy class names. */
export const cx = (
  ...classes: Array<string | false | null | undefined>
): string => classes.filter(Boolean).join(" ");

/** Merges an optional extra class name after the component's own classes. */
export const mergeClassName = (base: string, extra?: unknown): string =>
  cx(base, typeof extra === "string" ? extra : undefined);
