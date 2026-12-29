import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { serializeConsist, specFromPreset, type TrainSpec } from "../../shared/spec.ts";
import { expect, names, number, open, ready, saved, setNumber, test } from "./helpers.ts";

const KEY = "train-generator.train";
const fern = specFromPreset("steam-fern");
/** As an older version of the app allowed it. */
const old = serializeConsist({ version: 1, name: "Grandfather's train", vehicles: [{ ...fern, name: "Round one", params: { ...fern.params, edgeRadius: 3 } } as TrainSpec, specFromPreset("boxcar-orchard")] });
const stored = (page: Page) => page.evaluate((key) => localStorage.getItem(key), KEY);
const start = async (page: Page, text: string) => {
  await page.goto("/");
  await page.evaluate(([key, value]) => { localStorage.clear(); localStorage.setItem(key!, value!); }, [KEY, text]);
  await page.reload();
};

test("a stored train with values outside today's limits comes back as it was, and one click repairs it", async ({ page }) => {
  await start(page, old);
  await expect(page.getByLabel("Train name")).toHaveValue("Grandfather's train");
  expect(await names(page)).toEqual(["Round one", "Orchard"]);
  await expect(number(page, "edgeRadius")).toHaveValue("3");
  await expect(page.locator("#param-edgeRadius .note.bad")).toContainText("must be between");
  // An unrelated edit does not lose it.
  await page.getByLabel("Train name").fill("Still here");
  await expect.poll(async () => (await saved(page))?.name).toBe("Still here");
  expect((await saved(page))!.vehicles[0]!.params["edgeRadius"]).toBe(3);
  await page.getByRole("button", { name: "Bring it into range" }).click();
  await expect(page.locator(".notice")).toContainText("Vehicle 1: Edge rounding from 3 to");
  await expect(page.locator("[data-verdict]")).not.toHaveAttribute("data-verdict", "impossible");
  await page.locator(".notice").getByRole("button", { name: "Undo" }).click();
  await expect(number(page, "edgeRadius")).toHaveValue("3");
  await page.getByRole("button", { name: "Bring it into range" }).click();
  await ready(page);
});

test("an opened file is treated the same way, also with keys this version does not know", async ({ page }) => {
  await open(page);
  const file = JSON.parse(old) as { vehicles: { params: Record<string, number> }[] };
  file.vehicles[1]!.params["whistleHeight"] = 4;
  delete file.vehicles[1]!.params["doorWidth"];
  await page.getByTestId("file").setInputFiles({ name: "old.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
  await expect(page.getByLabel("Train name")).toHaveValue("Grandfather's train");
  await expect(page.locator(".notice")).toContainText("whistleHeight");
  await expect(page.locator(".notice")).toContainText("Door width was missing");
  await expect(page.getByTestId("strays")).toBeVisible();
});

test("a stored train that cannot be read is kept, and can be downloaded", async ({ page }) => {
  const broken = '{"version":7,"name":"From the future","carriages":[]}';
  await start(page, broken);
  const bar = page.getByTestId("rescued");
  await expect(bar).toContainText("could not be read");
  await setNumber(page, "bodyLength", "72");
  await expect.poll(async () => (await saved(page))?.vehicles?.[0]?.params["bodyLength"]).toBe(72);
  await page.reload();
  await expect(bar).toContainText("could not be read");
  const [file] = await Promise.all([page.waitForEvent("download"), bar.getByRole("button", { name: "Download the original" }).click()]);
  expect(await readFile(await file.path(), "utf8")).toBe(broken);
  await bar.getByRole("button", { name: "Delete the original" }).click();
  await expect(bar).toHaveCount(0);
  await page.reload();
  await ready(page);
  await expect(bar).toHaveCount(0);
});

test("nothing is written over an unreadable train while there is no room for a copy", async ({ page }) => {
  await page.goto("/");
  await page.evaluate((key) => { localStorage.clear(); localStorage.setItem(key, "{broken"); }, KEY);
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) { if (k.includes("unreadable")) throw new DOMException("full", "QuotaExceededError"); set.call(this, k, v); };
  });
  await page.reload();
  await ready(page);
  await setNumber(page, "bodyLength", "72");
  await page.waitForTimeout(700);
  expect(await stored(page)).toBe("{broken");
  await expect(page.getByTestId("rescued")).toContainText("nothing is saved until you download it");
});
