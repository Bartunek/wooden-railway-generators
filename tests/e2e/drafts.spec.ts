import { readFile } from "node:fs/promises";
import { specFromPreset } from "../../shared/spec.ts";
import { expect, names, open, ready, saved, setNumber, test } from "./helpers.ts";

test("an impossible vehicle and an empty name survive a reload, with everything added after", async ({ page }) => {
  await open(page);
  await setNumber(page, "wheelDiameter", "24");
  await expect(page.locator("[data-verdict]")).toHaveAttribute("data-verdict", "impossible");
  await page.locator('[data-add="boxcar-orchard"]').click();
  await page.getByLabel("Name", { exact: true }).fill("");
  await page.getByLabel("Train name").fill("Draft");
  // At once: the last edit must not get lost.
  await page.reload();
  await ready(page);
  await expect(page.getByLabel("Train name")).toHaveValue("Draft");
  expect(await names(page)).toEqual(["Fern", "No name"]);
  await page.locator('[data-vehicle="0"]').click();
  await expect(page.locator("[data-verdict]")).toHaveAttribute("data-verdict", "impossible");
  await expect(page.locator("#param-deckHeight .note.bad")).toBeVisible();
});

test("saves a draft and opens it again, with its problems", async ({ page }) => {
  await open(page);
  await setNumber(page, "wheelDiameter", "24");
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save", exact: true }).click()]);
  await expect(page.locator(".notice")).toContainText("as a draft");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("button", { name: "Start new" }).click();
  await expect(page.locator("[data-verdict]")).toHaveAttribute("data-verdict", "fits");
  await page.getByTestId("file").setInputFiles({ name: "d.json", mimeType: "application/json", buffer: await readFile(await file.path()) });
  await expect(page.locator(".notice")).toContainText("Vehicle 1: ");
  await expect(page.locator("[data-verdict]")).toHaveAttribute("data-verdict", "impossible");
  // A number written as text is named as such.
  const fern = specFromPreset("steam-fern");
  await page.getByTestId("file").setInputFiles({ name: "t.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ version: 1, name: "T", vehicles: [{ ...fern, params: { ...fern.params, wheelbase: "34" } }] })) });
  await expect(page.locator(".notice.error")).toContainText("Wheelbase is stored as text");
});

test("a vehicle without a name is still built, and says what is missing", async ({ page }) => {
  await open(page);
  await page.getByLabel("Name", { exact: true }).fill("");
  await expect(page.locator("#name-missing")).toContainText("Give this vehicle a name");
  await expect(page.locator("[data-verdict]")).toHaveAttribute("data-verdict", "fits");
  await setNumber(page, "bodyLength", "80");
  await ready(page);
  await page.getByRole("tab", { name: "Parts" }).click();
  await expect(page.locator('[data-part="Chassis"]')).toContainText("100 ×");
  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.locator(".export-detail")).toContainText("has no name");
});

test("two tabs do not overwrite each other", async ({ page, context }) => {
  await open(page);
  const other = await context.newPage();
  await open(other);
  await other.getByLabel("Train name").fill("From the other tab");
  const bar = page.locator(".banner", { hasText: "another tab" });
  await expect(bar).toBeVisible();
  await page.getByLabel("Train name").fill("From this tab");
  await page.waitForTimeout(700);
  expect((await saved(page))?.name).toBe("From the other tab");
  await bar.getByRole("button", { name: "Keep this one" }).click();
  await expect(bar).toHaveCount(0);
  expect((await saved(page))?.name).toBe("From this tab");
  const back = other.locator(".banner", { hasText: "another tab" });
  await back.getByRole("button", { name: "Use the other tab's train" }).click();
  await expect(other.getByLabel("Train name")).toHaveValue("From this tab");
  await expect(back).toHaveCount(0);
  await expect(bar).toHaveCount(0);
});
