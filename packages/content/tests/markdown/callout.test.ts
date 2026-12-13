import { describe, expect, it } from "vitest";
import {
  CALLOUT_TITLES,
  consumeCalloutMarker,
  formatCalloutMarker,
  getCalloutTitle,
  isCalloutType,
  parseCalloutMarker,
} from "../../src/markdown/callout";

describe("callout markers", () => {
  it("parses every supported type case-insensitively", () => {
    for (const type of Object.keys(CALLOUT_TITLES)) {
      const marker = parseCalloutMarker(`[!${type.toUpperCase()}]`);
      expect(marker?.type).toBe(type);
      expect(marker?.title).toBe(
        CALLOUT_TITLES[type as keyof typeof CALLOUT_TITLES],
      );
    }

    expect(parseCalloutMarker("[!note]")?.type).toBe("note");
    expect(parseCalloutMarker("[!Note]")?.type).toBe("note");
  });

  it("parses custom titles", () => {
    const marker = parseCalloutMarker("[!WARNING/Custom title]");
    expect(marker).toEqual({
      type: "warning",
      title: "Custom title",
      customTitle: "Custom title",
    });
  });

  it("trims custom titles and falls back when blank", () => {
    expect(parseCalloutMarker("[!NOTE/  Spaced  ]")?.title).toBe("Spaced");
    expect(getCalloutTitle("note", "   ")).toBe("Note");
    expect(getCalloutTitle("note")).toBe("Note");
  });

  it("ignores text that is not a marker", () => {
    expect(parseCalloutMarker("plain text")).toBeUndefined();
    expect(parseCalloutMarker("[!UNKNOWN]")).toBeUndefined();
    expect(parseCalloutMarker(" [!" + "NOTE]")).toBeUndefined();
    expect(parseCalloutMarker("[!NOTE")).toBeUndefined();
  });

  it("returns the remaining paragraph text", () => {
    expect(consumeCalloutMarker("[!TIP]Read this")).toEqual({
      marker: { type: "tip", title: "Tip" },
      rest: "Read this",
    });
    expect(consumeCalloutMarker("[!TIP]\n\nRead this")?.rest).toBe("Read this");
    expect(consumeCalloutMarker("[!TIP]")).toEqual({
      marker: { type: "tip", title: "Tip" },
      rest: "",
    });
    expect(consumeCalloutMarker("Text before [!TIP]")).toBeUndefined();
  });

  it("formats markers for serialization", () => {
    expect(formatCalloutMarker("note")).toBe("[!NOTE]");
    expect(formatCalloutMarker("warning", "Custom")).toBe("[!WARNING/Custom]");
    expect(formatCalloutMarker("tip", "  ")).toBe("[!TIP]");
  });

  it("narrows callout types", () => {
    expect(isCalloutType("note")).toBe(true);
    expect(isCalloutType("NOTE")).toBe(false);
    expect(isCalloutType("danger")).toBe(false);
  });
});
