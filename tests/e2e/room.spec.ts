import type { Page } from "@playwright/test";
import { expect, names, open, ready, setNumber, test } from "./helpers.ts";

/** Share of the drawn dimensions that lies under a button or in the outermost pixels. */
const covered = (page: Page) => page.evaluate(() => {
  const c = document.querySelector<HTMLCanvasElement>("canvas.overlay")!;
  const at = c.getBoundingClientRect();
  const px = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  const k = c.width / at.width;
  const boxes = [...document.querySelectorAll(".stage-top > *, .stage-views, .stage-tools > *, .title-block")].map((e) => e.getBoundingClientRect()).map((r) => [(r.left - at.left) * k, (r.top - at.top) * k, (r.right - at.left) * k, (r.bottom - at.top) * k] as const);
  let [all, hidden] = [0, 0];
  for (let i = 3; i < px.length; i += 4) {
    if (px[i] === 0) continue;
    const [x, y] = [((i - 3) / 4) % c.width, Math.floor((i - 3) / 4 / c.width)];
    all++;
    if (x < 2 || y < 2 || x > c.width - 3 || y > c.height - 3 || boxes.some((b) => x >= b[0] && x < b[2] && y >= b[1] && y < b[3])) hidden++;
  }
  return { all, hidden };
});

for (const [width, height] of [[1440, 900], [1280, 720], [1024, 768], [390, 844]] as const)
  test(`the drawing keeps clear of the buttons at ${width} by ${height}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    await open(page);
    const technical = page.getByRole("button", { name: "Technical", exact: true });
    const realistic = page.getByRole("button", { name: "Realistic", exact: true });
    const look = (name: string) => page.getByRole("group", { name: "Look from" }).getByRole("button", { name });
    const clear = async (what: string) => {
      await page.waitForTimeout(700);
      const { all, hidden } = await covered(page);
      expect(all, what).toBeGreaterThan(500);
      expect(hidden, `${what}: ${hidden} of ${all}`).toBe(0);
    };
    await technical.click();
    await clear("as opened");
    for (const name of ["Iso", "Front", "Side", "Top"]) {
      // From the other view, which keeps its camera, and straight on.
      await realistic.click();
      await look(name).click();
      await page.waitForTimeout(600);
      await technical.click();
      await expect(look(name)).toHaveAttribute("aria-pressed", "true");
      await clear(`${name}, after Realistic`);
      await look(name).click();
      await clear(name);
    }
    await page.getByLabel("Track and tunnel").check();
    for (const name of ["Front", "Side"]) {
      await look(name).click();
      await clear(`${name} with tunnel`);
    }
  });

const LONG = "W".repeat(60);
for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]] as const)
  test(`a long name without spaces breaks nothing at ${width} by ${height}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    await open(page);
    /** Nothing that holds the name may be wider than the place it is in. */
    const tidy = async (where: string) => {
      const wrong = await page.evaluate((name) => {
        const out: string[] = [];
        if (document.documentElement.scrollWidth > innerWidth) out.push(`page is ${document.documentElement.scrollWidth} wide`);
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const text = walker.currentNode;
          if (!text.nodeValue?.toLowerCase().includes(name)) continue;
          const range = document.createRange();
          range.selectNodeContents(text);
          const r = range.getBoundingClientRect();
          // Cut off with dots on purpose, or inside every box around it.
          let box = text.parentElement!;
          if (getComputedStyle(box).textOverflow === "ellipsis") continue;
          for (; box !== document.body; box = box.parentElement!) {
            const b = box.getBoundingClientRect();
            if (r.right > b.right + 1 || r.left < b.left - 1) { out.push(`${text.nodeValue.slice(0, 20)} leaves ${box.className || box.tagName}`); break; }
          }
          if (r.right > innerWidth) out.push("text leaves the page");
        }
        for (const e of document.querySelectorAll(".tab-panel, .modal-inner, .export-detail, .notice")) if (e.scrollWidth > e.clientWidth + 1) out.push(`${e.className} scrolls sideways`);
        return out;
      }, LONG.toLowerCase());
      expect(wrong, where).toEqual([]);
    };
    if (width < 1240) await page.getByRole("button", { name: "Vehicles", exact: true }).click();
    await page.locator('[data-add="boxcar-orchard"]').click();
    await page.getByLabel("Name", { exact: true }).fill(LONG);
    await page.getByLabel("Train name").fill(LONG);
    await ready(page);
    await tidy("customise");
    await page.getByRole("tab", { name: "Fit" }).click();
    await tidy("fit");
    await page.getByRole("tab", { name: "Parts" }).click();
    await tidy("parts");
    await page.getByRole("button", { name: "This vehicle", exact: true }).click();
    await page.getByRole("button", { name: "Technical", exact: true }).click();
    await tidy("title block");
    await page.getByRole("button", { name: "Export" }).click();
    await tidy("export");
    await page.getByLabel(/^Only/).check();
    await page.locator(".export-detail footer .button").click();
    await expect(page.getByTestId("export-done")).toBeVisible({ timeout: 60_000 });
    await tidy("exported file");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Picture" }).click();
    await page.getByRole("button", { name: "Save PNG" }).click();
    await expect(page.getByTestId("picture-done")).toBeVisible();
    await tidy("picture");
    await page.keyboard.press("Escape");
    await page.getByRole("tab", { name: "Customise" }).click();
    await setNumber(page, "wheelDiameter", "24");
    await page.getByRole("button", { name: "Export" }).click();
    await tidy("export of an impossible vehicle");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator(".notice")).toContainText("draft");
    await tidy("saved draft");
    await page.getByRole("button", { name: "Remove from the train" }).click();
    await tidy("removed");
    expect(await names(page)).toEqual(["Fern"]);
  });
