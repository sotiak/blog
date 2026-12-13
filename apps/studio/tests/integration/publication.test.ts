import { beforeEach, describe, expect, it } from "vitest";
import type {
  ConfirmIntentRequest,
  IntentResponse,
  PublicationStatusResponse,
} from "../../src/shared/contracts";
import { apiRequest, createTestApp, json, resetStorage } from "./fakes/app";
import { FakeGitHubClient } from "./fakes/github";

type DraftResponse = {
  draft: {
    id: string;
    slug: string;
    revision: number;
    frontmatter: Record<string, unknown>;
  };
};

const seedDraft = async (
  app: ReturnType<typeof createTestApp>,
  markdown = "# Hello\n\n本文です。\n",
): Promise<DraftResponse["draft"]> => {
  const created = await apiRequest(app, "POST", "/api/drafts", {
    body: {
      title: "Hello World",
      slug: "hello-world",
      categories: ["tech"],
    },
  });
  expect(created.status).toBe(201);
  const { draft } = await json<DraftResponse>(created);

  const updated = await apiRequest(app, "PUT", `/api/drafts/${draft.id}`, {
    body: {
      expectedRevision: 0,
      markdown,
      frontmatter: { ...draft.frontmatter, draft: false },
    },
  });
  expect(updated.status).toBe(200);
  return (await json<DraftResponse>(updated)).draft;
};

const createIntent = async (
  app: ReturnType<typeof createTestApp>,
  draftId: string,
  action: "commit" | "create_pr" | "update_pr" | "publish",
): Promise<IntentResponse> => {
  const response = await apiRequest(app, "POST", "/api/publication-intents", {
    body: { draftId, action },
  });
  expect(response.status).toBe(201);
  return json<IntentResponse>(response);
};

const confirm = async (
  app: ReturnType<typeof createTestApp>,
  intent: IntentResponse["intent"],
): Promise<{ status: number; body: unknown }> => {
  const body: ConfirmIntentRequest = {
    snapshotHash: intent.snapshotHash,
    targetBranch: intent.targetBranch,
    expectedHeadSha: intent.expectedHeadSha,
  };
  const response = await apiRequest(
    app,
    "POST",
    `/api/publication-intents/${intent.id}/confirm`,
    { body },
  );
  return { status: response.status, body: await response.json() };
};

const getStatus = async (
  app: ReturnType<typeof createTestApp>,
  publicationId: string,
): Promise<PublicationStatusResponse> => {
  const response = await apiRequest(
    app,
    "GET",
    `/api/publications/${publicationId}`,
  );
  expect(response.status).toBe(200);
  return json<PublicationStatusResponse>(response);
};

describe("publication flow", () => {
  beforeEach(async () => {
    await resetStorage();
  });

  it("runs commit -> draft PR -> preview -> publish -> merge -> deploy", async () => {
    const fake = new FakeGitHubClient();
    const app = createTestApp(fake);
    const draft = await seedDraft(app);

    // --- Commit intent (read-only until confirm) ---
    const commitIntent = await createIntent(app, draft.id, "commit");
    expect(fake.mutations).toEqual([]);
    expect(commitIntent.preview.requiresCommit).toBe(true);
    expect(commitIntent.preview.requiresPr).toBe(false);
    expect(commitIntent.preview.enablesAutoMerge).toBe(false);
    expect(commitIntent.preview.visibility).toBe("public");
    expect(commitIntent.preview.targetBranch).toMatch(
      /^studio\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/,
    );

    const commitConfirm = await confirm(app, commitIntent.intent);
    expect(commitConfirm.status).toBe(200);
    const committed = (
      commitConfirm.body as {
        publication: PublicationStatusResponse["publication"];
      }
    ).publication;
    expect(committed.status).toBe("committed");
    expect(committed.commitSha).toBeTruthy();
    expect(fake.mutations).toEqual([
      `commit:${commitIntent.intent.targetBranch}`,
    ]);

    const publishedFile = await fake.getFileText(
      commitIntent.preview.files.find((file) => file.path.endsWith("/index.md"))
        ?.path ?? "",
      commitIntent.intent.targetBranch,
    );
    expect(publishedFile).toContain("title: Hello World");
    expect(publishedFile).toContain("本文です。");

    // Idempotent resend of the same confirmation returns the same record.
    const retryConfirm = await confirm(app, commitIntent.intent);
    expect(retryConfirm.status).toBe(200);
    expect(
      (retryConfirm.body as { publication: { id: string } }).publication.id,
    ).toBe(committed.id);
    expect(fake.mutations).toHaveLength(1);

    // Commit-only must never create a pull request.
    expect(fake.mutations.some((call) => call === "create_pr")).toBe(false);

    // --- Draft PR ---
    const prIntent = await createIntent(app, draft.id, "create_pr");
    expect(prIntent.preview.requiresCommit).toBe(false);
    expect(prIntent.preview.requiresPr).toBe(true);

    const prConfirm = await confirm(app, prIntent.intent);
    const prPublication = (
      prConfirm.body as {
        publication: PublicationStatusResponse["publication"];
      }
    ).publication;
    expect(prPublication.status).toBe("draft_pr");
    expect(prPublication.prNumber).not.toBeNull();
    expect(fake.getAutoMerge(prPublication.prNumber ?? 0)).toBe(false);

    const pr = fake.getPullRequestRecord(prPublication.prNumber ?? 0);
    expect(pr?.isDraft).toBe(true);
    expect(fake.mutations).toContain("create_pr");

    // --- Preview ---
    fake.setCheckRuns(prPublication.commitSha ?? "", [
      {
        name: "Workers Builds: blog-studio",
        status: "completed",
        conclusion: "success",
        detailsUrl: "https://preview-blog-studio.example.workers.dev",
        externalId: null,
        appSlug: "cloudflare-workers",
      },
    ]);
    const previewStatus = await getStatus(app, prPublication.id);
    expect(previewStatus.publication.status).toBe("preview_ready");
    expect(previewStatus.tracking.previewUrl).toBe(
      "https://preview-blog-studio.example.workers.dev",
    );

    // --- Publish ---
    const publishIntent = await createIntent(app, draft.id, "publish");
    expect(publishIntent.preview.enablesAutoMerge).toBe(true);
    const publishConfirm = await confirm(app, publishIntent.intent);
    const publishing = (
      publishConfirm.body as {
        publication: PublicationStatusResponse["publication"];
      }
    ).publication;
    expect(publishing.status).toBe("pending_checks");
    expect(fake.getAutoMerge(publishing.prNumber ?? 0)).toBe(true);
    expect(fake.mutations).toContain("mark_ready");
    expect(fake.mutations).toContain("enable_auto_merge");

    // Checks pass -> pending merge.
    fake.setCheckRuns(publishing.commitSha ?? "", [
      {
        name: "CI",
        status: "completed",
        conclusion: "success",
        detailsUrl: null,
        externalId: null,
        appSlug: null,
      },
    ]);
    const pendingMerge = await getStatus(app, publishing.id);
    expect(pendingMerge.publication.status).toBe("pending_merge");

    // Merge + deployment succeed. The first refresh observes the merge; a
    // second refresh observes the deployment check on the merge commit.
    const mergeSha = fake.simulateMerge(publishing.prNumber ?? 0);
    fake.setCheckRuns(mergeSha, [
      {
        name: "Workers Builds: blog-studio",
        status: "completed",
        conclusion: "success",
        detailsUrl: null,
        externalId: "deployment-1",
        appSlug: "cloudflare-workers",
      },
    ]);

    await getStatus(app, publishing.id);
    const deployed = await getStatus(app, publishing.id);

    expect(deployed.publication.status).toBe("published");
    expect(deployed.tracking.deploymentStatus).toBe("success");
    expect(deployed.tracking.mergeCommitSha).toBe(mergeSha);
    expect(deployed.revisions.publishedRevision).toBe(draft.revision);
    expect(deployed.visibility).toBe("published");
    expect(deployed.tracking.commitUrl).toContain(publishing.commitSha ?? "");
    expect(deployed.tracking.prUrl).toContain(
      String(publishing.prNumber ?? ""),
    );
  });

  it("invalidates approval when the head SHA changes", async () => {
    const fake = new FakeGitHubClient();
    const app = createTestApp(fake);
    const draft = await seedDraft(app);

    const intent = await createIntent(app, draft.id, "commit");
    fake.advanceBaseBranch();

    const result = await confirm(app, intent.intent);
    expect(result.status).toBe(409);
    expect((result.body as { code: string }).code).toBe("intent_conflict");
    expect(fake.mutations).toEqual([]);
  });

  it("rejects confirmation when the draft changed after intent creation", async () => {
    const fake = new FakeGitHubClient();
    const app = createTestApp(fake);
    const draft = await seedDraft(app);

    const intent = await createIntent(app, draft.id, "commit");
    await apiRequest(app, "PUT", `/api/drafts/${draft.id}`, {
      body: { expectedRevision: draft.revision, markdown: "# Changed\n" },
    });

    const result = await confirm(app, intent.intent);
    expect(result.status).toBe(409);
    expect((result.body as { code: string }).code).toBe("intent_conflict");
    expect(fake.mutations).toEqual([]);
  });

  it("refuses to start processing when the snapshot was tampered with", async () => {
    const fake = new FakeGitHubClient();
    const app = createTestApp(fake);
    const draft = await seedDraft(app);

    const intent = await createIntent(app, draft.id, "commit");
    const { env } = await import("cloudflare:test");
    await env.ASSETS.put(
      intent.intent.snapshotKey,
      JSON.stringify({ hacked: true }),
    );

    const result = await confirm(app, intent.intent);
    expect(result.status).toBe(500);
    expect(fake.mutations).toEqual([]);
  });

  it("allows cancelling a draft PR before merge without enabling auto-merge", async () => {
    const fake = new FakeGitHubClient();
    const app = createTestApp(fake);
    const draft = await seedDraft(app);

    const commitIntent = await createIntent(app, draft.id, "commit");
    await confirm(app, commitIntent.intent);

    const prIntent = await createIntent(app, draft.id, "create_pr");
    const confirmed = await confirm(app, prIntent.intent);
    const publication = (
      confirmed.body as {
        publication: PublicationStatusResponse["publication"];
      }
    ).publication;

    const cancelled = await apiRequest(
      app,
      "POST",
      `/api/publications/${publication.id}/cancel`,
    );
    expect(cancelled.status).toBe(200);
    const body = await json<{ publication: { status: string } }>(cancelled);
    expect(body.publication.status).toBe("cancelled");
  });

  it("retries a failed publication with the same approved snapshot", async () => {
    const fake = new FakeGitHubClient();
    const app = createTestApp(fake);
    const draft = await seedDraft(app);

    const intent = await createIntent(app, draft.id, "commit");
    const { GitHubError } =
      await import("../../src/server/services/github/types");
    fake.failWritesWith(new GitHubError("temporary GitHub outage"));

    const failed = await confirm(app, intent.intent);
    const failedPublication = (
      failed.body as { publication: PublicationStatusResponse["publication"] }
    ).publication;
    expect(failedPublication.status).toBe("failed");
    expect(failedPublication.errorCode).toBe("github_error");

    fake.failWritesWith(null);
    const retried = await apiRequest(
      app,
      "POST",
      `/api/publications/${failedPublication.id}/retry`,
    );
    expect(retried.status).toBe(200);
    const retriedBody = await json<{
      publication: PublicationStatusResponse["publication"];
    }>(retried);
    expect(retriedBody.publication.status).toBe("committed");
    expect(retriedBody.publication.snapshotHash).toBe(
      intent.intent.snapshotHash,
    );
  });

  it("never writes to GitHub while creating an intent or listing posts", async () => {
    const fake = new FakeGitHubClient();
    const app = createTestApp(fake);
    const draft = await seedDraft(app);

    await createIntent(app, draft.id, "commit");
    await apiRequest(app, "GET", "/api/posts");

    expect(fake.mutations).toEqual([]);
  });
});
