import { beforeEach, describe, expect, it } from "vitest";
import { apiRequest, createTestApp, json, resetStorage } from "../testing/app";
import { FakeGitHubClient } from "../testing/github";

describe("draft API", () => {
  beforeEach(async () => {
    await resetStorage();
  });

  it("creates, lists, updates and deletes drafts", async () => {
    const app = createTestApp(new FakeGitHubClient());

    const created = await apiRequest(app, "POST", "/api/drafts", {
      body: { title: "Hello World", slug: "hello-world" },
    });
    expect(created.status).toBe(201);
    const createdBody = await json<{ draft: Record<string, unknown> }>(created);
    const draft = createdBody.draft as {
      id: string;
      slug: string;
      revision: number;
      frontmatter: Record<string, unknown>;
    };

    expect(draft.slug).toMatch(/^\d{8}-hello-world$/);
    expect(draft.revision).toBe(0);
    expect(draft.frontmatter["draft"]).toBe(true);

    const listed = await apiRequest(app, "GET", "/api/drafts");
    const listBody = await json<{ drafts: Array<{ id: string }> }>(listed);
    expect(listBody.drafts.map((entry) => entry.id)).toEqual([draft.id]);

    const updated = await apiRequest(app, "PUT", `/api/drafts/${draft.id}`, {
      body: {
        expectedRevision: 0,
        markdown: "Hello from Studio",
        frontmatter: { ...draft.frontmatter, draft: false },
      },
    });
    expect(updated.status).toBe(200);
    const updatedBody = await json<{
      draft: { revision: number; markdown: string };
    }>(updated);
    expect(updatedBody.draft.revision).toBe(1);
    expect(updatedBody.draft.markdown).toBe("Hello from Studio");

    const deleted = await apiRequest(app, "DELETE", `/api/drafts/${draft.id}`);
    expect(deleted.status).toBe(204);

    const missing = await apiRequest(app, "GET", `/api/drafts/${draft.id}`);
    expect(missing.status).toBe(404);
  });

  it("returns 409 with the server draft on a revision conflict", async () => {
    const app = createTestApp(new FakeGitHubClient());

    const created = await apiRequest(app, "POST", "/api/drafts", {
      body: { title: "Conflict", slug: "conflict" },
    });
    const { draft } = await json<{
      draft: { id: string; frontmatter: unknown };
    }>(created);

    const first = await apiRequest(app, "PUT", `/api/drafts/${draft.id}`, {
      body: { expectedRevision: 0, markdown: "one" },
    });
    expect(first.status).toBe(200);

    const stale = await apiRequest(app, "PUT", `/api/drafts/${draft.id}`, {
      body: { expectedRevision: 0, markdown: "two" },
    });
    expect(stale.status).toBe(409);
    const conflict = await json<{
      code: string;
      details: { serverDraft: { revision: number; markdown: string } };
    }>(stale);
    expect(conflict.code).toBe("revision_conflict");
    expect(conflict.details.serverDraft.revision).toBe(1);
    expect(conflict.details.serverDraft.markdown).toBe("one");
  });

  it("prevents changing the post ID through frontmatter updates", async () => {
    const app = createTestApp(new FakeGitHubClient());

    const created = await apiRequest(app, "POST", "/api/drafts", {
      body: { title: "Immutable", slug: "immutable" },
    });
    const { draft } = await json<{
      draft: { id: string; frontmatter: Record<string, unknown> };
    }>(created);

    const response = await apiRequest(app, "PUT", `/api/drafts/${draft.id}`, {
      body: {
        expectedRevision: 0,
        frontmatter: { ...draft.frontmatter, id: "different-id" },
      },
    });

    expect(response.status).toBe(400);
  });

  it("keeps the stored frontmatter JSON in sync after updates", async () => {
    const app = createTestApp(new FakeGitHubClient());

    const created = await apiRequest(app, "POST", "/api/drafts", {
      body: { title: "Meta", slug: "meta" },
    });
    const { draft } = await json<{
      draft: { id: string; frontmatter: Record<string, unknown> };
    }>(created);

    const frontmatter = {
      ...draft.frontmatter,
      title: "Updated title",
      description: "Updated description",
    };
    const response = await apiRequest(app, "PUT", `/api/drafts/${draft.id}`, {
      body: { expectedRevision: 0, frontmatter },
    });
    expect(response.status).toBe(200);

    const fetched = await apiRequest(app, "GET", `/api/drafts/${draft.id}`);
    const fetchedBody = await json<{
      draft: { frontmatter: Record<string, unknown> };
    }>(fetched);
    expect(fetchedBody.draft.frontmatter["title"]).toBe("Updated title");
    expect(fetchedBody.draft.frontmatter["description"]).toBe(
      "Updated description",
    );
  });

  it("does not write to GitHub for content API operations", async () => {
    const fake = new FakeGitHubClient();
    const app = createTestApp(fake);

    const created = await apiRequest(app, "POST", "/api/drafts", {
      body: { title: "No writes", slug: "no-writes" },
    });
    const { draft } = await json<{
      draft: { id: string; frontmatter: unknown };
    }>(created);

    await apiRequest(app, "PUT", `/api/drafts/${draft.id}`, {
      body: { expectedRevision: 0, markdown: "body" },
    });
    await apiRequest(app, "GET", "/api/drafts");
    await apiRequest(app, "GET", `/api/drafts/${draft.id}`);

    expect(fake.mutations).toEqual([]);
  });
});
