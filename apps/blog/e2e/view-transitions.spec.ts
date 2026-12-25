import { expect, test, type Locator } from "@playwright/test";

const viewTransitionName = (locator: Locator) =>
  locator.evaluate((element) => getComputedStyle(element).viewTransitionName);

test.describe("view transitions", () => {
  test("shares unique transition names between list entries and the post header", async ({
    page,
  }) => {
    await page.goto("/");

    const titleNames = await page
      .locator("#entry-list h2")
      .evaluateAll((elements) =>
        elements.map((element) => getComputedStyle(element).viewTransitionName),
      );
    const dateNames = await page
      .locator("#entry-list time")
      .evaluateAll((elements) =>
        elements.map((element) => getComputedStyle(element).viewTransitionName),
      );

    expect(titleNames.length).toBeGreaterThan(0);
    expect(titleNames.every((name) => name.startsWith("post-title-"))).toBe(
      true,
    );
    expect(new Set(titleNames).size).toBe(titleNames.length);
    expect(dateNames.length).toBe(titleNames.length);
    expect(dateNames.every((name) => name.startsWith("post-date-"))).toBe(true);
    expect(new Set(dateNames).size).toBe(dateNames.length);

    const entry = page.locator("#entry-list li").first();
    const titleTransitionName = await viewTransitionName(entry.locator("h2"));
    const dateTransitionName = await viewTransitionName(entry.locator("time"));

    await page.locator("#entry-list a").first().click();
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toBeVisible();

    await expect
      .poll(() => viewTransitionName(heading))
      .toBe(titleTransitionName);

    const postDate = page.locator("main time").first();
    await expect(postDate).toBeVisible();
    await expect
      .poll(() => viewTransitionName(postDate))
      .toBe(dateTransitionName);
  });
});
