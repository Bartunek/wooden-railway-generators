/** The Python environments of the Blender and 3MF tests. They are optional, so tests without them are skipped, but never silently. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "vitest";

/** TRAIN_VENV names another folder. */
export const venvs = process.env["TRAIN_VENV"] ?? join(import.meta.dirname, "../../.venv");

export const ENVIRONMENTS = [
  { name: "blender42", version: "3.11", packages: ["bpy==4.2.23", "lib3mf==2.5.0"], tests: "Blender 4.2 LTS and lib3mf" },
  { name: "blender53", version: "3.13", packages: ["bpy==5.3.1"], tests: "Blender 5.3" },
];

export const pythonOf = (name: string): string => join(venvs, name, process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
export const missing = () => ENVIRONMENTS.filter(({ name }) => !existsSync(pythonOf(name)));

/** The interpreter, or a skipped test that says why. */
export function needPython(context: Pick<TestContext, "skip">, name: string): string {
  const python = pythonOf(name);
  if (!existsSync(python)) context.skip(`${python} is missing: run npm run setup:python`);
  return python;
}
