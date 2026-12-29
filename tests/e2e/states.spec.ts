import AxeBuilder from "@axe-core/playwright";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { expect, expectPicture, open, ready, setNumber, test } from "./helpers.ts";
import { NO_CAD_PORT } from "./playwright.config.ts";

test("says so when SolidCraft is missing", async ({ page }) => {
  await page.goto(`http://127.0.0.1:${NO_CAD_PORT}/`);
  await expect(page.getByRole("heading", { name: "SolidCraft was not found" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("SOLIDCRAFT_CLI");
  await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
});

test("notices when the server stops, and goes on when it is back", async ({ page, allowErrors }) => {
  allowErrors.patterns.push(/ERR_CONNECTION_REFUSED|Failed to load resource/);
  const root = join(import.meta.dirname, "../..");
  const start = () => spawn(process.execPath, ["server/index.ts"], { cwd: root, env: { ...process.env, PORT: "5187", TRAIN_CACHE: join(root, ".cache/e2e-stops") }, stdio: "ignore" });
  const gone = (p: ReturnType<typeof start>) => new Promise((resolve) => { p.once("exit", resolve); p.kill(); });
  let server = start();
  try {
    await expect.poll(() => fetch("http://127.0.0.1:5187/api/health").then((r) => r.ok, () => false)).toBe(true);
    await page.goto("http://127.0.0.1:5187/");
    await ready(page);
    await gone(server);
    await setNumber(page, "bodyLength", "74");
    await expect(page.locator(".banner")).toContainText("server stopped");
    await expectPicture(page);
    server = start();
    await expect(page.locator(".banner")).toHaveCount(0);
    await ready(page);
    await page.getByRole("tab", { name: "Parts" }).click();
    await expect(page.locator('[data-part="Chassis"]')).toContainText("94 ×");
    await gone(server);
    await page.reload().catch(() => undefined);
  } finally {
    server.kill();
  }
});

test("a failed build shows why and can be tried again", async ({ page, allowErrors }) => {
  allowErrors.patterns.push(/status of 500/);
  await open(page);
  await page.route("**/api/build", (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":{"code":"failed","message":"The roof could not be rounded."}}' }), { times: 1 });
  await setNumber(page, "height", "47");
  await expect(page.locator(".stage-error")).toContainText("The roof could not be rounded.");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".stage-error")).toHaveCount(0);
  await ready(page);
});

test("nothing is loaded from another computer", async ({ page }) => {
  const foreign: string[] = [];
  page.on("request", (r) => { if (!/^(http:\/\/127\.0\.0\.1:|data:|blob:)/.test(r.url())) foreign.push(r.url()); });
  await open(page);
  await page.getByRole("button", { name: "Technical", exact: true }).click();
  expect(foreign).toEqual([]);
});

for (const [width, height] of [[1440, 900], [1920, 1080], [1024, 768]] as const)
  test(`fits ${width} by ${height} and passes the accessibility check`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);
    const axe = async (where: string) => {
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(" ")).slice(0, 4).join(" | ")}`)).toEqual([]);
    };
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await axe("customise");
    if (width === 1024) {
      await page.getByRole("button", { name: "Vehicles", exact: true }).click();
      await axe("catalogue");
      await page.locator('[data-add="boxcar-orchard"]').click();
      await expect(page.locator(".scrim")).toHaveCount(0);
    } else await page.locator('[data-add="boxcar-orchard"]').click();
    await setNumber(page, "wheelWidth", "5");
    await page.getByRole("button", { name: "Technical", exact: true }).click();
    await page.getByRole("tab", { name: "Fit" }).click();
    for (const s of await page.locator(".hints > summary").all()) if ((await s.locator("..").getAttribute("open")) === null) await s.click();
    await axe("fit");
    await page.getByRole("tab", { name: "Parts" }).click();
    await ready(page);
    await axe("parts");
    await page.getByRole("button", { name: "Export" }).click();
    await axe("export");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Picture" }).click();
    await axe("picture");
  });

test("works with the keyboard alone", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: "Customise" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Fit" })).toBeFocused();
  await expect(page.getByRole("tab", { name: "Fit" })).toHaveAttribute("aria-selected", "true");
  const exportButton = page.getByRole("button", { name: "Export" });
  await exportButton.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(exportButton).toBeFocused();
});
