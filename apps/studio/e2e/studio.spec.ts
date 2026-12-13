import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

/**
 * Studio E2E tests.
 *
 * These run against `cf dev` with the development auth bypass enabled by
 * cloudflare.config.ts. The environment has no GitHub App credentials, which
 * is exactly what the "publication fails safely" tests rely on.
 */

const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:5173";
const editorHashPattern = /#\/drafts\/[^/]+$/;

type DraftSummary = {
  id: string;
  slug: string;
  revision: number;
  frontmatter: { title: string };
  latestPublication: unknown;
};

const api = async <T>(
  request: APIRequestContext,
  method: string,
  path: string,
  data?: unknown,
): Promise<T> => {
  const response = await request.fetch(`${baseURL}${path}`, {
    method,
    headers: {
      Origin: baseURL,
      ...(data === undefined ? {} : { "Content-Type": "application/json" }),
    },
    data,
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as T;
};

const resetServerState = async (request: APIRequestContext): Promise<void> => {
  const { drafts } = await api<{ drafts: DraftSummary[] }>(
    request,
    "GET",
    "/api/drafts",
  );

  for (const draft of drafts) {
    await request.delete(`${baseURL}/api/drafts/${draft.id}`, {
      headers: { Origin: baseURL },
    });
  }
};

const createDraft = async (
  page: Page,
  input: { title: string; slug: string },
): Promise<void> => {
  await page.getByRole("button", { name: "＋ 新規" }).click();
  await expect(page).toHaveURL(editorHashPattern);
  const title = page.locator("#draft-title");
  await expect(title).toBeVisible();
  await title.fill(input.title);
  await title.press("Enter");
  await expect(title).toHaveValue(input.title);
  const draftId = page.url().split("/").pop() ?? "";
  await expect
    .poll(
      async () => {
        const response = await page.request.get(
          `${baseURL}/api/drafts/${draftId}`,
        );
        const data = (await response.json()) as {
          draft: { frontmatter: { title: string } };
        };
        return data.draft.frontmatter.title;
      },
      { timeout: 8_000 },
    )
    .toBe(input.title);
};

const openSourceEditor = async (page: Page): Promise<void> => {
  const sourceToggle = page.getByRole("button", { name: "ソース" });
  await expect(sourceToggle).toBeVisible();
  await sourceToggle.click();
  await expect(page.locator("#studio-source-editor")).toBeVisible();
};

const findDraftId = async (
  request: APIRequestContext,
  title: string,
): Promise<string> => {
  const { drafts } = await api<{ drafts: DraftSummary[] }>(
    request,
    "GET",
    "/api/drafts",
  );
  const draft = drafts.find((entry) => entry.frontmatter.title === title);
  if (!draft) throw new Error(`Draft not found: ${title}`);
  return draft.id;
};

const waitForServerMarkdown = async (
  request: APIRequestContext,
  draftId: string,
  snippet: string,
): Promise<void> => {
  await expect
    .poll(
      async () => {
        const detail = await api<{ draft: { markdown: string } }>(
          request,
          "GET",
          `/api/drafts/${draftId}`,
        );
        return detail.draft.markdown;
      },
      { timeout: 20_000 },
    )
    .toContain(snippet);
};

const waitForSynced = async (page: Page): Promise<void> => {
  await expect
    .poll(async () => page.locator('[data-sync-status="synced"]').count(), {
      timeout: 15_000,
    })
    .toBeGreaterThan(0);
};

const openPropertiesPanel = async (page: Page) => {
  await page.getByRole("button", { name: "プロパティ" }).click();
  const dialog = page.getByRole("dialog", { name: "プロパティ" });
  await expect(dialog).toBeVisible();
  return dialog;
};

test.beforeEach(async ({ request, page }) => {
  await resetServerState(request);
  await page.goto("/");
  await expect(page.getByLabel("記事を検索")).toBeVisible();
});

test("loads the home screen with an empty draft list", async ({ page }) => {
  await expect(page.getByLabel("記事を検索")).toBeVisible();
  await expect(
    page.getByText("記事がありません。新規作成してください。"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "＋ 新規" })).toBeEnabled();
  // The home screen has no app chrome; the list is the page.
  await expect(page.getByRole("navigation", { name: "パンくず" })).toHaveCount(
    0,
  );
  await expect(page.locator('[aria-label="ワークスペース"]')).toHaveCount(0);
  await expect(page.getByRole("link", { name: "本文へ移動" })).toHaveCount(0);
});

test("creates a draft, saves in source mode and restores it after reload", async ({
  page,
  request,
}) => {
  await createDraft(page, { title: "E2E 記事", slug: "e2e-post" });

  await openSourceEditor(page);
  await page
    .locator("#studio-source-editor")
    .fill("# E2E 見出し\n\n本文をここに書きます。");
  await waitForSynced(page);
  await waitForServerMarkdown(
    request,
    await findDraftId(request, "E2E 記事"),
    "本文をここに書きます。",
  );

  await page.reload();
  await expect(page).toHaveURL(editorHashPattern);
  await expect(page.locator("#draft-title")).toHaveValue("E2E 記事");
  await openSourceEditor(page);
  await expect(page.locator("#studio-source-editor")).toHaveValue(
    /本文をここに書きます。/,
  );
});

test("renders and saves rich text", async ({ page, request }) => {
  await createDraft(page, { title: "Rich 記事", slug: "rich-post" });

  const editor = page.locator(".ProseMirror");
  await expect(editor).toBeVisible();
  await expect(page.locator('[data-editor-mode="rich"]')).toBeVisible();
  await editor.click();
  await page.keyboard.type("リッチテキストで入力した本文");
  await waitForSynced(page);
  await waitForServerMarkdown(
    request,
    await findDraftId(request, "Rich 記事"),
    "リッチテキストで入力した本文",
  );
});

test("formats a selection and inserts blocks from the context menu", async ({
  page,
  request,
}) => {
  await createDraft(page, { title: "Simple 記事", slug: "simple-post" });

  // There is no permanent formatting toolbar.
  await expect(
    page.getByRole("toolbar", { name: "書式ツールバー" }),
  ).toHaveCount(0);

  const editor = page.locator(".ProseMirror");
  await expect(editor).toBeVisible();
  await editor.click();
  await page.keyboard.type("選択したテキスト");

  // Selecting text reveals the minimal inline-formatting bubble.
  await page.keyboard.press("Control+a");
  const boldButton = page.getByRole("button", { name: "太字" });
  await expect(boldButton).toBeVisible({ timeout: 10_000 });
  await boldButton.click();
  await page.keyboard.press("ArrowRight");

  // Right-click opens the block-insertion menu; insert a 3x3 table.
  await editor.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "挿入メニュー" });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "テーブル（3×3）" }).click();
  await expect(page.locator(".ProseMirror table")).toBeVisible();

  // Inside a table the menu gains row/column operations.
  await page
    .locator(".ProseMirror table td")
    .first()
    .click({ button: "right" });
  const tableMenu = page.getByRole("menu", { name: "挿入メニュー" });
  await expect(
    tableMenu.getByRole("menuitem", { name: "行を追加" }),
  ).toBeVisible();
  const rowsBefore = await page.locator(".ProseMirror table tr").count();
  await tableMenu.getByRole("menuitem", { name: "行を追加" }).click();
  await expect(page.locator(".ProseMirror table tr")).toHaveCount(
    rowsBefore + 1,
  );

  await waitForSynced(page);
  const draftId = await findDraftId(request, "Simple 記事");
  await waitForServerMarkdown(request, draftId, "**選択したテキスト**");
  await waitForServerMarkdown(request, draftId, "|");
});

test("keeps unsupported Markdown in source mode", async ({ page, request }) => {
  await createDraft(page, { title: "HTML 記事", slug: "html-post" });
  await openSourceEditor(page);
  await page
    .locator("#studio-source-editor")
    .fill("<details><summary>Gallery</summary>body</details>");
  await waitForSynced(page);
  await waitForServerMarkdown(
    request,
    await findDraftId(request, "HTML 記事"),
    "<details>",
  );

  // The load-time guard must reopen the draft in source mode, not convert it.
  await page.reload();
  await expect(page).toHaveURL(editorHashPattern);
  await expect(page.locator('[data-safety="blocked"]')).toBeVisible();
  await expect(page.locator("#studio-source-editor")).toHaveValue(/<details>/);
});

test("disables GitHub actions while offline and syncs after reconnect", async ({
  page,
  context,
  request,
}) => {
  await createDraft(page, { title: "Offline 記事", slug: "offline-post" });

  await context.setOffline(true);
  await openSourceEditor(page);
  await page.locator("#studio-source-editor").fill("オフラインで書いた本文");

  const topBar = page.locator(".top-bar");
  await expect(
    topBar.getByRole("button", { name: "同期", exact: true }),
  ).toBeDisabled();

  for (const button of await page
    .locator(".top-bar .publish-action-button")
    .all()) {
    await expect(button).toBeDisabled();
  }

  await context.setOffline(false);
  await topBar.getByRole("button", { name: "同期", exact: true }).click();
  await waitForSynced(page);
  await waitForServerMarkdown(
    request,
    await findDraftId(request, "Offline 記事"),
    "オフラインで書いた本文",
  );
});

test("surfaces revision conflicts and resolves them explicitly", async ({
  page,
  request,
}) => {
  await createDraft(page, { title: "Conflict 記事", slug: "conflict-post" });
  await openSourceEditor(page);
  await page.locator("#studio-source-editor").fill("最初の本文");
  await waitForSynced(page);

  const { drafts } = await api<{ drafts: DraftSummary[] }>(
    request,
    "GET",
    "/api/drafts",
  );
  const draft = drafts[0];
  if (!draft) throw new Error("Draft was not created");

  await api(request, "PUT", `/api/drafts/${draft.id}`, {
    expectedRevision: draft.revision,
    markdown: "サーバーで更新した本文",
  });

  await page.locator("#studio-source-editor").fill("ローカルで更新した本文");

  // The autosave sync detects the revision conflict; the dialog must appear.
  const conflict = page.getByRole("dialog", { name: "同期の競合" });
  await expect(conflict).toBeVisible({ timeout: 20_000 });
  await expect(
    conflict.getByRole("region", { name: "サーバーの版" }),
  ).toContainText("サーバーで更新した本文");
  await expect(
    conflict.getByRole("region", { name: "ローカルの版" }),
  ).toContainText("ローカルで更新した本文");

  await conflict.getByRole("button", { name: "サーバーの版を採用" }).click();
  await expect(conflict).toBeHidden();

  // The adopted version is synced back as a new revision (the editor may
  // switch to rich mode, so verify the canonical Markdown through the API).
  await expect
    .poll(
      async () => {
        const detail = await api<{ draft: { markdown: string } }>(
          request,
          "GET",
          `/api/drafts/${draft.id}`,
        );
        return detail.draft.markdown;
      },
      { timeout: 20_000 },
    )
    .toContain("サーバーで更新した本文");
});

test("fails publication safely when GitHub is not configured", async ({
  page,
}) => {
  await createDraft(page, { title: "Publish 記事", slug: "publish-post" });

  const commitButton = page
    .locator(".top-bar")
    .getByRole("button", { name: "Commit" });
  await expect(commitButton).toBeVisible();
  await commitButton.click();

  // No credentials in development: the intent request fails before any
  // confirmation dialog appears, and no GitHub call is attempted.
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("adds and removes tags from the property zone", async ({ page }) => {
  await createDraft(page, { title: "Tag 記事", slug: "tag-post" });
  const aside = page.locator('aside[aria-label="プロパティ"]');
  await expect(aside).toBeVisible();

  const openTags = async () => {
    await aside.getByRole("button", { name: /Tagsを変更|タグを追加/ }).click();
    const search = page.getByRole("textbox", { name: "Tagsを検索" });
    await expect(search).toBeVisible();
    return search;
  };

  // Add an existing tag.
  let search = await openTags();
  await search.fill("TypeScript");
  await page.getByRole("option", { name: /TypeScript/ }).click();
  await expect(aside.getByText("TypeScript", { exact: true })).toBeVisible();

  // Remove it again.
  await page.keyboard.press("Escape");
  await openTags();
  await page.getByRole("option", { name: /TypeScript/ }).click();
  await expect(aside.getByText("TypeScript", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Add a custom value.
  search = await openTags();
  await search.fill("desig");
  await page.getByRole("option", { name: "「desig」を追加" }).click();
  await expect(aside.getByText("desig", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
});

test("formats blocks and links from the Linear-style selection toolbar", async ({
  page,
  request,
}) => {
  await createDraft(page, { title: "Toolbar 記事", slug: "toolbar-post" });
  const editor = page.locator(".ProseMirror");
  await editor.click();
  await page.keyboard.type("ツールバーのテスト");

  await page.keyboard.press("Control+a");
  await expect(
    page.getByRole("button", { name: "テキストスタイル" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "テキストスタイル" }).click();
  await page.getByRole("menuitemradio", { name: /見出し 1/ }).click();
  await page.keyboard.press("Escape");
  await expect(editor).toContainText("ツールバーのテスト");

  await editor.click();
  await page.keyboard.press("Control+a");
  await page.getByRole("button", { name: "リスト" }).click();
  await page.getByRole("menuitemradio", { name: /箇条書き/ }).click();
  await page.keyboard.press("Escape");
  await expect(editor.locator("ul")).toBeVisible();

  await editor.click();
  await page.keyboard.press("Control+a");
  await page.getByRole("button", { name: "リンク", exact: true }).click();
  const url = page.getByLabel("URL");
  await expect(url).toBeVisible();
  await url.fill("https://example.com");
  await url.press("Enter");
  await waitForSynced(page);
  const draftId = await findDraftId(request, "Toolbar 記事");
  await waitForServerMarkdown(
    request,
    draftId,
    "[ツールバーのテスト](https://example.com)",
  );

  // Overflow menu exposes undo/redo.
  await editor.click();
  await page.keyboard.press("Control+a");
  await page.getByRole("button", { name: "その他の書式" }).click();
  await expect(page.getByRole("menuitem", { name: /元に戻す/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /やり直す/ })).toBeVisible();
});

test("shows the centered properties modal on compact screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createDraft(page, { title: "Modal 記事", slug: "modal-post" });
  const dialog = await openPropertiesPanel(page);
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  // Centered dialog: equal-ish top/bottom viewport margins.
  expect(Math.abs(box!.y - (844 - box!.y - box!.height))).toBeLessThan(40);
  await expect(dialog.getByRole("heading", { name: "Category" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Tags" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "完了" })).toBeVisible();
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await expect(dialog).toBeHidden();
});

test("sorts the home list from the sort dropdown", async ({
  page,
  request,
}) => {
  for (const [title, slug] of [
    ["Zulu 記事", "zulu-post"],
    ["Alpha 記事", "alpha-post"],
  ] as const) {
    const response = await request.post(`${baseURL}/api/drafts`, {
      headers: { Origin: baseURL, "Content-Type": "application/json" },
      data: {
        title,
        slug,
        description: "",
        categories: ["tech"],
        tags: [],
        markdown: "",
      },
    });
    expect(response.ok()).toBe(true);
  }

  await page.goto("/#/");
  await page.reload();
  await expect(
    page.locator('[aria-label="記事一覧"] button').first(),
  ).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: "並び替え" }).click();
  const menu = page.getByRole("menu", { name: "並び替え" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem")).toHaveCount(3);
  await menu.getByRole("menuitem", { name: "タイトル" }).click();
  await expect(menu).toBeHidden();
  await expect(
    page.locator('[aria-label="記事一覧"] button').first(),
  ).toContainText("Alpha 記事");
});

test("shows grouped context-menu sections and a Callout submenu", async ({
  page,
  request,
}) => {
  await createDraft(page, { title: "Menu 記事", slug: "menu-post" });
  const editor = page.locator(".ProseMirror");
  await editor.click();
  await editor.click({ button: "right" });

  const menu = page.getByRole("menu", { name: "挿入メニュー" });
  await expect(menu).toBeVisible();
  await expect(menu.getByText("見出し", { exact: true })).toBeVisible();
  await expect(menu.getByText("ブロック", { exact: true })).toBeVisible();
  await expect(menu.getByText("挿入", { exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "見出し2" })).toBeVisible();

  await menu.getByRole("menuitem", { name: "Callout" }).hover();
  const submenu = page.getByRole("menu", { name: "Calloutのサブメニュー" });
  await expect(submenu).toBeVisible();
  await submenu.getByRole("menuitem", { name: "Warning" }).click();
  await expect(page.locator(".ProseMirror .callout")).toBeVisible();

  await waitForSynced(page);
  const draftId = await findDraftId(request, "Menu 記事");
  await waitForServerMarkdown(request, draftId, "[!WARNING]");
});

test("shows the desktop property zone with Category/Tags and header Git actions", async ({
  page,
}) => {
  await createDraft(page, { title: "Labels 記事", slug: "labels-post" });

  const aside = page.locator('aside[aria-label="プロパティ"]');
  await expect(aside).toBeVisible();
  await expect(aside.getByRole("heading", { name: "Category" })).toBeVisible();
  await expect(aside.getByRole("heading", { name: "Tags" })).toBeVisible();
  await expect(aside.getByRole("heading", { name: "ラベル" })).toHaveCount(0);
  await expect(aside.getByText("Tech", { exact: true }).first()).toBeVisible();

  // Category is a single-select picker: selecting another value replaces it.
  await aside.getByRole("combobox", { name: "Categoryを変更" }).click();
  await expect(
    page.getByRole("listbox", { name: "Categoryの候補" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(aside.getByText("Tech", { exact: true })).toHaveCount(1);

  // Tags are shown once and added from the "+" search popover.
  await aside.getByRole("button", { name: /Tagsを変更|タグを追加/ }).click();
  const tagSearch = page.getByRole("textbox", { name: "Tagsを検索" });
  await expect(tagSearch).toBeVisible();
  await tagSearch.fill("TypeScript");
  const tagOption = page.getByRole("option", { name: /TypeScript/ });
  await expect(tagOption).toBeVisible();
  await tagOption.click();
  await expect(aside.getByText("TypeScript", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tagSearch).toHaveCount(0);

  for (const label of ["Commit", "Draft PR 作成", "PR 更新", "Publish"]) {
    await expect(
      page.locator(".top-bar").getByRole("button", { name: label }),
    ).toBeVisible();
  }
});

test("deletes a draft from the property zone", async ({ page, request }) => {
  await createDraft(page, { title: "Delete 記事", slug: "delete-post" });
  const aside = page.locator('aside[aria-label="プロパティ"]');
  await aside.getByRole("button", { name: "記事を削除" }).click();

  const dialog = page.getByRole("dialog", { name: "記事を削除" });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByText(/GitHub\s*に公開済みの記事は削除されません/),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "削除", exact: true }).click();

  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator('[aria-label="記事一覧"] button')).toHaveCount(0);
  const { drafts } = await api<{ drafts: DraftSummary[] }>(
    request,
    "GET",
    "/api/drafts",
  );
  expect(
    drafts.some((draft) => draft.frontmatter.title === "Delete 記事"),
  ).toBe(false);
});

test("navigates between home and editor through the breadcrumb", async ({
  page,
}) => {
  await createDraft(page, {
    title: "Breadcrumb 記事",
    slug: "breadcrumb-post",
  });

  const breadcrumb = page.getByRole("navigation", { name: "パンくず" });
  await expect(breadcrumb).toBeVisible();
  await expect(
    breadcrumb.getByRole("link", { name: "Overview" }),
  ).toBeVisible();
  await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText(
    "Breadcrumb 記事",
  );

  // Editor -> home via the Overview breadcrumb link.
  await breadcrumb.getByRole("link", { name: "Overview" }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByLabel("記事を検索")).toBeVisible();
  const row = page
    .locator('[aria-label="記事一覧"] button')
    .filter({ hasText: "Breadcrumb 記事" })
    .first();
  await expect(row).toBeVisible();

  // Home -> editor by selecting the draft row.
  await row.click();
  await expect(page).toHaveURL(editorHashPattern);
  await expect(page.locator("#draft-title")).toHaveValue("Breadcrumb 記事");

  // Overview in the breadcrumb links home.
  await page
    .getByRole("navigation", { name: "パンくず" })
    .getByRole("link", { name: "Overview" })
    .click();
  await expect(page).toHaveURL(/#\/$/);
});

test("adapts to a mobile viewport with breadcrumb and metadata dialog", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createDraft(page, { title: "Mobile 記事", slug: "mobile-post" });

  const breadcrumb = page.getByRole("navigation", { name: "パンくず" });
  await expect(
    breadcrumb.getByRole("link", { name: "Overview" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "プロパティ" }).click();
  const metadataDialog = page.getByRole("dialog", { name: "プロパティ" });
  await expect(metadataDialog).toBeVisible();
  await metadataDialog.getByRole("button", { name: "閉じる" }).click();
  await expect(metadataDialog).toBeHidden();

  await breadcrumb.getByRole("link", { name: "Overview" }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(
    page
      .locator('[aria-label="記事一覧"] button')
      .filter({ hasText: "Mobile 記事" })
      .first(),
  ).toBeVisible();
});
