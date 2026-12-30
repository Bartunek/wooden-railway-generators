import { join } from "node:path";
import { defineConfig } from "@playwright/test";

const root = join(import.meta.dirname, "../..");
export const PORT = 5195;
export const NO_CAD_PORT = 5196;

/** Needs `npx playwright install chromium` once. Runs against the built app and the real server with the real SolidCraft. Files run side by side. */
export default defineConfig({
  testDir: import.meta.dirname,
  outputDir: join(root, "test-results"),
  fullyParallel: false,
  workers: 4,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1440, height: 900 },
    channel: "chromium",
    launchOptions: { args: ["--enable-gpu", "--ignore-gpu-blocklist", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])] },
    screenshot: "only-on-failure",
    acceptDownloads: true,
  },
  webServer: [
    { command: "npm run build && node server/index.ts", cwd: root, url: `http://127.0.0.1:${PORT}/api/health`, env: { PORT: String(PORT), TRACK_CACHE: join(root, ".cache/e2e") }, timeout: 120_000, reuseExistingServer: false },
    // A computer without SolidCraft.
    { command: "node server/index.ts", cwd: root, url: `http://127.0.0.1:${NO_CAD_PORT}/api/health`, env: { PORT: String(NO_CAD_PORT), TRACK_CACHE: join(root, ".cache/e2e-none"), SOLIDCRAFT_CLI: join(root, "no-such-program.exe") }, timeout: 60_000, reuseExistingServer: false },
  ],
});
