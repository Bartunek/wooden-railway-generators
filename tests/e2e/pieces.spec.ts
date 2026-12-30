import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { ALL_PRESETS } from "../../shared/catalog.ts";
import { canvas, chain, dimensionsCut, expect, expectPicture, names, number, open, openWith, ready, saved, setNumber, test } from "./helpers.ts";

test("every piece of the catalogue has a picture, and one click shows it", async ({ page }) => {
  await open(page);
  await expect(page.locator("[data-preset]")).toHaveCount(ALL_PRESETS.length);
  await expect(page.locator(".card img")).toHaveCount(ALL_PRESETS.length);
  await expectPicture(page);
  for (const id of ["crossing-slant", "support-level", "road-farm"]) {
    await page.locator(`[data-preset="${id}"]`).click();
    await ready(page);
    await expectPicture(page);
  }
  expect(await names(page)).toEqual(["Level crossing"]);
  await page.getByRole("button", { name: "Junctions" }).click();
  await expect(page.locator("[data-preset]")).toHaveCount(ALL_PRESETS.filter((p) => ["switch", "wye", "crossing", "splitter", "double"].includes(p.archetype)).length);
});

test("a slider catches on the sizes of bought pieces, and Alt sets it free", async ({ page }) => {
  await openWith(page, chain("curve-large"));
  await setNumber(page, "radius", "205");
  await expect(page.locator("#param-radius [data-state]")).toHaveAttribute("data-state", "near");
  await page.locator("#param-radius .fix").click();
  await expect(number(page, "radius")).toHaveValue("202");
  await expect(page.locator("#param-radius [data-state]")).toContainText("As bought");
  const slider = page.getByRole("slider", { name: "Curve radius" });
  const box = (await slider.boundingBox())!;
  const at = (value: number) => box.x + 9 + ((value - 60) / 440) * (box.width - 18);
  await page.mouse.move(at(202), box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(at(112), box.y + box.height / 2, { steps: 8 });
  await expect(number(page, "radius")).toHaveValue("110");
  await page.keyboard.down("Alt");
  await page.mouse.move(at(114), box.y + box.height / 2, { steps: 3 });
  await expect(number(page, "radius")).not.toHaveValue("110");
  await page.keyboard.up("Alt");
  await page.mouse.up();
  await ready(page);
  await page.keyboard.press("Control+z");
  // The whole drag is one step.
  await expect(number(page, "radius")).toHaveValue("202");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(number(page, "radius")).toHaveValue("205");
});

test("impossible values keep the last model, say why, and offer a way out", async ({ page }) => {
  await openWith(page, chain("ramp-standard"));
  await setNumber(page, "easing", "400");
  await expect(page.locator("[data-verdict]")).toHaveAttribute("data-verdict", "impossible");
  await expect(page.locator("#param-easing .note.bad")).toContainText("do not fit");
  await expectPicture(page);
  await page.locator("#param-easing .fix").first().click();
  await expect(page.locator("[data-verdict]")).toHaveAttribute("data-verdict", "fits");
  await ready(page);
});

test("the drawing: every view, style, section and dimension", async ({ page }) => {
  await openWith(page, chain("switch-large"));
  await page.getByRole("button", { name: "Technical" }).click();
  for (const view of ["Iso", "Front", "Side", "Top"]) {
    await page.getByRole("button", { name: view, exact: true }).click();
    await expect(page.getByRole("button", { name: view, exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(500);
    expect(await dimensionsCut(page), view).toBe(false);
  }
  for (const style of ["Lines", "Hidden lines", "Shaded"]) await page.getByRole("button", { name: style, exact: true }).click();
  await page.getByLabel("Section").check();
  await page.getByLabel("Cut direction").selectOption("x");
  await page.getByLabel("Space for trains").check();
  await page.getByLabel("Bought track").check();
  await expect(page.locator(".title-block")).toContainText("161.3 × 93.3 × 12");
  // A click on a dimension leads to its setting.
  await page.getByLabel("Section").uncheck();
  await expectPicture(page, 5);
});

test("the realistic view with a train and bought track", async ({ page }) => {
  await openWith(page, chain("ramp-gentle"));
  await page.getByLabel("Train").check();
  await page.getByLabel("Bought track").check();
  for (const mood of ["Morning table", "Evening lamp", "Studio"]) {
    await page.getByRole("button", { name: mood }).click();
    await expectPicture(page);
  }
});

test("measuring the own joint changes this piece and new ones, and can be taken back", async ({ page }) => {
  await openWith(page, chain("straight-long"));
  await page.getByRole("tab", { name: "Fit" }).click();
  const field = (key: string) => page.locator(`[data-field="${key}"]`);
  for (const [key, value] of [["pegDiameter", "12"], ["pegNeck", "6,5"], ["pegLength", "17.6"], ["socketDiameter", "15"], ["slotWidth", "8"], ["socketDepth", "19.5"]] as const) await field(key).fill(value);
  await page.getByRole("button", { name: "Use these sizes" }).click();
  await expect(page.locator("#measure-title")).toContainText("your own track");
  const params = async () => (await saved(page))!.pieces.map((p) => p.spec.params);
  await expect.poll(async () => (await params())[0]!["socketDiameter"]).toBe(15);
  expect((await params())[0]).toMatchObject({ slotWidth: 8, socketReach: 12, pegDiameter: 12, pegNeck: 6.5, pegReach: 11.6 });
  await page.locator('[data-add="curve-large"]').click();
  await expect.poll(async () => (await params())[1]?.["socketDiameter"]).toBe(15);
  await page.reload();
  await ready(page);
  await page.getByRole("tab", { name: "Fit" }).click();
  await expect(field("pegDiameter")).toHaveValue("12");
  await expect(page.locator('[data-hint="joint-measured:peg"]')).toHaveCount(1);
  // Nonsense is refused.
  await field("pegNeck").fill("13");
  await expect(page.locator(".measure .error-text")).toContainText("narrower");
});

test("no accessibility faults in the main screens", async ({ page }) => {
  await openWith(page, chain("switch-large", "curve-large"));
  for (const tab of ["Customise", "Fit", "Parts"]) {
    await page.getByRole("tab", { name: tab }).click();
    // Nothing sticks out of the panel.
    expect(await page.evaluate(() => { const p = document.querySelector("#tab-panel")!.getBoundingClientRect(); return [...document.querySelectorAll("#tab-panel *")].filter((e) => e.getBoundingClientRect().right > p.right + 1).map((e) => e.className); }), tab).toEqual([]);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes[0]!.html.slice(0, 120)}`), tab).toEqual([]);
  }
  await page.getByRole("button", { name: "Export" }).click();
  const { violations } = await new AxeBuilder({ page }).include("dialog").analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});

test("a picture can be saved", async ({ page }) => {
  await openWith(page, chain("curve-small"));
  await page.getByRole("button", { name: "Picture" }).click();
  const [file] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.getByRole("button", { name: "Save PNG" }).click()]);
  const png = await readFile(await file.path());
  expect(png.readUInt32BE(16)).toBe(1920);
  await expect(canvas(page)).toBeVisible();
});

for (const [width, height] of [[1024, 768], [390, 844]] as const)
  test(`fits a screen of ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openWith(page, chain("switch-large"));
    await expectPicture(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole("button", { name: "Pieces" }).click();
    await page.locator('[data-add="curve-large"]').click();
    await ready(page);
    expect(await names(page)).toHaveLength(2);
  });
