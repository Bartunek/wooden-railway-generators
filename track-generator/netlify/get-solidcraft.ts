/** Fetches SolidCraft for Linux while Netlify builds the site. Only this exact release is accepted. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const VERSION = "0.77.0";
const SHA256 = "a08192e8cc7cf81939b4c66b193b2ed805a3ddeda1e28fc08987d38a5ba4c0f8";

const folder = join(import.meta.dirname, "solidcraft");
const response = await fetch(`https://github.com/tangency-labs/solidcraft/releases/download/v${VERSION}/solidcraft-cli-${VERSION}-linux-x86_64.tar.gz`);
if (!response.ok) throw new Error(`SolidCraft could not be downloaded: ${response.status}`);
const data = Buffer.from(await response.arrayBuffer());
if (createHash("sha256").update(data).digest("hex") !== SHA256) throw new Error("The SolidCraft download is not the expected file.");
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
const archive = join(folder, "solidcraft.tar.gz");
writeFileSync(archive, data);
execFileSync("tar", ["-xzf", archive, "-C", folder]);
rmSync(archive);
console.log(execFileSync("find", [folder, "-type", "f", "-size", "+100k", "-printf", "%s %m %P\\n"]).toString());
