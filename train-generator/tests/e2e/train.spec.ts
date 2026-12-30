import { readFile } from "node:fs/promises";
import { expect, expectPicture, names, open, ready, saved, setNumber, test } from "./helpers.ts";

test("composes a train and shows it on every track", async ({ page }) => {
  await open(page);
  await page.locator('[data-add="boxcar-orchard"]').click();
  await page.locator('[data-add="tanker-milk-run"]').click();
  await ready(page);
  expect(await names(page)).toEqual(["Fern", "Orchard", "Milk Run"]);
  await expect(page.locator(".train-length")).toContainText("271 mm");
  for (const track of ["Small curve", "Large curve", "Straight"]) {
    await page.getByRole("button", { name: track, exact: true }).click();
    await expectPicture(page);
  }
  await page.getByRole("button", { name: "Move forward in the train" }).click();
  expect(await names(page)).toEqual(["Fern", "Milk Run", "Orchard"]);
  await page.locator('[data-vehicle="0"]').dragTo(page.locator('[data-vehicle="2"]'));
  expect(await names(page)).toEqual(["Milk Run", "Orchard", "Fern"]);
  await page.locator('[data-vehicle="1"]').click();
  await page.getByRole("button", { name: "Duplicate" }).click();
  expect(await names(page)).toEqual(["Milk Run", "Orchard", "Orchard", "Fern"]);
  await page.getByRole("button", { name: "Remove from the train" }).click();
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  expect(await names(page)).toHaveLength(4);
});

test("vehicles can be added faster than they are built", async ({ page }) => {
  await page.goto("/");
  await page.locator('[data-preset="hopper-colliery"]').click();
  await page.locator('[data-add="tender-old-copper"]').click();
  await page.locator('[data-add="gondola-barrel"]').click();
  await page.getByRole("button", { name: "Small curve", exact: true }).click();
  await ready(page);
  await expect(page.locator(".wagon-button img")).toHaveCount(3);
  await expectPicture(page);
});

test("warns about vehicles that do not couple, and fixes it", async ({ page }) => {
  await open(page);
  await page.locator('[data-add="boxcar-orchard"]').click();
  await setNumber(page, "couplerHeight", "16");
  await expect(page.locator(".joint.is-warn")).toHaveCount(1);
  await page.locator(".joint").click();
  await page.locator('[data-hint="coupling-height:0"] .fix').click();
  await expect(page.locator(".joint.is-warn, .joint.is-bad")).toHaveCount(0);
});

test("saves a file and opens it again, by button and by dropping it", async ({ page }) => {
  await open(page);
  await page.locator('[data-add="boxcar-snowdrop"]').click();
  await page.getByLabel("Train name").fill("Night express");
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save" }).click()]);
  expect(file.suggestedFilename()).toBe("night-express.train.json");
  const path = await file.path();
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("button", { name: "Start new" }).click();
  expect(await names(page)).toEqual(["Fern"]);
  await page.getByTestId("file").setInputFiles({ name: "a.json", mimeType: "application/json", buffer: await readFile(path) });
  await expect(page.getByLabel("Train name")).toHaveValue("Night express");
  expect(await names(page)).toEqual(["Fern", "Snowdrop"]);
  await page.keyboard.press("Control+z");
  await expect(page.getByLabel("Train name")).toHaveValue("My train");

  const text = await readFile(path, "utf8");
  const drop = (content: string) => page.evaluate((body) => {
    const data = new DataTransfer();
    data.items.add(new File([body], "b.train.json", { type: "application/json" }));
    for (const type of ["dragenter", "dragover", "drop"]) document.body.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
  }, content);
  await drop(text);
  await expect(page.getByLabel("Train name")).toHaveValue("Night express");

  await drop('{"version":1,"name":"x","vehicles":[{"archetype":"rocket"}]}');
  await expect(page.locator(".notice.error")).toContainText("could not be opened");
  await expect(page.locator(".notice.error")).toContainText('Unknown vehicle type "rocket"');
  await drop("not json");
  await expect(page.locator(".notice.error")).toContainText("not valid JSON");
  expect(await names(page)).toEqual(["Fern", "Snowdrop"]);
  await ready(page);
});

test("keeps the train when the page is loaded again, and survives a broken store", async ({ page }) => {
  await open(page);
  await page.locator('[data-add="tanker-sunflower"]').click();
  await setNumber(page, "bodyLength", "72");
  await expect.poll(async () => (await saved(page))?.vehicles[1]?.params["bodyLength"]).toBe(72);
  await page.reload();
  await ready(page);
  expect(await names(page)).toEqual(["Fern", "Sunflower Oil"]);
  await page.evaluate(() => { localStorage.setItem("train-generator.train", "{broken"); localStorage.setItem("train-generator.view", "[]"); });
  await page.reload();
  await ready(page);
  expect(await names(page)).toEqual(["Fern"]);
});

test("holds at most 20 vehicles", async ({ page }) => {
  await open(page);
  const duplicate = page.getByRole("button", { name: "Duplicate" });
  for (let i = 1; i < 20; i++) await duplicate.click();
  await expect(duplicate).toBeDisabled();
  await expect(page.locator('[data-add="boxcar-orchard"]')).toBeDisabled();
  await page.getByRole("button", { name: "Small curve", exact: true }).click();
  await ready(page);
  await expectPicture(page);
});
