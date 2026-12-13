/**
 * Structured logging helper.
 *
 * Only identifiers and error codes are logged. Draft bodies, frontmatter,
 * tokens and private keys must never reach the log stream (spec §17).
 */

export type LogFields = {
  requestId?: string;
  actorId?: string;
  draftId?: string;
  publicationId?: string;
  intentId?: string;
  action?: string;
  route?: string;
  method?: string;
  path?: string;
  status?: number;
  code?: string;
  error?: string;
};

const write = (
  level: "info" | "warn" | "error",
  message: string,
  fields: LogFields = {},
): void => {
  const entry = {
    level,
    message,
    time: new Date().toISOString(),
    ...fields,
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
};

export const log = {
  info: (message: string, fields?: LogFields) => write("info", message, fields),
  warn: (message: string, fields?: LogFields) => write("warn", message, fields),
  error: (message: string, fields?: LogFields) =>
    write("error", message, fields),
};
