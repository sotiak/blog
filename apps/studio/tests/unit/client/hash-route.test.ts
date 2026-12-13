import { describe, expect, it } from "vitest";
import {
  parseStudioRoute,
  routeToHash,
} from "../../../src/client/navigation/use-hash-route";

describe("studio hash routing", () => {
  it("maps the empty hash and home hash to home", () => {
    expect(parseStudioRoute("")).toEqual({ name: "home" });
    expect(parseStudioRoute("#/")).toEqual({ name: "home" });
    expect(parseStudioRoute("#/unknown")).toEqual({ name: "home" });
  });

  it("parses editor hashes with encoded draft ids", () => {
    expect(parseStudioRoute("#/drafts/abc-123")).toEqual({
      name: "editor",
      draftId: "abc-123",
    });
    expect(parseStudioRoute("#/drafts/a%20b")).toEqual({
      name: "editor",
      draftId: "a b",
    });
  });

  it("ignores trailing segments after the draft id", () => {
    expect(parseStudioRoute("#/drafts/abc/extra")).toEqual({
      name: "editor",
      draftId: "abc",
    });
  });

  it("falls back to home for a malformed id", () => {
    expect(parseStudioRoute("#/drafts/%E0%A4%A")).toEqual({ name: "home" });
  });

  it("builds hashes for both routes", () => {
    expect(routeToHash({ name: "home" })).toBe("#/");
    expect(routeToHash({ name: "editor", draftId: "a b" })).toBe(
      "#/drafts/a%20b",
    );
  });
});
