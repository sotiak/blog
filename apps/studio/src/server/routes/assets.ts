import type { AppType } from "../app";
import { badRequest, notFound } from "../lib/errors";
import { listAssets } from "../repositories/assets";
import { getDraft } from "../repositories/drafts";
import { deleteDraftAsset, storeDraftAsset } from "../services/assets";

/** Draft asset routes (spec §10.4, §13.1). */
export const registerAssetRoutes = (app: AppType) => {
  app.get("/api/drafts/:draftId/assets", async (context) => {
    const runtime = context.get("runtime");
    const draftId = context.req.param("draftId");
    const draft = await getDraft(runtime.db, draftId);
    if (!draft) throw notFound("Draft not found.");

    const assets = await listAssets(runtime.db, draftId);
    return context.json({ assets });
  });

  app.post("/api/drafts/:draftId/assets", async (context) => {
    const runtime = context.get("runtime");
    const draftId = context.req.param("draftId");
    const draft = await getDraft(runtime.db, draftId);
    if (!draft) throw notFound("Draft not found.");

    let form: Record<string, unknown>;
    try {
      form = await context.req.parseBody();
    } catch {
      throw badRequest("Expected a multipart/form-data upload.");
    }

    const uploaded = form["file"];
    if (!(uploaded instanceof File)) {
      throw badRequest("The multipart field `file` must contain an image.");
    }

    const asset = await storeDraftAsset({
      bucket: runtime.bucket,
      db: runtime.db,
      draftId,
      assetId: runtime.randomUUID(),
      file: uploaded,
      now: runtime.now().toISOString(),
    });

    return context.json({ asset }, 201);
  });

  app.delete("/api/drafts/:draftId/assets/:assetId", async (context) => {
    const runtime = context.get("runtime");
    const draftId = context.req.param("draftId");
    const draft = await getDraft(runtime.db, draftId);
    if (!draft) throw notFound("Draft not found.");

    await deleteDraftAsset({
      bucket: runtime.bucket,
      db: runtime.db,
      draftId,
      assetId: context.req.param("assetId"),
    });

    return context.body(null, 204);
  });
};
