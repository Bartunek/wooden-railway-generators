/** `npm run dev`: the API server and Vite together. Ctrl+C stops both. */
import { spawn } from "node:child_process";
import { join } from "node:path";
import { createServer } from "vite";

const root = join(import.meta.dirname, "..");

const api = spawn(process.execPath, ["--watch", "server/index.ts"], { cwd: root, stdio: "inherit" });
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
