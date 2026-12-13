import { describe, expect, it } from "vitest";
import {
  buildPostSource,
  parseFrontmatter,
  parseFrontmatterJson,
  parsePostSource,
  serializeFrontmatter,
  serializeFrontmatterJson,
  splitPostSource,
  toSerializedFrontmatter,
  validateFrontmatter,
} from "../src/frontmatter";

const source = `---
title: Example
description: ""
created: 2026-12-11T00:00:00Z
draft: false
id: 01J8RCDZ00264V21QGG4B6AYFB
categories: [scrap-notes]
tags:
  - random
---
Body text.
`;

describe("frontmatter", () => {
  it("splits frontmatter and keeps the body untouched", () => {
    const split = splitPostSource(source);
    expect(split?.body).toBe("Body text.\n");
    expect(split?.rawFrontmatter).toContain("title: Example");
  });

  it("returns undefined when the frontmatter block is missing", () => {
    expect(splitPostSource("# No frontmatter\n")).toBeUndefined();
    expect(splitPostSource("---\nnot closed\n")).toBeUndefined();
  });

  it("parses a complete post source", () => {
    const parsed = parsePostSource(source);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.value.body).toBe("Body text.\n");
    expect(parsed.value.frontmatter.title).toBe("Example");
    expect(parsed.value.frontmatter.created.toISOString()).toBe(
      "2026-12-11T00:00:00.000Z",
    );
    expect(parsed.value.frontmatter.categories).toEqual(["scrap-notes"]);
    expect(parsed.value.frontmatter.tags).toEqual(["random"]);
  });

  it("reports missing frontmatter as an error result", () => {
    const parsed = parsePostSource("just a body");
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error).toContain("Missing frontmatter");
  });

  it("reports invalid YAML without throwing", () => {
    const parsed = parseFrontmatter("title: [unclosed");
    expect(parsed.ok).toBe(false);
  });

  it("reports schema violations without throwing", () => {
    const parsed = parseFrontmatter("title: Example");
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error).toContain("Invalid frontmatter");
  });

  it("rejects non-mapping frontmatter", () => {
    const parsed = parseFrontmatter("- a\n- b");
    expect(parsed.ok).toBe(false);
  });

  it("validates unknown frontmatter input", () => {
    expect(
      validateFrontmatter({
        title: "Example",
        description: "",
        created: "2026-12-11T00:00:00Z",
        draft: true,
        id: "id",
        categories: ["tech"],
        tags: [],
      }).ok,
    ).toBe(true);
    expect(validateFrontmatter({ title: "Example" }).ok).toBe(false);
  });

  it("serializes frontmatter in a canonical key order", () => {
    const yaml = serializeFrontmatter({
      title: "Example",
      description: "Description",
      created: "2026-12-11T00:00:00.000Z",
      draft: false,
      id: "id",
      categories: ["tech"],
      tags: ["a"],
    });

    const keys = yaml
      .split("\n")
      .filter((line) => /^[a-z]+:/.test(line))
      .map((line) => line.slice(0, line.indexOf(":")));
    expect(keys).toEqual([
      "title",
      "description",
      "created",
      "draft",
      "id",
      "categories",
      "tags",
    ]);
  });

  it("round-trips frontmatter through YAML", () => {
    const parsed = parsePostSource(source);
    if (!parsed.ok) throw new Error(parsed.error);

    const rebuilt = buildPostSource({
      frontmatter: toSerializedFrontmatter(parsed.value.frontmatter),
      body: parsed.value.body,
    });
    const reparsed = parsePostSource(rebuilt);

    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    expect(reparsed.value.frontmatter).toEqual(parsed.value.frontmatter);
    expect(reparsed.value.body).toBe(parsed.value.body);
  });

  it("serializes and parses the D1 JSON representation", () => {
    const parsed = parsePostSource(source);
    if (!parsed.ok) throw new Error(parsed.error);

    const json = serializeFrontmatterJson(parsed.value.frontmatter);
    expect(JSON.parse(json).created).toBe("2026-12-11T00:00:00.000Z");

    const reparsed = parseFrontmatterJson(json);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    expect(reparsed.value).toEqual(parsed.value.frontmatter);
    expect(parseFrontmatterJson("not json").ok).toBe(false);
    expect(parseFrontmatterJson("[]").ok).toBe(false);
  });
});
