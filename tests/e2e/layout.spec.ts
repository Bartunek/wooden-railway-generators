import { readFile } from "node:fs/promises";
import { canvas, chain, expect, expectPicture, names, NO_CAD, open, openWith, ready, saved, setNumber, test } from "./helpers.ts";

test("eight clicks close a circle, and the app says so", async ({ page }) => {
  await openWith(page, chain("curve-small"));
  for (let i = 0; i < 7; i++) await page.locator('[data-add="curve-small"]').click();
  await expect(page.locator(".layout-length")).toContainText("8 of 40 pieces, 1 loop");
  await page.getByRole("tab", { name: "Fit" }).click();
  await expect(page.locator('[data-hint^="loop"]')).toHaveCount(1);
  await page.locator(".hints.match summary").first().click();
  await expect(page.locator('[data-hint^="loop"]')).toContainText("8 joints closes exactly");
  await page.getByRole("tab", { name: "Parts" }).click();
  await expect(page.getByTestId("layout-parts")).toContainText("8× Small curve");
  await expectPicture(page);
});

test("a click on a ring in the picture chooses where the next piece goes", async ({ page }) => {
  await openWith(page, chain("switch-large"));
  await page.getByRole("button", { name: "Whole layout" }).click();
  await page.getByRole("button", { name: "Top", exact: true }).click();
  await page.waitForTimeout(900);
  // Looks for a ring by its colour, as a person does.
  const rings = await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>("canvas.overlay")!;
    const { data } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
    const found: { x: number; y: number; n: number }[] = [];
    for (let i = 0; i < data.length; i += 4) {
      if (!(data[i]! > 180 && data[i + 1]! < 80 && data[i + 2]! < 70 && data[i + 3]! > 200)) continue;
      const [x, y] = [(i / 4) % c.width, Math.floor(i / 4 / c.width)];
      const near = found.find((f) => Math.hypot(f.x / f.n - x, f.y / f.n - y) < 16);
      if (near) { near.x += x; near.y += y; near.n++; } else found.push({ x, y, n: 1 });
    }
    const scale = c.clientWidth / c.width;
    return found.filter((f) => f.n > 30).map((f) => ({ x: (f.x / f.n) * scale, y: (f.y / f.n) * scale }));
  });
  expect(rings).toHaveLength(3);
  // From above, the front is on the left and the left side at the bottom: the branch is the lowest ring.
  const branch = rings.reduce((a, b) => (b.y > a.y ? b : a));
  await canvas(page).click({ position: branch });
  await expect(page.locator(".pick")).toBeVisible();
  await page.locator('[data-preset="straight-short"]').click();
  await expect.poll(async () => (await saved(page))!.pieces[1]?.at).toEqual({ piece: 0, end: "C", own: "A" });
  await expect(page.locator(".pick")).toHaveCount(0);
});

test("a bridge: the app asks for a support and gives it the right height", async ({ page }) => {
  await openWith(page, chain("straight-long", "ramp-slim", "straight-long"));
  await page.locator('[data-piece="1"]').click();
  await setNumber(page, "rise", "60");
  await page.getByRole("tab", { name: "Fit" }).click();
  await expect(page.locator('[data-hint="supports"]')).toContainText("2 raised joints have no support");
  await page.locator('[data-add="support-level"]').click();
  await page.locator('[data-add="support-level"]').click();
  await expect(page.locator('[data-hint="supports"]')).toHaveCount(0);
  await expect.poll(async () => (await saved(page))!.pieces.slice(3).map((p) => p.spec.params["height"])).toEqual([60, 60]);
  await ready(page);
});

test("turn round, remove, undo in the message, and join a loose piece", async ({ page }) => {
  await openWith(page, chain("straight-long", "wye-small", "curve-large"));
  await page.locator('[data-piece="1"]').click();
  await page.getByRole("button", { name: "Remove from the layout" }).click();
  expect(await names(page)).toEqual(["Long straight", "Large curve"]);
  await page.locator(".notice").getByRole("button", { name: "Undo" }).click();
  expect(await names(page)).toEqual(["Long straight", "Small Y", "Large curve"]);
  await expect.poll(async () => (await saved(page))!.pieces.map((p) => p.at)).toEqual([null, { piece: 0, end: "B", own: "A" }, { piece: 1, end: "B", own: "A" }]);
  await page.getByRole("button", { name: "Turn the piece round" }).click();
  await expect.poll(async () => (await saved(page))!.pieces[1]!.at).toEqual({ piece: 0, end: "B", own: "C" });
});

test("a layout survives a reload, saving and opening", async ({ page }) => {
  await openWith(page, chain("switch-large", "curve-large"));
  await page.getByLabel("Layout name").fill("Kitchen floor");
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save", exact: true }).click()]);
  expect(file.suggestedFilename()).toBe("kitchen-floor.track.json");
  await page.reload();
  await expect(page.getByLabel("Layout name")).toHaveValue("Kitchen floor");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("button", { name: "Start new" }).click();
  expect(await names(page)).toEqual(["Large switch"]);
  await page.getByTestId("file").setInputFiles({ name: "k.json", mimeType: "application/json", buffer: await readFile(await file.path()) });
  await expect(page.locator(".notice")).toContainText("Opened Kitchen floor");
  expect(await names(page)).toEqual(["Large switch", "Large curve"]);
  await page.getByTestId("file").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from('{"version":1,"name":"Fern","vehicles":[]}') });
  await expect(page.locator(".notice.error")).toContainText("could not be opened");
  expect(await names(page)).toHaveLength(2);
});

for (const whole of [false, true])
  test(`every format downloads for ${whole ? "a layout" : "one piece"}`, async ({ page, request }) => {
    test.setTimeout(200_000);
    const list = (await (await request.get("/api/exports")).json()) as { label: string; extension: string }[];
    expect(list).toHaveLength(9);
    await openWith(page, whole ? chain("switch-small", "curve-small") : chain("switch-small"));
    await page.getByRole("button", { name: "Export" }).click();
    for (const { label, extension } of list) {
      await page.locator(".format", { has: page.getByText(label, { exact: true }) }).click();
      await expect(page.locator(".export-detail h3")).toHaveText(label);
      const [file] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), page.locator(".export-detail footer .button").click()]);
      await expect(page.getByTestId("export-done")).toContainText(file.suggestedFilename());
      expect(file.suggestedFilename(), label).toMatch(new RegExp(`\\.${whole ? "zip" : extension}$`));
      expect((await readFile(await file.path())).length, label).toBeGreaterThan(500);
    }
  });

test("an export that is not possible is explained", async ({ page, allowErrors }) => {
  allowErrors.patterns.push(/422/);
  await openWith(page, chain("ramp-standard"));
  await page.getByRole("button", { name: "Export" }).click();
  await page.locator(".format", { hasText: "Router job" }).click();
  await page.locator(".export-detail footer .button").click();
  await expect(page.locator(".export-detail .note.bad")).toContainText("cannot be cut from a flat board");
});

test("without SolidCraft the app says what to do", async ({ page }) => {
  await page.goto(NO_CAD);
  await expect(page.getByRole("alert")).toContainText("SolidCraft was not found");
});

test("the first visit starts with one switch", async ({ page }) => {
  await open(page);
  expect(await names(page)).toEqual(["Large switch"]);
  await expect(page.locator("[data-verdict]")).toHaveAttribute("data-verdict", "fits");
});
