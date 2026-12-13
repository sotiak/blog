/**
 * `@blog/content` — the shared content contract.
 *
 * Owns post schemas, frontmatter, taxonomy, path rules and Markdown handling
 * for both the Astro Web build and the Studio application. No module in this
 * package may import Astro, React, Cloudflare or Node.js APIs.
 */
export * from "./frontmatter";
export * from "./markdown/callout";
export { default as remarkCallout } from "./markdown/remark-callout";
export * from "./markdown/validate";
export * from "./paths";
export * from "./post";
export * from "./schema";
export * from "./taxonomy";
