import type { AppType } from "../app";
import { requireGitHubWrites, requirePublicationContext } from "../runtime";
import {
  cancelPublication,
  getPublicationStatus,
  listPublications,
  retryPublication,
} from "../services/publication/status";

/** Publication observation and recovery routes (spec §13.2). */
export const registerPublicationRoutes = (app: AppType) => {
  app.get("/api/publications/:publicationId", async (context) => {
    const runtime = context.get("runtime");
    const publicationContext = await requirePublicationContext(runtime);
    const status = await getPublicationStatus(
      publicationContext,
      context.req.param("publicationId"),
    );

    return context.json(status);
  });

  app.post("/api/publications/:publicationId/retry", async (context) => {
    const runtime = context.get("runtime");
    requireGitHubWrites(runtime);
    const publicationContext = await requirePublicationContext(runtime);
    const publication = await retryPublication(
      publicationContext,
      context.req.param("publicationId"),
    );

    return context.json({ publication });
  });

  app.post("/api/publications/:publicationId/cancel", async (context) => {
    const runtime = context.get("runtime");
    requireGitHubWrites(runtime);
    const publicationContext = await requirePublicationContext(runtime);
    const publication = await cancelPublication(
      publicationContext,
      context.req.param("publicationId"),
    );

    return context.json({ publication });
  });

  app.get("/api/drafts/:draftId/publications", async (context) => {
    const runtime = context.get("runtime");
    const publicationContext = await requirePublicationContext(runtime);
    const publications = await listPublications(
      publicationContext,
      context.req.param("draftId"),
    );

    return context.json({ publications });
  });
};
