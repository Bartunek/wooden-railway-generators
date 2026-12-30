/**
 * Draws the catalogue pictures (web/thumbs/<preset>.png) with the app itself: `npm run thumbs`, after a change to the
 * shapes or presets. It builds the app first. Needs SolidCraft.
 */
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { build } from "vite";
import { ALL_PRESETS } from "../shared/catalog.ts";
import { serializeLayout, specFromPreset } from "../shared/spec.ts";

const PORT = 5198;
const root = join(import.meta.dirname, "..");
const out = join(import.meta.dirname, "thumbs");
await mkdir(out, { recursive: true });
await build({ configFile: join(import.meta.dirname, "vite.config.ts"), logLevel: "warn" });
const server = spawn(process.execPath, ["server/index.ts"], { cwd: root, env: { ...process.env, PORT: String(PORT), TRACK_CACHE: join(root, ".cache/thumbs") }, stdio: "inherit" });
const browser = await chromium.launch({ channel: "chromium", args: ["--enable-gpu", "--ignore-gpu-blocklist", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])] });
try {
  const url = `http://127.0.0.1:${PORT}/`;
  const until = async (what: string, seconds: number, ready: () => Promise<boolean>) => {
    for (const end = Date.now() + seconds * 1000; !(await ready()); await new Promise((r) => setTimeout(r, 300)))
      if (Date.now() > end) throw new Error(`Gave up after ${seconds} seconds: ${what}.`);
  };
  await until("the local server did not start", 30, () => fetch(`${url}api/health`).then((r) => r.ok, () => false));
  const health = (await (await fetch(`${url}api/health`)).json()) as { solidcraft: { found: boolean }; message?: string };
  if (!health.solidcraft.found) throw new Error(health.message ?? "SolidCraft was not found.");
  // A layout holds at most 40 pieces.
  for (let i = 0; i < ALL_PRESETS.length; i += 15) {
    const presets = ALL_PRESETS.slice(i, i + 15).map((p) => p.preset.id);
    const page = await browser.newPage();
    await page.addInitScript((text) => localStorage.setItem("track-generator.layout", text), serializeLayout({ version: 1, name: "Pictures", pieces: presets.map((id) => ({ spec: specFromPreset(id), at: null })) }));
    await page.goto(url);
    const images = page.locator(".piece-button img");
    await until("not all pieces could be drawn", 300, async () => (await images.count()) >= presets.length);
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
