import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, test } from "vitest";
import { buildCommands } from "../../model/index.ts";
import { exportTrain } from "../../server/exports/index.ts";
import { measure } from "../../shared/hints.ts";
import type { TrainSpec } from "../../shared/spec.ts";
import { root, run, sharedService, spec, tempFolder, unzip } from "./helpers.ts";

/** See blender.test.ts for how to set these up. */
const BLENDERS = ["blender42", "blender53"].map((name) => [name, join(root, ".venv", name, process.platform === "win32" ? "Scripts/python.exe" : "bin/python")] as const);
const service = await sharedService();
const folder = tempFolder();

interface Scene {
  stray: string[];
  loose: string[];
  wires: number[][];
  shading: string[];
  roots: { name: string; bodies: Record<string, [number[], number[]]>; zones: number; zone_x: [number, number] }[];
  stl: string[];
}

function unpack(at: string, data: Buffer): string {
  for (const [name, file] of Object.entries(unzip(data))) {
    mkdirSync(dirname(join(at, name)), { recursive: true });
    writeFileSync(join(at, name), file);
  }
  return at;
}

async function scene(python: string, at: string, scripts: string[]): Promise<Scene> {
  const out = join(at, "out", "scene.json");
  mkdirSync(dirname(out), { recursive: true });
  await promisify(execFile)(python, [join(import.meta.dirname, "check_blender_train.py"), out, ...scripts], { timeout: 200_000, maxBuffer: 1e8 });
  return JSON.parse(readFileSync(out, "utf8")) as Scene;
}

/** Every vehicle complete, in order, and coupled face to face. */
function check(got: Scene, vehicles: TrainSpec[]): void {
  expect(got.stray).toEqual([]);
  expect(got.loose).toEqual([]);
  expect(got.roots.length).toBe(vehicles.length);
  const ordered = got.roots.map((r) => ({ ...r, front: Math.max(...Object.values(r.bodies).map((b) => b[1][0]!)), rear: Math.min(...Object.values(r.bodies).map((b) => b[0][0]!)) })).sort((a, b) => b.front - a.front);
  ordered.forEach((r, i) => {
    const plan = buildCommands(vehicles[i]!);
    expect(Object.keys(r.bodies).sort()).toEqual(plan.parts.flatMap((p) => p.bodies).sort());
    expect(r.zones).toBe(plan.parts.reduce((s, p) => s + p.functionalZones.length * p.quantity, 0));
    expect(r.zone_x[0]! >= r.rear - 0.1 && r.zone_x[1]! <= r.front + 0.1).toBe(true);
    expect(Math.abs(r.front - r.rear - measure(vehicles[i]!).totalLength)).toBeLessThan(0.1);
    if (i > 0) expect(Math.abs(ordered[i - 1]!.rear - r.front), "gap between couplers").toBeLessThan(0.06);
  });
  // No file overwrites that of another vehicle.
  expect(got.stl.length).toBe(vehicles.reduce((s, v) => s + buildCommands(v).parts.filter((p) => p.printable).length, 0));
  expect(got.wires).toEqual([[1, 0.03, 0.03, 1]]);
  expect(got.shading.every((s) => s === "OBJECT")).toBe(true);
}

describe.for(BLENDERS)("%s", ([name, python]) => {
  const steam = spec("steam");
  const wagon = spec("boxcar");
  const tender = spec("tender");
  test.skipIf(!existsSync(python))("two vehicles, one after the other", async () => {
    const at = join(folder, `${name}-two`);
    const [a, b] = await Promise.all([steam, wagon].map(async (v, i) => unpack(join(at, String(i)), (await run(service, v, "blender", { tolerance: 0.1 })).data)));
    check(await scene(python, at, [join(a!, "import_train.py"), join(b!, "import_train.py")]), [steam, wagon]);
  });
  test.skipIf(!existsSync(python))("the same vehicle twice", async () => {
    const at = join(folder, `${name}-same`);
    const script = join(unpack(join(at, "a"), (await run(service, steam, "blender", { tolerance: 0.1 })).data), "import_train.py");
    check(await scene(python, at, [script, script]), [steam, steam]);
  });
  test.skipIf(!existsSync(python))("a train of five with one script", async () => {
    const at = join(folder, `${name}-train`);
    const vehicles = [steam, tender, wagon, spec("tanker"), { ...wagon, name: "Again" }];
    const { data } = await exportTrain(service, { version: 1, name: "Five", vehicles }, "blender", { tolerance: 0.1 });
    unpack(at, data);
    check(await scene(python, at, [join(at, "import_whole_train.py")]), vehicles);
  });
});
