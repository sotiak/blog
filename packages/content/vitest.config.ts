import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@blog/content",
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
