import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { cleanupOrphanedAssets } from "../../src/server/services/assets";
import {
  apiRequest,
  createPngFile,
  createTestApp,
  json,
  resetStorage,
  uploadFile,
} from "./fakes/app";
import { FakeGitHubClient } from "./fakes/github";

type Draft = {
  id: string;
  frontmatter: Record<string, unknown>;
};

const seedDraft = async (
  app: ReturnType<typeof createTestApp>,
): Promise<Draft> => {
  const created = await apiRequest(app, "POST", "/api/drafts", {
    body: { title: "Images", slug: "images" },
  });
  expect(created.status).toBe(201);
  const { draft } = await json<{ draft: Draft }>(created);
  return draft;
};

describe("asset API", () => {
  beforeEach(async () => {
    await resetStorage();
  });

  it("uploads, lists and deletes a private image", async () => {
    const app = createTestApp(new FakeGitHubClient());
    const draft = await seedDraft(app);

    const uploaded = await uploadFile(
      app,
      draft.id,
      createPngFile("photo.png"),
    );
    expect(uploaded.status).toBe(201);
    const { asset } = await json<{
      asset: {
        id: string;
        filename: string;
        contentType: string;
        objectKey: string;
      };
    }>(uploaded);
    expect(asset.filename).toBe("photo.png");
    expect(asset.contentType).toBe("image/png");
    expect(asset.objectKey).toMatch(/^drafts\//);

    const stored = await env.ASSETS.head(asset.objectKey);
    expect(stored).not.toBeNull();

    const listed = await apiRequest(
      app,
      "GET",
      `/api/drafts/${draft.id}/assets`,
    );
    const listBody = await json<{ assets: Array<{ id: string }> }>(listed);
    expect(listBody.assets.map((entry) => entry.id)).toEqual([asset.id]);

    const deleted = await apiRequest(
      app,
      "DELETE",
      `/api/drafts/${draft.id}/assets/${asset.id}`,
    );
    expect(deleted.status).toBe(204);
    expect(await env.ASSETS.head(asset.objectKey)).toBeNull();
  });

  it("rejects duplicate filenames and invalid images", async () => {
    const app = createTestApp(new FakeGitHubClient());
    const draft = await seedDraft(app);

    const first = await uploadFile(app, draft.id, createPngFile("same.png"));
    expect(first.status).toBe(201);

    const duplicate = await uploadFile(
      app,
      draft.id,
      createPngFile("same.png"),
    );
    expect(duplicate.status).toBe(409);

    const wrongSignature = await uploadFile(
      app,
      draft.id,
      new File(["not an image"], "bad.png", { type: "image/png" }),
    );
    expect(wrongSignature.status).toBe(400);

    const wrongContentType = await uploadFile(
      app,
      draft.id,
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "x.png", {
        type: "image/jpeg",
      }),
    );
    expect(wrongContentType.status).toBe(400);

    const unsupported = await uploadFile(
      app,
      draft.id,
      new File(["<svg></svg>"], "vector.svg", { type: "image/svg+xml" }),
    );
    expect(unsupported.status).toBe(400);
  });

  it("rejects images larger than the size limit", async () => {
    const app = createTestApp(new FakeGitHubClient());
    const draft = await seedDraft(app);

    const tooLarge = new File(
      [new Uint8Array(10 * 1024 * 1024 + 1)],
      "huge.png",
      { type: "image/png" },
    );
    const response = await uploadFile(app, draft.id, tooLarge);
    expect(response.status).toBe(413);
  });

  it("cleans up orphaned private objects but keeps referenced ones", async () => {
    const app = createTestApp(new FakeGitHubClient());
    const draft = await seedDraft(app);

    const uploaded = await uploadFile(app, draft.id, createPngFile("keep.png"));
    const { asset } = await json<{ asset: { objectKey: string } }>(uploaded);

    await env.ASSETS.put("drafts/orphaned/old.png", new Uint8Array([1, 2, 3]));

    const result = await cleanupOrphanedAssets({
      bucket: env.ASSETS,
      db: env.DB,
      minAgeMs: 0,
    });

    expect(result.scanned).toBeGreaterThanOrEqual(1);
    expect(result.deleted).toBeGreaterThanOrEqual(1);
    expect(await env.ASSETS.head("drafts/orphaned/old.png")).toBeNull();
    expect(await env.ASSETS.head(asset.objectKey)).not.toBeNull();
  });
});
