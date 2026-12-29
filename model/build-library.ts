/**
 * Writes library/<preset>.sc and library/<preset>.png for every preset. `npm run library` does all of them;
 * `npm run library -- steam-fern --pictures` only the named ones, and only their pictures.
 */
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { ALL_PRESETS } from "../shared/catalog.ts";
import { measure } from "../shared/hints.ts";
import { specFromPreset } from "../shared/spec.ts";
import { buildCommands } from "./index.ts";
import { build, findCli } from "./solidcraft.ts";

const JOBS = Number(process.env["LIBRARY_JOBS"] ?? 4);
const LIBRARY = fileURLToPath(new URL("../library/", import.meta.url));

/** Directions point towards the lights. The camera stands in front, to the left of the vehicle. */
const LIGHTING = {
  directional_lights: [
    { direction: [0.45, 0.6, 0.75], color: [1, 0.98, 0.95], intensity: 3 },
    { direction: [0.85, 0.1, 0.45], color: [1, 1, 1], intensity: 1.6 },
    { direction: [-0.5, 0.8, 0.25], color: [0.92, 0.95, 1], intensity: 1 },
    { direction: [-0.2, -0.5, 0.8], color: [1, 1, 1], intensity: 0.8 },
  ],
};

async function make(id: string, folder: string, designs: boolean): Promise<void> {
  const spec = specFromPreset(id);
  const plan = buildCommands(spec);
  if (designs) {
    const design = join(LIBRARY, `${id}.sc`);
    // SolidCraft would keep an existing file as .sc.bak beside the new one.
    await rm(design, { force: true });
    await build(plan, { save: design });
  }

  const { totalLength, overallHeight } = measure(spec);
  // One scale for all vehicles, so that a long one looks long, unless it would not fit the picture.
  const distance = 184 * Math.max(1, totalLength / 97, overallHeight / 56);
  const camera = { target: [0, 0, overallHeight / 2 - 3], yaw: 3.98, pitch: 0.38, distance, fov: 0.42 };
  const script = join(folder, `${id}.json`);
  await writeFile(script, JSON.stringify({ commands: [...plan.commands, { command: "render.camera.set", params: { camera } }] }));
  const options = ["--width", "800", "--height", "600", "--transparent", "--overwrite", "--progressive", "--samples", "64", "--exposure", "0.55", "--lighting", join(folder, "lighting.json")];
  await promisify(execFile)(findCli(), ["render", script, "--out", join(LIBRARY, `${id}.png`), ...options], { windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  console.log(id);
}

const named = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const queue = named.length ? named : ALL_PRESETS.map((p) => p.preset.id);
const designs = !process.argv.includes("--pictures");
await mkdir(LIBRARY, { recursive: true });
const folder = await mkdtemp(join(tmpdir(), "train-library-"));
try {
  await writeFile(join(folder, "lighting.json"), JSON.stringify(LIGHTING));
  await Promise.all(Array.from({ length: JOBS }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) await make(id, folder, designs);
  }));
} finally {
  await rm(folder, { recursive: true, force: true });
}
