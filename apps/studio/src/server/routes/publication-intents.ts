import {
  confirmIntentRequestSchema,
  createIntentRequestSchema,
} from "../../shared/contracts";
import type { AppType } from "../app";
import { notFound } from "../lib/errors";
import { getPublicationByIntent } from "../repositories/publications";
import { requireGitHubWrites, requirePublicationContext } from "../runtime";
import {
  confirmPublicationIntent,
  createPublicationIntent,
} from "../services/publication/intents";
import { jsonBody } from "./validation";

/**
 * Publication intent routes (spec §13.2).
 *
 * Creating an intent performs read-only GitHub reads and writes no content to
 * GitHub. Confirming is the only entry point that starts GitHub writes.
 */
export const registerPublicationIntentRoutes = (app: AppType) => {
  app.post(
    "/api/publication-intents",
    jsonBody(createIntentRequestSchema),
    async (context) => {
      const runtime = context.get("runtime");
      requireGitHubWrites(runtime);
      const actor = context.get("actor");
      const publicationContext = await requirePublicationContext(runtime);
      const response = await createPublicationIntent(
        publicationContext,
        actor.id,
        context.req.valid("json"),
      );

      return context.json(response, 201);
    },
  );

  app.post(
    "/api/publication-intents/:intentId/confirm",
    jsonBody(confirmIntentRequestSchema),
    async (context) => {
      const runtime = context.get("runtime");
      requireGitHubWrites(runtime);
      const actor = context.get("actor");
      const publicationContext = await requirePublicationContext(runtime);
      const result = await confirmPublicationIntent(
        publicationContext,
        actor.id,
        context.req.param("intentId"),
        context.req.valid("json"),
      );

      return context.json(result);
    },
  );

  app.get("/api/publication-intents/:intentId", async (context) => {
    const runtime = context.get("runtime");
    const intentId = context.req.param("intentId");
    const row = await runtime.db
      .prepare("SELECT * FROM publication_intents WHERE id = ?1")
      .bind(intentId)
      .first<{
        id: string;
        draft_id: string;
        draft_revision: number;
        actor_id: string;
        action: string;
        snapshot_key: string;
        snapshot_hash: string;
        target_branch: string;
        expected_head_sha: string | null;
        expires_at: string;
        confirmed_at: string | null;
        consumed_at: string | null;
        created_at: string;
      }>();

    if (!row) {
      throw notFound("Publication intent not found.");
    }

    return context.json({
      intent: {
        id: row.id,
        draftId: row.draft_id,
        draftRevision: row.draft_revision,
        actorId: row.actor_id,
        action: row.action,
        snapshotKey: row.snapshot_key,
        snapshotHash: row.snapshot_hash,
        targetBranch: row.target_branch,
        expectedHeadSha: row.expected_head_sha,
        expiresAt: row.expires_at,
        confirmedAt: row.confirmed_at,
        consumedAt: row.consumed_at,
        createdAt: row.created_at,
      },
      publication: await getPublicationByIntent(runtime.db, intentId),
    });
  });
};
