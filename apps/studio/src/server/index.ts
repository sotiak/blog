import { createApp } from "./app";

/**
 * Studio Worker entrypoint.
 *
 * `cloudflare.config.ts` points at this module and declares the D1, R2 and
 * secret bindings plus the SPA static assets. The public Web site is a
 * separate Worker deployment.
 */
export default createApp();
