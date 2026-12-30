import { expect, test } from "vitest";
import { buildCommands } from "../../model/index.ts";
import { rebuild, build, MEASURE, readMeasure } from "../../model/solidcraft.ts";
import { ALL_PRESETS, CATALOG } from "../../shared/catalog.ts";
import { measure } from "../../shared/hints.ts";
import { specFromPreset, validateSpec } from "../../shared/spec.ts";
import { audit, insideMesh, make, seeded } from "./helpers.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test.concurrent.each(ALL_PRESETS.map((p) => [p.preset.id, p.archetype] as const))("%s: closed, the right size, material where it belongs", async (id, kind) => {
  const spec = specFromPreset(id);
  expect(validateSpec(spec).ok).toBe(true);
  const { bodies, meshes } = await make(spec);
  const parts = buildCommands(spec).parts;
  expect(bodies.map((b) => b.name).sort()).toEqual(parts.flatMap((p) => p.bodies).sort());
  for (const b of bodies) expect(b.closed, b.name).toBe(true);
  const m = measure(spec);
  for (const k of [0, 1, 2] as const) {
    expect(Math.min(...bodies.map((b) => b.min[k])), `least ${"XYZ"[k]}`).toBeCloseTo(m.min[k], 1);
    expect(Math.max(...bodies.map((b) => b.max[k])), `most ${"XYZ"[k]}`).toBeCloseTo(m.max[k], 1);
  }
  if (["support", "plug", "buffer", "roadcrossing"].includes(kind)) return;
  const found = audit(spec, meshes.get("Track")!, 400);
  expect(found.wrong).toEqual([]);
  expect(found.tested).toBeGreaterThan(300);
  expect(found.material).toBeGreaterThan(100);
});

test.concurrent.each(["buffer-red", "buffer-low", "road-farm", "road-wide"])("%s: its parts do not run into each other", async (id) => {
  const { meshes } = await make(specFromPreset(id));
  const random = seeded(5);
  const list = [...meshes.values()];
  let both = 0;
  let any = 0;
  for (let i = 0; i < 1500; i++) {
    // Points on the surface of one part, pushed a little into it, must not lie in another.
    const m = list[i % list.length]!;
    const t = 3 * Math.floor((random() * m.indices.length) / 3);
    const corner = [0, 1, 2].map((k) => 3 * m.indices[t + k]!);
    const [u, v] = [random(), random()].sort() as [number, number];
    const w = [u, v - u, 1 - v];
    const p = [0, 1, 2].map((k) => corner.reduce((sum, c, j) => sum + w[j]! * (m.positions[c + k]! - 0.02 * m.normals[c + k]!), 0)) as [number, number, number];
    const inside = list.filter((x) => insideMesh(x, p)).length;
    if (inside > 0) any++;
    if (inside > 1) both++;
  }
  expect(any).toBeGreaterThan(1000);
  expect(both).toBe(0);
});

test("a saved design follows its parameters: another length, radius and joint give the same shape as a new build", async () => {
  const folder = await mkdtemp(join(tmpdir(), "track-test-"));
  try {
    const one = specFromPreset("switch-large");
    const two = { ...one, params: { ...one.params, length: 160, radius: 215, angle: 42, pegDiameter: 12, trackHeight: 13 } };
    expect(validateSpec(two).ok).toBe(true);
    const [a, b] = [buildCommands(one), buildCommands(two)];
    expect(a.structureKey).toBe(b.structureKey);
    const file = join(folder, "one.sc");
    await build(a, { save: file });
    const [changed, fresh] = await Promise.all([rebuild(file, b.params, { after: [MEASURE] }), build(b, { after: [MEASURE] })]);
    const [x, y] = [readMeasure(changed.results[0])[0]!, readMeasure(fresh.results[0])[0]!];
    expect(x.closed).toBe(true);
    expect(x.volume / y.volume).toBeCloseTo(1, 4);
    for (const k of [0, 1, 2] as const) expect(x.max[k]).toBeCloseTo(y.max[k], 2);
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 3 });
  }
});

test("every kind has a preset, and ids are unique", () => {
  expect(new Set(ALL_PRESETS.map((p) => p.preset.id)).size).toBe(ALL_PRESETS.length);
  for (const type of Object.values(CATALOG)) expect(type.presets.length).toBeGreaterThan(0);
});
