import type { Page } from "@playwright/test";
import { ALL_PRESETS } from "../../shared/catalog.ts";
import { specFromPreset } from "../../shared/spec.ts";
import { evaluate } from "../../shared/hints.ts";
import { expect, names, number, open, ready, setNumber, test } from "./helpers.ts";

const verdict = (page: Page) => page.locator(".verdict");
const measureAs = async (page: Page, low: string, high: string) => {
  await page.getByRole("tab", { name: "Fit" }).click();
  const box = page.locator(".measure");
  await box.getByRole("textbox", { name: "Lower edge" }).fill(low);
  await box.getByRole("textbox", { name: "Upper edge" }).fill(high);
  await box.getByRole("button", { name: /^Use / }).click();
};

test("no preset is promised more than its details say", async ({ page }) => {
  await page.goto("/");
  for (const { preset } of ALL_PRESETS) {
    await page.locator(`[data-preset="${preset.id}"]`).click();
    const hints = evaluate(specFromPreset(preset.id));
    const open = hints.filter((h) => h.severity === "ok" && h.badge).length;
    if (hints.some((h) => h.severity === "warn" || h.severity === "bad")) await expect(verdict(page)).toHaveClass(/is-(warn|bad)/);
    else if (open > 0) {
      await expect(verdict(page), preset.id).toContainText(`${open} things to try on your own track`);
      await expect(verdict(page), preset.id).not.toHaveClass(/is-match/);
      await expect(verdict(page), preset.id).toContainText("straight track");
    }
  }
  await page.locator('[data-add="boxcar-orchard"]').click();
  await expect(page.locator(".joint")).toHaveAttribute("title", /mm apart in small curves/);
});

test("a measured magnet height is the truth, and nothing argues with it", async ({ page }) => {
  await open(page);
  // Magnets at 17 need a higher deck, and the chimney then has to be shorter.
  await setNumber(page, "deckHeight", "25");
  await setNumber(page, "chimneyHeight", "5");
  await measureAs(page, "12", "22");
  const height = page.locator('[data-hint="standard:couplerHeight"]');
  await expect(verdict(page)).not.toHaveClass(/is-(warn|bad)/);
  await expect(verdict(page)).not.toContainText("guess");
  await page.locator(".hints", { hasText: "On a usual value" }).locator("summary").click();
  await expect(height).toContainText("as you measured");
  await expect(height.locator(".fix")).toHaveCount(0);
  await page.getByRole("tab", { name: "Customise" }).click();
  await expect(page.locator("#param-couplerHeight .state")).toHaveText("As you measured");
  await expect(page.locator("#param-couplerHeight .fix")).toHaveCount(0);
  // Another vehicle gets the height too, with room for it.
  await page.locator('[data-add="boxcar-orchard"]').click();
  await expect(number(page, "couplerHeight")).toHaveValue("17");
  await expect(verdict(page)).not.toHaveAttribute("data-verdict", /impossible|warn|bad/);
  await ready(page);
  await page.reload();
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("button", { name: "Start new" }).click();
  await expect(number(page, "couplerHeight")).toHaveValue("17");
});

test("close to the estimate is still the user's own measurement", async ({ page }) => {
  await open(page);
  await measureAs(page, "8", "18.2");
  await page.getByRole("tab", { name: "Customise" }).click();
  await expect(number(page, "couplerHeight")).toHaveValue("13.1");
  await expect(page.locator("#param-couplerHeight .fix")).toHaveCount(0);
  await setNumber(page, "couplerHeight", "13.2");
  await page.locator("#param-couplerHeight .fix", { hasText: "13.1" }).click();
  await expect(number(page, "couplerHeight")).toHaveValue("13.1");
});

test("the undo in a message takes back that message's change, not the latest one", async ({ page }) => {
  await open(page);
  await page.locator('[data-add="boxcar-orchard"]').click();
  await page.locator('[data-add="tanker-milk-run"]').click();
  await page.locator('[data-vehicle="1"]').click();
  await page.getByRole("button", { name: "Remove from the train" }).click();
  await page.getByLabel("Train name").fill("Edited since");
  await page.locator(".notice").getByRole("button", { name: "Undo" }).click();
  expect(await names(page)).toEqual(["Fern", "Orchard", "Milk Run"]);
  await expect(page.getByLabel("Train name")).toHaveValue("Edited since");
});

test("the Fit tab does not speak of a picture that is not there", async ({ page }) => {
  await open(page);
  await setNumber(page, "wheelDiameter", "24");
  await page.getByRole("tab", { name: "Fit" }).click();
  await expect(page.locator(".fit")).toContainText("The picture shows the last vehicle that could");
  await page.reload();
  await page.getByRole("tab", { name: "Fit" }).click();
  await expect(page.locator(".fit")).toContainText("These values cannot be built");
  await expect(page.locator(".fit")).not.toContainText("The picture shows");
});
