/** Starts the local server: `npm run server`. PORT, TRAIN_CACHE and SOLIDCRAFT_CLI can be set in the environment. */
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { BuildService } from "./builds.ts";
import { createApi } from "./http.ts";

const root = join(import.meta.dirname, "..");
const port = Number(process.env["PORT"] ?? 5174);
const service = new BuildService({ cacheDir: process.env["TRAIN_CACHE"] ?? join(root, ".cache") });
const server = createApi({ service, web: join(root, "dist/web") });

server.on("error", (e: NodeJS.ErrnoException) => {
  console.error(e.code === "EADDRINUSE" ? `Port ${port} is in use. Stop the other program, or set PORT to another number.` : e.message);
  service.close();
  process.exit(1);
});
const stop = () => {
  service.close();
  server.close();
  server.closeAllConnections();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("exit", () => service.close());

server.listen(port, "127.0.0.1", () => {
  console.log(`Train generator server: http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  service.start().then(() => service.solidcraft()).then(({ version }) => console.log(`SolidCraft ${version} is ready.`), (e: Error) => console.warn(e.message));
});
