import { createPost } from "@blog/content/post";
import {
  createDraftRequestSchema,
  updateDraftRequestSchema,
} from "../../shared/contracts";
import type { AppType } from "../app";
import {
  badRequest,
  conflict,
  notFound,
  revisionConflict,
} from "../lib/errors";
import { listAssets } from "../repositories/assets";
import {
  deleteDraft,
  getDraft,
  getDraftBySlug,
  insertDraft,
  listDrafts,
  updateDraftAtRevision,
} from "../repositories/drafts";
import { jsonBody } from "./validation";

/** Draft CRUD routes (spec §13.1). Content API never writes to GitHub. */
export const registerDraftRoutes = (app: AppType) => {
  app.get("/api/drafts", async (context) => {
    const runtime = context.get("runtime");
    const drafts = await listDrafts(runtime.db);
    return context.json({ drafts });
  });

  app.post(
    "/api/drafts",
    jsonBody(createDraftRequestSchema),
    async (context) => {
      const runtime = context.get("runtime");
      const input = context.req.valid("json");
      const now = runtime.now();
      const id = runtime.randomUUID();
      const created = createPost({
        title: input.title,
        slug: input.slug,
        date: now,
        id,
        description: input.description,
        categories: input.categories,
        tags: input.tags,
      });

      if (!created.ok) {
        throw badRequest(created.error);
      }

      const slug = created.value.dirName;
      const existing = await getDraftBySlug(runtime.db, slug);
      if (existing) {
        throw conflict("同じパスの下書きが既に存在します。");
      }

      const nowIso = now.toISOString();
      const draft = {
        id,
        slug,
        frontmatter: created.value.frontmatter,
        markdown: input.markdown,
        revision: 0,
        baseCommitSha: null,
        baseBlobSha: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await insertDraft(runtime.db, draft);
      return context.json({ draft }, 201);
    },
  );

  app.get("/api/drafts/:draftId", async (context) => {
    const runtime = context.get("runtime");
    const draft = await getDraft(runtime.db, context.req.param("draftId"));
    if (!draft) {
      throw notFound("Draft not found.");
    }

    return context.json({ draft });
  });

  app.put(
    "/api/drafts/:draftId",
    jsonBody(updateDraftRequestSchema),
    async (context) => {
      const runtime = context.get("runtime");
      const draftId = context.req.param("draftId");
      const input = context.req.valid("json");

      const current = await getDraft(runtime.db, draftId);
      if (!current) {
        throw notFound("Draft not found.");
      }

      if (
        input.frontmatter &&
        input.frontmatter.id !== current.frontmatter.id
      ) {
        throw badRequest("Post ID cannot be changed.");
      }

      const changed = await updateDraftAtRevision(runtime.db, {
        id: draftId,
        expectedRevision: input.expectedRevision,
        ...(input.markdown === undefined ? {} : { markdown: input.markdown }),
        ...(input.frontmatter === undefined
          ? {}
          : { frontmatter: input.frontmatter }),
        updatedAt: runtime.now().toISOString(),
      });

      if (changed === 0) {
        const serverDraft = await getDraft(runtime.db, draftId);
        if (!serverDraft) {
          throw notFound("Draft not found.");
        }

        throw revisionConflict({ serverDraft });
      }

      const draft = await getDraft(runtime.db, draftId);
      if (!draft) {
        throw notFound("Draft not found.");
      }

      return context.json({ draft });
    },
  );

  app.delete("/api/drafts/:draftId", async (context) => {
    const runtime = context.get("runtime");
    const draftId = context.req.param("draftId");
    const draft = await getDraft(runtime.db, draftId);
    if (!draft) {
      throw notFound("Draft not found.");
    }

    // Remove private R2 objects before the metadata rows disappear. Deleting
    // the draft cascades to the assets table.
    const assets = await listAssets(runtime.db, draftId);
    await Promise.all(
      assets.map((asset) =>
        runtime.bucket.delete(asset.objectKey).catch(() => undefined),
      ),
    );

    await deleteDraft(runtime.db, draftId);
    return context.body(null, 204);
  });
};
