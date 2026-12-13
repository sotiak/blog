import { expect, test } from "@playwright/test";

type PageExpectation = {
  path: string;
  heading: string;
  status?: number;
};

const pages: readonly PageExpectation[] = [
  { path: "/", heading: "Latest posts" },
  { path: "/about", heading: "About me" },
  { path: "/categories", heading: "Categories" },
  { path: "/tags", heading: "Tags" },
  { path: "/search", heading: "Search" },
  { path: "/404", heading: "404: Page not found", status: 404 },
];

test.describe("site structure", () => {
  for (const { path, heading, status = 200 } of pages) {
    test(`${path} exposes the expected document structure`, async ({
      page,
    }) => {
      const response = await page.goto(path);

      expect(response?.status()).toBe(status);
      await expect(page.locator("html")).toHaveAttribute("lang", "ja");
      await expect(page.locator("main#content")).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
      await expect(
        page.getByRole("link", { name: "本文へ移動" }),
      ).toHaveAttribute("href", "#content");
    });
  }

  test("header links are reachable with the keyboard", async ({ page }) => {
    await page.goto("/");

    const links = ["About", "Tags", "Search"];

    for (const name of links) {
      const link = page.getByRole("link", { name });
      await expect(link).toBeVisible();
      let reached = false;

      for (let attempt = 0; attempt < 20; attempt += 1) {
        await page.keyboard.press("Tab");
        reached = await link.evaluate(
          (element) => element === document.activeElement,
        );
        if (reached) break;
      }

      expect(reached).toBe(true);
      await expect(link).toBeFocused();
    }
  });

  test("category filter narrows the entry list", async ({ page }) => {
    await page.goto("/");

    const entries = page.locator("#entry-list li");
    const total = await entries.count();
    expect(total).toBeGreaterThan(0);

    const filter = page.locator("[data-category-filter]").nth(1);
    const category = (await filter.getAttribute("data-category-filter")) ?? "";
    expect(category).not.toBe("");

    await filter.click();

    await expect(filter).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#category-filter-status")).toHaveText(
      /^\d+ posts shown$/,
    );

    const visible = page.locator("#entry-list li:not([hidden])");
    const visibleCount = await visible.count();
    expect(visibleCount).toBeGreaterThan(0);
    expect(visibleCount).toBeLessThan(total);

    for (const entry of await visible.all()) {
      const categories = (await entry.getAttribute("data-categories")) ?? "";
      expect(categories.split(",")).toContain(category);
    }

    await page.locator('[data-category-filter="all"]').click();
    await expect(visible).toHaveCount(total);
  });

  test("category filter initializes after client-side navigation", async ({
    page,
  }) => {
    await page.goto("/about");

    await page
      .getByRole("link", { name: "blog.736b.moe", exact: true })
      .click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Latest posts",
    );

    const filter = page.locator("[data-category-filter]").nth(1);
    await filter.click();

    await expect(filter).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#category-filter-status")).toHaveText(
      /^\d+ posts shown$/,
    );
  });

  test("renders a published post with metadata and upvote", async ({
    page,
  }) => {
    await page.goto("/");

    const firstPost = page.locator("#entry-list a").first();
    await expect(firstPost).toBeVisible();
    const href = await firstPost.getAttribute("href");
    expect(href).toMatch(/^\/posts\/[^/]+$/);

    const response = await page.goto(href ?? "/");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(
      "Latest posts",
    );
    await expect(page.locator("upvote-button")).toHaveCount(1);
    await expect(page.locator("article")).not.toBeEmpty();
  });

  test("upvote button loads and records a click", async ({ page }) => {
    await page.goto("/");

    const loaded = page.waitForResponse(
      (response) =>
        response.url().includes("/api/upvote?") &&
        response.request().method() === "GET",
    );
    await page.locator("#entry-list a").first().click();
    await loaded;

    const upvote = page.locator("upvote-button");
    const count = upvote.locator(".count");
    const before = Number(await count.textContent());

    await upvote.locator("button").click();

    await expect
      .poll(async () => Number(await count.textContent()))
      .toBeGreaterThan(before);
  });

  test("serves the RSS feed and records upvotes through the API", async ({
    page,
    request,
  }) => {
    const rss = await request.get("/rss.xml");
    expect(rss.status()).toBe(200);
    expect(await rss.text()).toContain("<rss");

    await page.goto("/");
    const firstPost = page.locator("#entry-list a").first();
    await firstPost.click();
    const postId = await page
      .locator("upvote-button")
      .getAttribute("data-post-id");
    expect(postId).toBeTruthy();

    const upvote = await request.post("/api/upvote", {
      data: { post_id: postId },
    });
    expect(upvote.status()).toBe(200);
    const body = (await upvote.json()) as { post_id: string; upvotes: number };
    expect(body.post_id).toBe(postId);
    expect(body.upvotes).toBeGreaterThan(0);
  });

  test("category and tag pages list entries", async ({ page }) => {
    await page.goto("/categories/tech");
    await expect(page.locator("#entry-list li").first()).toBeVisible();

    await page.goto("/tags/astro");
    await expect(page.locator("#entry-list li").first()).toBeVisible();
  });
});
