import { readFile } from "node:fs/promises";
import { canvas, colours, expect, expectPicture, open, ready, test } from "./helpers.ts";

test("both views show a picture, in every light and drawing style", async ({ page }) => {
  await open(page);
  for (const light of ["Studio", "Morning table", "Evening lamp"]) {
    await page.getByRole("button", { name: light }).click();
    await expectPicture(page);
  }
  await page.getByRole("button", { name: "Technical", exact: true }).click();
  await expectPicture(page, 40);
  for (const style of ["Lines", "Hidden lines", "Shaded"]) {
    await page.getByRole("button", { name: style, exact: true }).click();
    await expectPicture(page, 12);
  }
  for (const view of ["Front", "Side", "Top", "Iso"]) {
    const button = page.getByRole("group", { name: "Look from" }).getByRole("button", { name: view });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expectPicture(page, 20);
  }
});

test("switching the view keeps the camera and needs no new build", async ({ page }) => {
  await open(page);
  let builds = 0;
  page.on("request", (r) => { if (r.url().endsWith("/api/build")) builds++; });
  const technical = page.getByRole("button", { name: "Technical", exact: true });
  await technical.click();
  const side = page.getByRole("group", { name: "Look from" }).getByRole("button", { name: "Side" });
  await side.click();
  await expect(side).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Realistic", exact: true }).click();
  await expect(side).toHaveAttribute("aria-pressed", "true");
  await expectPicture(page);
  await technical.click();
  await expect(side).toHaveAttribute("aria-pressed", "true");
  expect(builds).toBe(0);
});

test("a view chosen just before another setting is still reached", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Technical", exact: true }).click();
  const front = page.getByRole("group", { name: "Look from" }).getByRole("button", { name: "Front" });
  await front.click();
  await page.getByLabel("Track and tunnel").check();
  await expect(front).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(600);
  await expect(front).toHaveAttribute("aria-pressed", "true");
});

test("mouse, wheel and keys move the picture", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Technical", exact: true }).click();
  const shot = async () => { await page.waitForTimeout(250); return (await canvas(page).screenshot()).toString("base64"); };
  let last = await shot();
  const changed = async () => { const now = await shot(); expect(now === last).toBe(false); last = now; };
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + 300, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(box.x + 420, box.y + 340, { steps: 4 });
  await page.mouse.up();
  await changed();
  await page.mouse.wheel(0, -300);
  await changed();
  await canvas(page).focus();
  await page.keyboard.press("ArrowLeft");
  await changed();
  await page.keyboard.press("Shift+ArrowUp");
  await changed();
  await page.keyboard.press("0");
  await changed();
});

test("section, exploded view and clearance lines", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Technical", exact: true }).click();
  const shot = async () => { await page.waitForTimeout(600); return (await page.locator(".stage").screenshot()).toString("base64"); };
  let last = await shot();
  const changed = async () => { const now = await shot(); expect(now === last).toBe(false); last = now; };
  await page.getByLabel("Section").check();
  await changed();
  await page.getByLabel("Cut direction").selectOption("x");
  await page.getByLabel("Cut position").fill("17");
  await changed();
  await page.getByLabel("Section").uncheck();
  await page.getByLabel("Explode").fill("1");
  await changed();
  await page.getByLabel("Explode").fill("0");
  await page.getByLabel("Track and tunnel").check();
  await changed();
  await page.getByLabel("Dimensions").uncheck();
  await changed();
});

test("parts can be hidden and shown alone", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: "Parts" }).click();
  await expect(page.locator('[data-part="Wheel"] .quantity')).toHaveText("4×");
  await expect(page.locator('[data-part="Axle"]')).toContainText("Steel rod 3 mm");
  const full = await colours(page);
  await page.getByRole("button", { name: "Show only Wheel" }).click();
  await expect(page.locator(".part.off")).not.toHaveCount(0);
  await expect.poll(() => colours(page)).not.toBe(full);
  await page.getByRole("button", { name: "Show all parts again" }).click();
  await expect(page.locator(".part.off")).toHaveCount(0);
  await page.getByRole("button", { name: "Hide Roof" }).click();
  await expect(page.locator('[data-part="Roof"]')).toHaveClass(/off/);
});

for (const mode of ["Realistic", "Technical"])
  test(`saves a ${mode.toLowerCase()} picture in the chosen size, clear if asked`, async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: mode, exact: true }).click();
    await page.getByRole("button", { name: "Picture" }).click();
    await page.locator(".modal select").first().selectOption({ label: "Own size" });
    await page.getByRole("dialog").getByLabel("Width").fill("20");
    await expect(page.getByRole("button", { name: "Save PNG" })).toBeDisabled();
    await page.getByRole("dialog").getByLabel("Width").fill("800");
    await page.getByRole("dialog").getByLabel("Height").fill("600");
    await page.getByLabel(/Transparent/).check();
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save PNG" }).click()]);
    expect(file.suggestedFilename()).toBe(`my-train-${mode.toLowerCase()}.png`);
    const png = await readFile(await file.path());
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([800, 600]);
    const alpha = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const c = Object.assign(document.createElement("canvas"), { width: 800, height: 600 });
      const ctx = c.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      const px = ctx.getImageData(0, 0, 800, 600).data;
      let [clear, solid] = [0, 0];
      for (let i = 3; i < px.length; i += 4) { if (px[i] === 0) clear++; if (px[i] === 255) solid++; }
      return { corner: px[3], clear: clear / 480_000, solid: solid / 480_000 };
    }, png.toString("base64"));
    expect(alpha.corner).toBe(0);
    expect(alpha.clear).toBeGreaterThan(0.2);
    expect(alpha.solid).toBeGreaterThan(0.1);
    await page.keyboard.press("Escape");
    await ready(page);
    await expectPicture(page, 40);
  });

test("makes a path traced picture, and can stop early", async ({ page }) => {
  test.setTimeout(180_000);
  await open(page);
  await page.getByRole("button", { name: "Picture" }).click();
  await page.locator(".modal select").first().selectOption({ label: "Own size" });
  await page.getByRole("dialog").getByLabel("Width").fill("320");
  await page.getByRole("dialog").getByLabel("Height").fill("240");
  await page.getByLabel(/Path traced/).check();
  const download = page.waitForEvent("download", { timeout: 150_000 });
  await page.getByRole("button", { name: "Save PNG" }).click();
  await expect(page.locator(".modal progress")).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: "Good enough, save now" }).click();
  const png = await readFile(await (await download).path());
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([320, 240]);
  // A black or empty picture would pack much smaller.
  expect(png.length).toBeGreaterThan(40_000);
  await expect(page.locator(".trace-host canvas")).toHaveCount(0);
});
