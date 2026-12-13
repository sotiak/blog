import { isValidPostDirName } from "@blog/content/paths";
import { describe, expect, it } from "vitest";
import { isAllowedHost } from "../../../src/server/middleware/security";
import {
  buildStudioBranchName,
  isStudioBranchForDraft,
} from "../../../src/server/services/publication/branch";

const draftId = "11111111-1111-4111-8111-111111111111";
const publicationId = "22222222-2222-4222-8222-222222222222";

describe("isAllowedHost", () => {
  const production = {
    environment: "production" as const,
    allowedHosts: ["studio.736b.moe"],
  };

  it("accepts configured production hostnames", () => {
    expect(isAllowedHost("studio.736b.moe", production)).toBe(true);
    expect(isAllowedHost("STUDIO.736B.MOE:443", production)).toBe(true);
  });

  it("accepts this Worker's workers.dev Preview hostnames", () => {
    expect(
      isAllowedHost("abc123-blog-studio.example.workers.dev", production),
    ).toBe(true);
    expect(isAllowedHost("blog-studio.example.workers.dev", production)).toBe(
      true,
    );
  });

  it("rejects unknown hostnames and similar-looking names", () => {
    expect(isAllowedHost("evil.example", production)).toBe(false);
    expect(isAllowedHost("blog-studio.evil.example", production)).toBe(false);
    expect(isAllowedHost("other-worker.example.workers.dev", production)).toBe(
      false,
    );
  });

  it("accepts loopback hosts only in development", () => {
    expect(
      isAllowedHost("localhost:5173", {
        environment: "development",
        allowedHosts: [],
      }),
    ).toBe(true);
    expect(
      isAllowedHost("127.0.0.1:8787", {
        environment: "development",
        allowedHosts: [],
      }),
    ).toBe(true);
    expect(
      isAllowedHost("localhost:5173", {
        environment: "preview",
        allowedHosts: ["studio.736b.moe"],
      }),
    ).toBe(false);
  });
});

describe("Studio branch namespace", () => {
  it("builds studio/<draft-id>/<publication-id> names", () => {
    expect(buildStudioBranchName(draftId, publicationId)).toBe(
      `studio/${draftId}/${publicationId}`,
    );
  });

  it("accepts branches for the same draft only", () => {
    const branch = buildStudioBranchName(draftId, publicationId);
    expect(isStudioBranchForDraft(branch, draftId)).toBe(true);
    expect(
      isStudioBranchForDraft(branch, "33333333-3333-4333-8333-333333333333"),
    ).toBe(false);
    expect(isStudioBranchForDraft("master", draftId)).toBe(false);
    expect(isStudioBranchForDraft("feature/x", draftId)).toBe(false);
    expect(
      isStudioBranchForDraft(`studio/${draftId}/not-a-uuid`, draftId),
    ).toBe(false);
  });
});

describe("draft path guard alignment", () => {
  it("accepts legacy and date-prefixed post directories", () => {
    expect(isValidPostDirName("ctf4b2021")).toBe(true);
    expect(isValidPostDirName("20261211-hello-world")).toBe(true);
  });

  it("rejects traversal and template paths", () => {
    expect(isValidPostDirName("_template")).toBe(false);
    expect(isValidPostDirName("../escape")).toBe(false);
    expect(isValidPostDirName("a/b")).toBe(false);
  });
});
