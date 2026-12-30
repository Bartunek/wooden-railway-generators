import { canvas, colours, dimensionsCut, edgeSpread, expect, expectPicture, open, ready, setNumber, test } from "./helpers.ts";

test("a longer vehicle stays in the picture, in both views", async ({ page }) => {
  await open(page);
  await page.getByLabel("Track").uncheck();
  await setNumber(page, "bodyLength", "150");
  await ready(page);
  await expect.poll(() => edgeSpread(page)).toBeLessThan(45);
  await page.getByRole("button", { name: "Technical", exact: true }).click();
  await page.waitForTimeout(500);
  expect(await dimensionsCut(page)).toBe(false);
  await setNumber(page, "bodyLength", "71");
  await ready(page);
  const side = page.getByRole("group", { name: "Look from" }).getByRole("button", { name: "Side" });
  await side.click();
  await setNumber(page, "bodyLength", "160");
  await ready(page);
  await page.waitForTimeout(500);
  expect(await dimensionsCut(page)).toBe(false);
  await expect(side).toHaveAttribute("aria-pressed", "true");
});

test("small changes do not move the picture", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Technical", exact: true }).click();
  await page.getByLabel("Dimensions").uncheck();
  await page.waitForTimeout(500);
  const strip = async () => { const b = (await canvas(page).boundingBox())!; return (await page.screenshot({ clip: { x: b.x + 150, y: b.y + 380, width: 300, height: 120 } })).toString("base64"); };
  const before = await strip();
  await setNumber(page, "edgeRadius", "1.1");
  await setNumber(page, "edgeRadius", "1");
  await setNumber(page, "height", "46.5");
  await ready(page);
  await page.waitForTimeout(500);
  expect((await strip()) === before).toBe(true);
});

test("the vehicle is not tiny after an exploded drawing", async ({ page }) => {
  await open(page);
  await page.getByLabel("Track").uncheck();
  await expect.poll(() => colours(page)).toBeGreaterThan(60);
  await page.getByRole("button", { name: "Technical", exact: true }).click();
  await page.getByLabel("Explode").fill("1");
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Realistic", exact: true }).click();
  await page.waitForTimeout(1500);
  // The dark chassis fills a good part of the picture's width.
  const png = (await canvas(page).screenshot()).toString("base64");
  const width = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const c = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const ctx = c.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const y0 = Math.round(image.height * 0.25);
    const px = ctx.getImageData(0, y0, image.width, Math.round(image.height * 0.6)).data;
    let [low, high] = [image.width, 0];
    for (let i = 0; i < px.length; i += 4) if (px[i]! < 60 && px[i + 1]! < 60 && px[i + 2]! < 60) { const x = (i / 4) % image.width; low = Math.min(low, x); high = Math.max(high, x); }
    return (high - low) / image.width;
  }, png);
  expect(width).toBeGreaterThan(0.5);
});

test("the table has no edge in the side view", async ({ page }) => {
  await open(page);
  await page.getByRole("group", { name: "Look from" }).getByRole("button", { name: "Side" }).click();
  await page.waitForTimeout(1800);
  const png = (await canvas(page).screenshot()).toString("base64");
  // The largest step in brightness from one row to the next, below the track.
  const step = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const c = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const ctx = c.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const from = Math.round(image.height * 0.86);
    const px = ctx.getImageData(image.width - 60, from, 1, image.height - from - 4).data;
    let most = 0;
    for (let i = 4; i < px.length; i += 4) most = Math.max(most, Math.abs(px[i]! - px[i - 4]!));
    return most;
  }, png);
  expect(step).toBeLessThan(6);
});

test("a lost graphics card comes back by itself, and says so when it does not", async ({ page }) => {
  await open(page);
  const lose = () => page.evaluate(() => (document.querySelector<HTMLCanvasElement>(".canvas-host canvas")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!).loseContext());
  await lose();
  await expect(page.locator(".notice")).toContainText("started again");
  await expectPicture(page);
  await lose();
  await expect(page.locator(".stage-error")).toContainText("stopped the 3D view twice");
  await page.getByRole("button", { name: "Start the 3D view again" }).click();
  await expect(page.locator(".stage-error")).toHaveCount(0);
  await expectPicture(page);
});

test("many edits do not pile up graphics memory", async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => {
    const live = { buffers: 0, textures: 0 };
    (window as unknown as { live: typeof live }).live = live;
    const p = WebGL2RenderingContext.prototype;
    for (const [kind, make, drop] of [["buffers", "createBuffer", "deleteBuffer"], ["textures", "createTexture", "deleteTexture"]] as const) {
      const [a, b] = [p[make] as () => object, p[drop] as (x: object | null) => void];
      Object.assign(p, { [make]() { live[kind]++; return a.call(this); }, [drop](x: object | null) { if (x) live[kind]--; b.call(this, x); } });
    }
  });
  await open(page);
  const live = () => page.evaluate(() => ({ ...(window as unknown as { live: { buffers: number; textures: number } }).live }));
  const views = page.getByRole("group", { name: "Kind of picture" }).getByRole("button");
  /** 14 shapes, more than the app keeps, so every one is loaded again each time. The view goes back and forth. */
  const round = async () => {
    for (let i = 0; i < 14; i++) {
      await setNumber(page, "height", String(42 + i * 0.5));
      if (i % 3 === 0) await views.nth(i % 2).click();
      await ready(page);
    }
  };
  // Fill the store of recent models first: that is meant to grow.
  await round();
  const first = await live();
  await round();
  await round();
  const last = await live();
  expect(last.textures).toBeLessThanOrEqual(first.textures + 4);
  expect(last.buffers).toBeLessThanOrEqual(first.buffers * 1.05);
});
