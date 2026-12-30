/** The server of the public web site on Netlify. The local app starts in server/index.ts instead. */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { type Config, onShutdown } from "@netlify/server";
import { BuildService } from "../../server/builds.ts";
import { createApi } from "../../server/http.ts";
import { Patience } from "../../server/patience.ts";
import { useOwnTempFolder } from "../../server/temp.ts";

useOwnTempFolder();
process.env["EXPORT_SCRIPTS"] = join(import.meta.dirname, "../../server/exports");
const folder = join(import.meta.dirname, "../solidcraft");
const cli = existsSync(folder) ? readdirSync(folder, { recursive: true, encoding: "utf8" }).find((name) => /(^|\/)solidcraft-cli$/.test(name)) : undefined;
if (cli) process.env["SOLIDCRAFT_CLI"] = join(folder, cli);
else console.error(`SolidCraft is missing from ${folder}`);

// The smallest instance has 1 GB of memory and 512 MB of disk; one SolidCraft takes about 320 MB.
const service = new BuildService({ cacheDir: join(process.env["TMPDIR"]!, "cache"), cacheBytes: 200e6, sessions: 1 });
service.start().catch((e: Error) => console.error(e.message));
onShutdown(() => service.close());

export default createApi({ service, hosted: true, patience: new Patience() });

export const config: Config = {
  path: "/api/*",
  region: "fra",
  includedFiles: ["../solidcraft/**", "../../server/exports/*.py"],
};
