import { specFromPreset } from "../../shared/spec.ts";
import { layOut } from "../../web/src/view/layout.ts";
import { expect, names, number, open, ready, setNumber, test } from "./helpers.ts";

const state = (page: Parameters<typeof number>[0], key: string) => page.locator(`#param-${key} .state`);

test("only well-sourced sizes are called standard, and only they are green", async ({ page }) => {
  await open(page);
  await expect(state(page, "bodyWidth")).toHaveText("Standard");
  await expect(state(page, "bodyWidth")).toHaveClass(/is-match/);
  for (const [key, words] of [["couplerHeight", "Best estimate"], ["couplerProtrusion", "Best estimate"], ["wheelbase", "Advice"], ["chimneyFlareAngle", "Common angle"], ["axleDiameter", "Common size"]] as const) {
    await expect(state(page, key)).toHaveText(words);
    await expect(state(page, key)).not.toHaveClass(/is-match/);
  }
  await setNumber(page, "wheelbase", "40");
  await expect(state(page, "wheelbase")).toHaveText("Advice");
  await expect(page.locator("[data-verdict]")).toHaveAttribute("data-verdict", "fits");
});

test("the summary promises no more than the calculation", async ({ page }) => {
  await open(page);
  await expect(page.locator(".verdict")).toContainText("Runs on straight track by calculation");
  await expect(page.locator(".verdict")).toContainText("to try on your own track");
  await page.getByRole("tab", { name: "Fit" }).click();
  const advice = page.locator(".hints", { hasText: "Advice" }).first();
  await expect(advice).toContainText("may brush the track at the foot of a steep ramp");
  await expect(advice).toContainText("on 2 of 4 documented tracks");
  await expect(advice).toContainText("Not tested");
  // A long wagon that would hit ramps is not called fine.
  await page.locator('[data-preset="flat-long-pipes"]').click();
  await expect(page.locator("[data-verdict]")).toHaveAttribute("data-verdict", "warn");
  await expect(page.locator('[data-hint="ramp-dip"]')).toContainText("flat layouts");
});

test("the plugged coupler says how far apart its magnets stay", async ({ page }) => {
  await open(page);
  await page.locator("#param-coupler select").selectOption("magnet-press");
  await expect(page.locator("#param-coupler .note")).toContainText("2.4 mm on straight track");
});

test("a vehicle without a coupler says so, and settings without effect are off", async ({ page }) => {
  await open(page);
  await expect(page.locator("#param-spokeCount input")).toBeDisabled();
  await page.locator("#param-wheelStyle select").selectOption("spoked");
  await expect(page.locator("#param-spokeCount input")).toBeEnabled();
  await page.locator("#param-coupler select").selectOption("none");
  await expect(page.locator(".verdict")).toContainText("Cannot couple to bought wagons");
  await expect(page.locator(".verdict")).not.toContainText("Runs on straight");
  for (const key of ["magnetDiameter", "magnetThickness", "couplerHeight", "couplerProtrusion"]) await expect(number(page, key)).toBeDisabled();
  await page.locator("#param-coupler select").selectOption("magnet-screw");
  await expect(number(page, "couplerHeight")).toBeEnabled();
});

test("the train shows its length, and how much track it covers in a curve", async ({ page }) => {
  await open(page);
  await page.locator('[data-add="boxcar-orchard"]').click();
  await expect(page.locator(".train-length")).toContainText("181 mm");
  await page.getByRole("button", { name: "Small curve", exact: true }).click();
  await expect(page.locator(".train-length")).toContainText("181 mm");
  const vehicles = ["steam-fern", "boxcar-orchard"].map(specFromPreset);
  await expect(page.locator(".train-length")).toContainText(`${Number(layOut(vehicles, "small").length.toFixed(1))} mm of track in this curve`);
});

test("a long name leaves the buttons of a message in place", async ({ page }) => {
  await open(page);
  await page.getByLabel("Name", { exact: true }).fill("W".repeat(60));
  await page.locator('[data-add="boxcar-orchard"]').click();
  await page.locator('[data-vehicle="0"]').click();
  await page.getByRole("button", { name: "Remove from the train" }).click();
  const notice = (await page.locator(".notice").boundingBox())!;
  for (const b of await page.locator(".notice button").all()) {
    const box = (await b.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(notice.x + notice.width);
  }
  await page.locator(".notice").getByRole("button", { name: "Undo" }).click();
  expect(await names(page)).toHaveLength(2);
});

test("the title block has room for every type, and names the model that is drawn", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Technical", exact: true }).click();
  for (const id of ["electric-alpine", "coach-heritage", "steam-fern"]) {
    await page.locator(`[data-preset="${id}"]`).click();
    await ready(page);
    expect(await page.locator(".title-block dd").evaluateAll((all) => all.slice(1).filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent))).toEqual([]);
  }
  let go = () => undefined as void;
  const wait = new Promise<void>((resolve) => { go = resolve; });
  await page.route("**/api/build", async (r) => { await wait; await r.continue(); });
  await setNumber(page, "bodyLength", "82");
  await expect(page.locator(".working")).toBeVisible();
  await expect(page.locator(".title-block")).toContainText("91 × 36 × 49");
  // A long wait counts its seconds.
  await expect(page.locator(".working")).toContainText(/, \d+ s/);
  go();
  await expect(page.locator(".title-block")).toContainText("102 × 36 × 49", { timeout: 60_000 });
});

test("a long first wait is honest about it", async ({ page }) => {
  let go = () => undefined as void;
  const wait = new Promise<void>((resolve) => { go = resolve; });
  await page.route("**/api/build", async (r) => { await wait; await r.continue(); });
  await page.goto("/");
  await expect(page.locator(".stage-empty")).toContainText(/[3-9] s/);
  await expect(page.locator(".stage-empty")).toContainText("takes longer");
  go();
  await ready(page);
});

test("a phone can reach everything without scrolling sideways", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  for (const mode of ["Technical", "Realistic"]) {
    await page.getByRole("button", { name: mode, exact: true }).click();
    expect(await wide()).toBeLessThanOrEqual(0);
  }
  for (const name of ["New", "Open", "Save", "Picture", "Export"]) {
    const box = (await page.locator("header").getByRole("button", { name, exact: true }).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
  await page.getByRole("button", { name: "Vehicles", exact: true }).click();
  await page.locator('[data-add="boxcar-orchard"]').click();
  await expect(page.locator(".scrim")).toHaveCount(0);
  await page.getByRole("button", { name: "Duplicate" }).click();
  expect(await names(page)).toHaveLength(3);
  expect(await wide()).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Export" }).click();
  const dialog = (await page.getByRole("dialog").boundingBox())!;
  expect(dialog.width).toBeLessThanOrEqual(390);
  await expect(page.locator(".export-detail footer .button")).toBeVisible();
});
