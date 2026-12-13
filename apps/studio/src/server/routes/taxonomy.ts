import type { AppType } from "../app";
import { collectTaxonomy } from "../services/taxonomy";

/** Read-only taxonomy suggestion index for the editor. */
export const registerTaxonomyRoutes = (app: AppType) => {
  app.get("/api/taxonomy", async (context) => {
    const runtime = context.get("runtime");
    return context.json(await collectTaxonomy(runtime));
  });
};
