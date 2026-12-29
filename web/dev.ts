/** `npm run dev`: the API server and Vite together. Ctrl+C stops both. Set API=stub for the development stand-in. */
import { spawn } from "node:child_process";
import { join } from "node:path";
import { createServer } from "vite";

const root = join(import.meta.dirname, "..");
const entry = process.env["API"] === "stub" ? "tests/e2e/stub-server.ts" : "server/index.ts";
const api = spawn(process.execPath, ["--watch", entry], { cwd: root, stdio: "inherit" });
const vite = await createServer({ configFile: join(import.meta.dirname, "vite.config.ts") });
await vite.listen();
vite.printUrls();

const stop = async () => {
  api.kill();
  await vite.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
