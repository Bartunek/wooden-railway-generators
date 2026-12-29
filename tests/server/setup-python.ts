/**
 * `npm run setup:python`: installs what the Blender and 3MF tests need into .venv/ in this folder: two Python versions, Blender 4.2 LTS and
 * 5.3 as the official `bpy` packages, and lib3mf. About 1 GB of downloads. Needs uv (https://docs.astral.sh/uv/). Safe to run again.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ENVIRONMENTS, pythonOf, venvs } from "./python.ts";

const uv = (...args: string[]): void => {
  console.log(`uv ${args.join(" ")}`);
  const { status, error } = spawnSync("uv", args, { stdio: "inherit", env: { ...process.env, UV_PYTHON_INSTALL_DIR: join(venvs, "python") } });
  if (error) {
    console.error("uv was not found. Install it first, for example with: winget install astral-sh.uv");
    process.exit(1);
  }
  if (status !== 0) process.exit(status ?? 1);
};

for (const { name, version, packages } of ENVIRONMENTS) {
  if (!existsSync(pythonOf(name))) uv("venv", "--python", version, join(venvs, name));
  uv("pip", "install", "--python", pythonOf(name), ...packages);
}
console.log("Ready. npm run test:server now runs every test.");
