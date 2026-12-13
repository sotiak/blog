import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "blog",
    compatibilityDate: "2025-03-04",
    compatibilityFlags: ["nodejs_compat"],
    observability: {
      enabled: true,
      logs: {
        headSamplingRate: 1,
      },
      traces: {
        enabled: true,
        headSamplingRate: 0.01,
      },
    },
    domains: ["blog.736b.moe"],
    env: {
      FUNCTIONS_CORS_ORIGIN: bindings.text("https://blog.736b.moe"),
      BLOG_736B_MOE_UPVOTE_COUNTER: bindings.kv({
        id: "1839db5b272840018387728603b94304",
      }),
    },
  },
});
