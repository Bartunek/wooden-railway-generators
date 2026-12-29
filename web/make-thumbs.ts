/**
 * Draws the catalogue pictures (web/thumbs/<preset>.png) with the app itself: `npm run thumbs`, after a change to the
 * shapes or presets. Needs SolidCraft and `npm run build`.
 */
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { ALL_PRESETS } from "../shared/catalog.ts";
import { serializeConsist, specFromPreset } from "../shared/spec.ts";

const PORT = 5188;
const root = join(import.meta.dirname, "..");
const out = join(import.meta.dirname, "thumbs");
await mkdir(out, { recursive: true });
const server = spawn(process.execPath, ["server/index.ts"], { cwd: root, env: { ...process.env, PORT: String(PORT), TRAIN_CACHE: join(root, ".cache/thumbs") }, stdio: "inherit" });
const browser = await chromium.launch({ channel: "chromium", args: ["--enable-gpu", "--ignore-gpu-blocklist", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])] });
try {
  const url = `http://127.0.0.1:${PORT}/`;
  while (!(await fetch(`${url}api/health`).then((r) => r.ok, () => false))) await new Promise((r) => setTimeout(r, 200));
  // A train holds at most 20 vehicles.
  for (let i = 0; i < ALL_PRESETS.length; i += 15) {
    const presets = ALL_PRESETS.slice(i, i + 15).map((p) => p.preset.id);
    const page = await browser.newPage();
    await page.addInitScript((text) => localStorage.setItem("train-generator.train", text), serializeConsist({ version: 1, name: "Pictures", vehicles: presets.map(specFromPreset) }));
    await page.goto(url);
    const images = page.locator(".wagon-button img");
    while ((await images.count()) < presets.length) await page.waitForTimeout(300);
    for (const [k, id] of presets.entries()) {
      const src = (await images.nth(k).getAttribute("src"))!;
      await writeFile(join(out, `${id}.png`), Buffer.from(src.slice(src.indexOf(",") + 1), "base64"));
    }
    await page.close();
  }
  console.log(`${ALL_PRESETS.length} pictures written to web/thumbs.`);
} finally {
  await browser.close();
  server.kill();
}
