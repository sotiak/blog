import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { hashSnapshotPayload, sha256Hex } from "../../src/server/lib/hash";
import {
  loadSnapshot,
  loadSnapshotFiles,
  writeSnapshot,
} from "../../src/server/services/publication/snapshots";

const indexBytes = new TextEncoder().encode("---\ntitle: Test\n---\nBody\n");

describe("publication snapshots", () => {
  it("writes an immutable snapshot and verifies its hash", async () => {
    const { snapshotKey, snapshotHash, payload } = await writeSnapshot({
      bucket: env.ASSETS,
      intentId: "intent-1",
      draftId: "draft-1",
      draftRevision: 3,
      action: "commit",
      files: [
        {
          path: "content/posts/20260101-test/index.md",
          bytes: indexBytes,
          contentType: "text/markdown",
        },
      ],
      now: "2026-12-11T00:00:00.000Z",
    });

    expect(snapshotKey).toBe("publication-snapshots/intent-1/snapshot.json");
    expect(snapshotHash).toBe(await hashSnapshotPayload(payload));

    const loaded = await loadSnapshot({
      bucket: env.ASSETS,
      snapshotKey,
      expectedHash: snapshotHash,
    });
    expect(loaded.files).toHaveLength(1);

    const files = await loadSnapshotFiles({
      bucket: env.ASSETS,
      payload: loaded,
    });
    expect(files[0]?.path).toBe("content/posts/20260101-test/index.md");
    expect(await sha256Hex(files[0]?.bytes ?? new Uint8Array())).toBe(
      loaded.files[0]?.sha256,
    );
  });

  it("rejects disallowed repository paths before writing anything", async () => {
    await expect(
      writeSnapshot({
        bucket: env.ASSETS,
        intentId: "intent-2",
        draftId: "draft-1",
        draftRevision: 1,
        action: "commit",
        files: [
          {
            path: "apps/web/package.json",
            bytes: new TextEncoder().encode("{}"),
          },
        ],
        now: "2026-12-11T00:00:00.000Z",
      }),
    ).rejects.toThrow("Disallowed publication path");

    expect(
      await env.ASSETS.head("publication-snapshots/intent-2/snapshot.json"),
    ).toBeNull();
  });

  it("detects a tampered snapshot manifest", async () => {
    const { snapshotKey, snapshotHash } = await writeSnapshot({
      bucket: env.ASSETS,
      intentId: "intent-3",
      draftId: "draft-1",
      draftRevision: 1,
      action: "commit",
      files: [
        { path: "content/posts/20260101-test/index.md", bytes: indexBytes },
      ],
      now: "2026-12-11T00:00:00.000Z",
    });

    const original = await env.ASSETS.get(snapshotKey);
    if (!original) throw new Error("Snapshot was not written.");
    const parsed = JSON.parse(await original.text()) as Record<string, unknown>;
    parsed["draftRevision"] = 999;
    await env.ASSETS.put(snapshotKey, JSON.stringify(parsed));

    await expect(
      loadSnapshot({
        bucket: env.ASSETS,
        snapshotKey,
        expectedHash: snapshotHash,
      }),
    ).rejects.toThrow("integrity check failed");
  });

  it("detects tampered snapshot files", async () => {
    const { payload } = await writeSnapshot({
      bucket: env.ASSETS,
      intentId: "intent-4",
      draftId: "draft-1",
      draftRevision: 1,
      action: "commit",
      files: [
        { path: "content/posts/20260101-test/index.md", bytes: indexBytes },
      ],
      now: "2026-12-11T00:00:00.000Z",
    });

    await env.ASSETS.put(
      payload.files[0]?.objectKey ?? "",
      new Uint8Array([1]),
    );

    await expect(
      loadSnapshotFiles({ bucket: env.ASSETS, payload }),
    ).rejects.toThrow("snapshot file");
  });
});
