import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { checkStl } from "../model/helpers.ts";
import { root, run, sharedService, tempFolder, unzip, VEHICLES } from "./helpers.ts";

/**
 * Real Blender, as the official `bpy` package. Set up once with:
 *   uv venv --python 3.11 .venv/blender42 && uv pip install --python .venv/blender42/Scripts/python.exe bpy==4.2.23
 *   uv venv --python 3.13 .venv/blender53 && uv pip install --python .venv/blender53/Scripts/python.exe bpy==5.3.1
 */
const BLENDERS = ["blender42", "blender53"].map((name) => [name, join(root, ".venv", name, process.platform === "win32" ? "Scripts/python.exe" : "bin/python")] as const);
const service = await sharedService();
const folder = tempFolder();

interface Scene {
  version: string;
  units: [string, string, number];
  collections: Record<string, { objects: string[]; locked: boolean }>;
  objects: Record<string, { min: number[]; max: number[]; parent: string; scale: number[]; origin: number[]; volume: number; open: number; materials: string[]; modifiers: [string, boolean][]; dimensions: number[] }>;
  zones: { name: string; kind: string; body: string; middle: number[]; axis: number[]; size: number[]; display: string; select: boolean; polygons: number }[];
  export: string[];
  remeshed: { polygons: number };
}
const near = (a: number, b: number, tolerance: number, what: string) => expect(Math.abs(a - b), `${what}: ${a} and ${b}`).toBeLessThanOrEqual(tolerance);

describe.for(BLENDERS)("%s", ([name, python]) => {
  test.skipIf(!existsSync(python)).for(VEHICLES.map(([label, vehicle], i) => [label, vehicle, i] as const))("%s", async ([, vehicle, index]) => {
    const design = await service.design(vehicle);
    const files = unzip((await run(service, vehicle, "blender")).data);
    expect(Object.keys(files).sort()).toEqual(["README.txt", "import_train.py", "model.glb", "train.json"]);
    // A folder with a space and an accent, as people have them
    const at = join(folder, `${name} ü ${index}`);
    mkdirSync(join(at, "work"), { recursive: true });
    for (const [file, data] of Object.entries(files)) writeFileSync(join(at, file), data);
    const out = join(at, "work", "scene.json");
    execFileSync(python, [join(import.meta.dirname, "check_blender.py"), at, out], { stdio: "pipe", timeout: 120_000 });
    const scene = JSON.parse(readFileSync(out, "utf8")) as Scene;

    expect(scene.units[0]).toBe("METRIC");
    expect(scene.units[1]).toBe("MILLIMETERS");
    near(scene.units[2], 0.001, 1e-9, "unit scale");
    expect(Object.keys(scene.objects).sort()).toEqual(design.bodies.map((b) => b.name).sort());
    for (const body of design.bodies) {
      const obj = scene.objects[body.name]!;
      for (const k of [0, 1, 2]) {
        near(obj.min[k]!, body.min[k]!, 0.03, `${body.name} min`);
        near(obj.max[k]!, body.max[k]!, 0.03, `${body.name} max`);
        near(obj.origin[k]!, (body.min[k]! + body.max[k]!) / 2, 0.03, `${body.name} origin`);
        near(obj.scale[k]!, 1, 1e-6, "scale");
      }
      expect(obj.open, `${body.name} open edges`).toBe(0);
      near(obj.volume / body.volume, 1, 0.04, `${body.name} volume`);
      expect(obj.parent).toBe(vehicle.name);
      expect(obj.modifiers.every(([, shown]) => !shown)).toBe(true);
    }
    for (const part of design.plan.parts) for (const body of part.bodies) expect(scene.objects[body]!.materials[0]!.toLowerCase()).toContain(vehicle.colors[part.slot]!.toLowerCase());

    const locked = scene.collections["Do not sculpt"]!;
    expect(locked.locked).toBe(true);
    expect(locked.objects.length).toBe(scene.zones.length);
    expect(scene.zones.length).toBe(design.plan.parts.reduce((s, p) => s + p.functionalZones.length * p.quantity, 0));
    for (const zone of scene.zones) {
      expect([zone.display, zone.select, zone.polygons]).toEqual(["WIRE", true, 0]);
      // Zones of copies are worked out: their middle must lie within the body they belong to.
      const body = design.bodies.find((b) => b.name === zone.body)!;
      for (const k of [0, 1, 2]) expect(zone.middle[k]! > body.min[k]! - 0.1 && zone.middle[k]! < body.max[k]! + 0.1, `${zone.name}`).toBe(true);
    }
    for (const part of design.plan.parts)
      for (const z of part.functionalZones) {
        const found = scene.zones.find((s) => s.body === part.body && s.kind === z.kind && Math.hypot(...s.middle.map((v, k) => v - z.centre[k]!)) < 0.02)!;
        expect(found, `${part.body} ${z.kind}`).toBeDefined();
        near(found.size[0]!, z.size.diameter, 0.02, "zone diameter");
        near(found.size[2]!, z.size.length, 0.02, "zone length");
        near(Math.abs(found.axis.reduce((s, v, k) => s + v * z.axis[k]!, 0)), 1, 1e-4, "zone axis");
      }

    expect(scene.export).toEqual(["FINISHED"]);
    const printed = design.plan.parts.filter((p) => p.printable);
    const stl = readdirSync(join(at, "work/stl"));
    expect(stl.length).toBe(printed.length);
    for (const file of stl) {
      const mesh = checkStl(readFileSync(join(at, "work/stl", file)));
      expect(mesh.badEdges, file).toBe(0);
      near(mesh.minZ, 0, 1e-3, file);
      expect(mesh.bedArea, file).toBeGreaterThan(3);
    }
    const chassis = (which: string) => checkStl(readFileSync(join(at, "work", which, "chassis-x1.stl"))).volume;
    near(chassis("stl") / design.bodies.find((b) => b.name === "Chassis")!.volume, 1, 0.01, "chassis STL volume");
    expect(chassis("edited")).toBeGreaterThan(chassis("stl") * 1.05);
    expect(scene.remeshed.polygons).toBeGreaterThan(1000);
  });
});
