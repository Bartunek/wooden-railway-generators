import { expect, number, open, ready, setNumber, test } from "./helpers.ts";

test("a slider catches on the standard value, and Alt lets go of it", async ({ page }) => {
  await open(page);
  const slider = page.locator("#param-bodyWidth input[type=range]");
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  const x = (v: number) => box.x + 9 + ((v - 30) / 18) * (box.width - 18);
  const y = box.y + box.height / 2;
  await page.mouse.move(x(36), y);
  await page.mouse.down();
  await page.mouse.move(x(40), y, { steps: 6 });
  await expect(number(page, "bodyWidth")).toHaveValue("40");
  await page.mouse.move(x(34.4), y, { steps: 6 });
  await expect(number(page, "bodyWidth")).toHaveValue("34");
  await expect(page.locator("#param-bodyWidth .state")).toHaveText("Standard");
  await page.keyboard.down("Alt");
  await page.mouse.move(x(34.6), y, { steps: 3 });
  await expect(number(page, "bodyWidth")).toHaveValue("34.5");
  await page.keyboard.up("Alt");
  await page.mouse.up();
  await ready(page);
  // The whole drag is one step.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(number(page, "bodyWidth")).toHaveValue("36");
  await page.keyboard.press("Control+y");
  await expect(number(page, "bodyWidth")).toHaveValue("34.5");
});

test("the keyboard moves a slider step by step, also past a standard value", async ({ page }) => {
  await open(page);
  const slider = page.locator("#param-bodyWidth input[type=range]");
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(number(page, "bodyWidth")).toHaveValue("37");
  await page.keyboard.press("PageDown");
  await expect(number(page, "bodyWidth")).toHaveValue("32");
  await page.keyboard.press("Home");
  await expect(number(page, "bodyWidth")).toHaveValue("30");
});

test("a hint offers a fix that settles it", async ({ page }) => {
  await open(page);
  await setNumber(page, "wheelWidth", "5");
  await expect(page.locator("[data-verdict]")).not.toHaveAttribute("data-verdict", "fits");
  const note = page.locator("#param-wheelWidth .note");
  await expect(note).toBeVisible();
  await note.getByRole("button", { name: /^Use / }).click();
  await expect(number(page, "wheelWidth")).toHaveValue("3.5");
  await expect(page.locator("[data-verdict]")).toHaveAttribute("data-verdict", "fits");
  // The same from the fit panel.
  await setNumber(page, "wheelWidth", "5");
  await page.getByRole("tab", { name: "Fit" }).click();
  await page.locator('[data-hint="groove-fit"] .fix').click();
  await expect(page.locator("[data-verdict]")).toHaveAttribute("data-verdict", "fits");
});

test("impossible and out-of-range values explain themselves and keep the model", async ({ page }) => {
  await open(page);
  let builds = 0;
  page.on("request", (r) => { if (r.url().endsWith("/api/build")) builds++; });
  await setNumber(page, "wheelbase", "999");
  await expect(page.locator("#param-wheelbase [role=alert]")).toContainText("must be between 22 and 120 mm");
  await number(page, "wheelbase").press("Escape");
  await expect(number(page, "wheelbase")).toHaveValue("34");
  await number(page, "wheelbase").fill("long");
  await number(page, "wheelbase").press("Enter");
  await expect(page.locator("#param-wheelbase [role=alert]")).toContainText("Type a number");
  await setNumber(page, "wheelbase", "60");
  await expect(page.locator("[data-verdict]")).toHaveAttribute("data-verdict", "impossible");
  await expect(page.locator(".status-bad")).toContainText("last good model");
  await ready(page);
  await page.waitForTimeout(500);
  expect(builds).toBe(0);
  await page.locator("#param-wheelbase .fix").click();
  await expect(page.locator(".status-bad")).toHaveCount(0);
  await ready(page);
  expect(builds).toBe(1);
});

test("colours change at once, without a new build", async ({ page }) => {
  await open(page);
  const strip = page.locator(".wagon-button img");
  await expect(strip).toHaveCount(1);
  const before = await strip.getAttribute("src");
  let builds = 0;
  page.on("request", (r) => { if (r.url().endsWith("/api/build")) builds++; });
  await page.getByRole("button", { name: "Boiler", exact: true }).click();
  await page.getByRole("button", { name: "Signal red" }).click();
  await expect(strip).not.toHaveAttribute("src", before!);
  await page.getByRole("button", { name: "Plain beech" }).click();
  await page.waitForTimeout(600);
  expect(builds).toBe(0);
});

test("advanced settings unfold, options work, and a value goes back to its start", async ({ page }) => {
  await open(page);
  await expect(page.locator("#param-gauge")).toHaveCount(0);
  await page.locator("details", { hasText: "Running gear" }).getByRole("button", { name: /advanced settings/ }).click();
  await expect(page.locator("#param-gauge")).toBeVisible();
  await page.locator("#param-wheelStyle select").selectOption("spoked");
  await page.locator("#param-cabWindows input").uncheck();
  await page.getByRole("button", { name: "More: Domes" }).click();
  await ready(page);
  await setNumber(page, "bodyLength", "80,5");
  await expect(number(page, "bodyLength")).toHaveValue("80.5");
  await page.getByRole("button", { name: "Reset Body length to 71" }).click();
  await expect(number(page, "bodyLength")).toHaveValue("71");
});

test("the magnet height is called a guess until it is measured", async ({ page }) => {
  await open(page);
  await expect(page.locator(".verdict")).toContainText("Magnet height is still a guess");
  await page.locator(".verdict").click();
  const box = page.getByRole("region", { name: "Measure the magnet height first" });
  await expect(box).toContainText("12.5 to 19 mm above the groove floor");
  await expect(box.getByRole("link").first()).toHaveAttribute("href", /^https/);
  await box.getByRole("textbox", { name: "Lower edge" }).fill("9");
  await box.getByRole("textbox", { name: "Upper edge" }).fill("8");
  await expect(box.getByRole("alert")).toContainText("must be higher");
  await box.getByRole("textbox", { name: "Upper edge" }).fill("19,4");
  await box.getByRole("button", { name: "Use 14.2 mm" }).click();
  await expect(page.locator(".verdict")).not.toContainText("guess");
  await page.getByRole("tab", { name: "Customise" }).click();
  await expect(number(page, "couplerHeight")).toHaveValue("14.2");
});
