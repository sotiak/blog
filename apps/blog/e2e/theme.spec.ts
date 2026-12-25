import { expect, test, type Page } from "@playwright/test";

const bodyBackground = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

const colorSchemeMeta = (page: Page) =>
  page.locator('meta[name="color-scheme"]');

const themeSwitch = (page: Page) =>
  page.getByRole("switch", { name: "ダークテーマ" });

test.describe("theme switch", () => {
  test("follows the system color scheme by default", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");

    await expect(themeSwitch(page)).toHaveAttribute("aria-checked", "false");
    await expect(colorSchemeMeta(page)).toHaveAttribute(
      "content",
      "light dark",
    );
    const lightBackground = await bodyBackground(page);

    await page.emulateMedia({ colorScheme: "dark" });

    await expect(themeSwitch(page)).toHaveAttribute("aria-checked", "true");
    await expect(colorSchemeMeta(page)).toHaveAttribute(
      "content",
      "light dark",
    );
    expect(await bodyBackground(page)).not.toBe(lightBackground);
  });

  test("pins the opposite scheme and returns to the system preference", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");

    const control = themeSwitch(page);
    await control.click();

    await expect(control).toHaveAttribute("aria-checked", "true");
    await expect(colorSchemeMeta(page)).toHaveAttribute("content", "dark");
    expect(
      await page.evaluate(() => localStorage.getItem("color-scheme")),
    ).toBe("dark");
    const darkBackground = await bodyBackground(page);

    await page.reload();

    await expect(control).toHaveAttribute("aria-checked", "true");
    await expect(colorSchemeMeta(page)).toHaveAttribute("content", "dark");
    expect(await bodyBackground(page)).toBe(darkBackground);

    await control.click();

    await expect(control).toHaveAttribute("aria-checked", "false");
    await expect(colorSchemeMeta(page)).toHaveAttribute(
      "content",
      "light dark",
    );
    expect(
      await page.evaluate(() => localStorage.getItem("color-scheme")),
    ).toBeNull();
  });

  test("keeps the override across client-side navigation", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");

    await themeSwitch(page).click();
    await expect(colorSchemeMeta(page)).toHaveAttribute("content", "dark");

    await page.locator("#entry-list a").first().click();
    await expect(page.locator("article")).not.toBeEmpty();
    await expect(themeSwitch(page)).toHaveAttribute("aria-checked", "true");
    await expect(colorSchemeMeta(page)).toHaveAttribute("content", "dark");
    const postBackground = await bodyBackground(page);

    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(themeSwitch(page)).toHaveAttribute("aria-checked", "true");
    await expect(colorSchemeMeta(page)).toHaveAttribute("content", "dark");
    expect(await bodyBackground(page)).toBe(postBackground);
  });
});
