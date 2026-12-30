/// <reference lib="dom" />
import { serializeLayout, specFromPreset, type LayoutSpec } from "../../shared/spec.ts";
import { expect, test as base, type Locator, type Page } from "@playwright/test";

/** Every test fails if the page writes an error or throws. A test may allow some on purpose. */
export const test = base.extend<{ allowErrors: { patterns: RegExp[] } }>({
  allowErrors: async ({}, use) => use({ patterns: [] }),
  page: async ({ page, allowErrors }, use) => {
    const errors: string[] = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    page.on("pageerror", (e) => errors.push(e.stack ?? e.message));
    await use(page);
    expect(errors.filter((e) => !allowErrors.patterns.some((p) => p.test(e)))).toEqual([]);
  },
});
export { expect };

export const canvas = (page: Page): Locator => page.locator(".canvas-host canvas").first();
export async function ready(page: Page): Promise<void> {
  await expect(page.locator(".working:not(.pick)")).toHaveCount(0, { timeout: 60_000 });
  await expect(canvas(page)).toHaveAttribute("data-ready", "true", { timeout: 60_000 });
}
export async function open(page: Page): Promise<void> {
  await page.goto("/");
  await ready(page);
}

/** Colours in the middle of the picture. A blank canvas has one or two. */
export async function colours(page: Page): Promise<number> {
  const png = (await canvas(page).screenshot()).toString("base64");
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const c = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const ctx = c.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const [w, h] = [Math.floor(image.width / 2), Math.floor(image.height / 2)];
    const { data: px } = ctx.getImageData(w / 2, h / 2, w, h);
    const seen = new Set<number>();
    for (let i = 0; i < px.length; i += 4) seen.add(((px[i]! >> 3) << 10) | ((px[i + 1]! >> 3) << 5) | (px[i + 2]! >> 3));
    return seen.size;
  }, png);
}
export const expectPicture = (page: Page, least = 60) => expect.poll(() => colours(page), { timeout: 20_000 }).toBeGreaterThan(least);

/** Colours along the outermost pixels of the picture, left and right, clear of the buttons: how far they spread. */
export async function edgeSpread(page: Page): Promise<number> {
  const png = (await canvas(page).screenshot()).toString("base64");
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const c = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const ctx = c.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    let spread = 0;
    for (const x of [3, image.width - 4]) {
      const px = ctx.getImageData(x, 0, 1, image.height).data;
      for (let k = 0; k < 3; k++) {
        const values = Array.from({ length: image.height }, (_, y) => px[y * 4 + k]!);
        spread = Math.max(spread, Math.max(...values) - Math.min(...values));
      }
    }
    return spread;
  }, png);
}
/** Dimensions that run out of the picture. */
export const dimensionsCut = (page: Page): Promise<boolean> => page.evaluate(() => {
  const c = document.querySelector<HTMLCanvasElement>("canvas.overlay")!;
  const ctx = c.getContext("2d")!;
  const [w, h] = [c.width, c.height];
  return [[0, 0, 3, h], [w - 3, 0, 3, h], [0, 0, w, 3], [0, h - 3, w, 3]].some(([x, y, a, b]) => ctx.getImageData(x!, y!, a!, b!).data.some((v, i) => i % 4 === 3 && v > 0));
});

export const number = (page: Page, key: string): Locator => page.locator(`#param-${key} .number input`);
export async function setNumber(page: Page, key: string, value: string): Promise<void> {
  await number(page, key).fill(value);
  await number(page, key).press("Enter");
}
/** The pieces in the strip, in order. */
export const names = (page: Page): Promise<string[]> => page.locator(".piece-label > span").allInnerTexts();
export const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("track-generator.layout") ?? "null") as { name: string; pieces: { spec: { name: string; params: Record<string, number>; options: Record<string, unknown> }; at: unknown }[] } | null);
/** Opens the app with a layout already in it. */
export async function openWith(page: Page, layout: LayoutSpec): Promise<void> {
  await page.addInitScript((text) => { if (!localStorage.getItem("track-generator.layout")) localStorage.setItem("track-generator.layout", text); }, serializeLayout(layout));
  await open(page);
}
export const chain = (...presets: string[]): LayoutSpec => ({ version: 1, name: "Test layout", pieces: presets.map((p, i) => ({ spec: specFromPreset(p), at: i ? { piece: i - 1, end: "B" as const, own: "A" as const } : null })) });
export const NO_CAD = "http://127.0.0.1:5196/";
