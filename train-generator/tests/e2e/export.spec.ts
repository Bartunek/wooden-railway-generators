import { readFile } from "node:fs/promises";
import { expect, open, setNumber, test } from "./helpers.ts";

const TARGETS = ["print-3mf", "print-stl", "step", "cnc-profiles", "cnc-layers", "cnc-lathe", "blender", "solidcraft", "glb"];

test("the dialog lists every format, 3D printing first", async ({ page, request }) => {
  const list = (await (await request.get("/api/exports")).json()) as { target: string; label: string }[];
  expect(list.map((t) => t.target).sort()).toEqual([...TARGETS].sort());
  await open(page);
  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.locator(".format")).toHaveCount(TARGETS.length + 1);
  await expect(page.locator(".export-list h3").first()).toContainText("3D printing");
  await expect(page.locator(".export-detail h3")).toHaveText(list.find((t) => t.target.startsWith("print"))!.label);
});

for (const whole of [false, true])
  test(`every format downloads for ${whole ? "a train" : "one vehicle"}`, async ({ page, request }) => {
    test.setTimeout(240_000);
    const list = (await (await request.get("/api/exports")).json()) as { label: string; extension: string }[];
    await open(page);
    if (whole) await page.locator('[data-add="boxcar-orchard"]').click();
    await page.getByRole("button", { name: "Export" }).click();
    for (const { label, extension } of list) {
      await page.locator(".format", { has: page.getByText(label, { exact: true }) }).click();
      await expect(page.locator(".export-detail h3")).toHaveText(label);
      const [file] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), page.locator(".export-detail footer .button").click()]);
      await expect(page.getByTestId("export-done")).toContainText(file.suggestedFilename());
      const want = whole ? "zip" : extension.replace(".", "");
      expect(file.suggestedFilename(), label).toMatch(new RegExp(`\\.${want}$`));
      const data = await readFile(await file.path());
      expect(data.length, label).toBeGreaterThan(500);
      const start = data.subarray(0, 12).toString("latin1");
      if (["zip", "3mf"].includes(want)) expect(start.slice(0, 2)).toBe("PK");
      if (want === "glb") expect(start.slice(0, 4)).toBe("glTF");
      if (want === "step") expect(start).toBe("ISO-10303-21");
    }
  });

test("STEP is also offered for 3D milling", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Export" }).click();
  await page.locator(".export-list section", { hasText: "CNC" }).getByText("3D milling (STEP)").click();
  await expect(page.locator(".export-detail h3")).toHaveText("3D milling (STEP)");
  await expect(page.locator(".format.on")).toHaveCount(1);
  const [file] = await Promise.all([page.waitForEvent("download"), page.locator(".export-detail footer .button").click()]);
  expect(file.suggestedFilename()).toMatch(/\.step$/);
});

test("wrong settings, impossible vehicles and server errors are explained", async ({ page, allowErrors }) => {
  await open(page);
  await page.getByRole("button", { name: "Export" }).click();
  const width = page.getByLabel(/Bed width/);
  const go = page.locator(".export-detail footer .button");
  await width.fill("0");
  await expect(go).toBeDisabled();
  await width.fill("220");
  await expect(go).toBeEnabled();
  allowErrors.patterns.push(/status of 500/);
  await page.route("**/api/export", (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":{"code":"failed","message":"SolidCraft stopped while exporting."}}' }), { times: 1 });
  await go.click();
  await expect(page.locator(".export-detail [role=alert]")).toContainText("SolidCraft stopped while exporting.");
  await page.keyboard.press("Escape");
  await setNumber(page, "wheelbase", "60");
  await page.getByRole("button", { name: "Export" }).click();
  await expect(go).toBeDisabled();
  await expect(page.locator(".export-detail")).toContainText("cannot be exported yet");
});
