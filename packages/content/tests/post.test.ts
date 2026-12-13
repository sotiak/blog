import { describe, expect, it } from "vitest";
import { parsePostSource } from "../src/frontmatter";
import { createPost, generatePostId, renderPostTemplate } from "../src/post";

describe("new post creation", () => {
  it("creates a draft with deterministic values", () => {
    const result = createPost({
      title: "Hello World",
      slug: "hello-world",
      date: new Date("2026-12-11T00:00:00Z"),
      id: "fixed-id",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.dirName).toBe("20261211-hello-world");
    expect(result.value.frontmatter).toEqual({
      title: "Hello World",
      description: "",
      created: "2026-12-11T00:00:00.000Z",
      draft: true,
      id: "fixed-id",
      categories: ["tech"],
      tags: [],
    });

    const parsed = parsePostSource(result.value.markdown);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.frontmatter.title).toBe("Hello World");
    expect(parsed.value.frontmatter.draft).toBe(true);
  });

  it("accepts explicit metadata", () => {
    const result = createPost({
      title: "Custom",
      slug: "custom",
      date: new Date("2026-01-02T03:04:05Z"),
      id: "id",
      description: "Description",
      draft: false,
      categories: ["scrap-notes"],
      tags: ["random"],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.frontmatter).toMatchObject({
      description: "Description",
      draft: false,
      categories: ["scrap-notes"],
      tags: ["random"],
    });
  });

  it("rejects invalid input", () => {
    expect(createPost({ title: "  ", slug: "hello" }).ok).toBe(false);
    expect(createPost({ title: "Hello", slug: "Not A Slug" }).ok).toBe(false);
  });

  it("generates UUID v4 identifiers", () => {
    expect(generatePostId()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it("renders the checked-in template tokens", () => {
    const template = `---
title: __TITLE__
created: __DATE__
draft: true
description: ""
id: __ID__
categories: [scrap-notes]
tags: []
---
`;

    const rendered = renderPostTemplate(template, {
      title: "Example",
      created: "2026-12-11T00:00:00.000Z",
      id: "id",
    });

    expect(rendered).toContain("title: Example");
    expect(rendered).toContain("created: 2026-12-11T00:00:00.000Z");
    expect(rendered).toContain("id: id");
    expect(rendered).not.toContain("__");
  });
});
