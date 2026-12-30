import { ALL_PRESETS, ARCHETYPE_IDS } from "../../shared/catalog.ts";
import { expect, expectPicture, names, open, ready, test } from "./helpers.ts";

test("filters engines and wagons", async ({ page }) => {
  await open(page);
  await expect(page.locator("[data-preset]")).toHaveCount(ALL_PRESETS.length);
  await page.getByRole("button", { name: "Engines" }).click();
  await expect(page.locator(".catalogue-list h3")).toHaveCount(6);
  await page.getByRole("button", { name: "Wagons" }).click();
  await expect(page.locator(".catalogue-list h3")).toHaveCount(8);
  await expect(page.getByRole("heading", { name: "Tram" })).toHaveCount(0);
});

test("shows a picture for every preset", async ({ page }) => {
  await open(page);
  for (const { preset } of ALL_PRESETS) {
    const image = page.locator(`[data-preset="${preset.id}"] img`);
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(50);
  }
});

for (const half of [0, 1])
  test(`builds and draws every type, part ${half + 1}`, async ({ page }) => {
    test.setTimeout(180_000);
    await open(page);
    for (const id of ARCHETYPE_IDS.filter((_, i) => i % 2 === half)) {
      const { preset } = ALL_PRESETS.find((p) => p.archetype === id)!;
      await page.locator(`[data-preset="${preset.id}"]`).click();
      await ready(page);
      expect(await names(page)).toEqual([preset.name]);
      await expect(page.locator(".stage-error")).toHaveCount(0);
      await expect(page.locator("[data-verdict]")).not.toHaveAttribute("data-verdict", /impossible|bad/);
      await expectPicture(page);
    }
  });
