import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { buildCommands, type Vec3 } from "../../model/index.ts";
import { build, MEASURE, readMeasure } from "../../model/solidcraft.ts";
import { BuildService } from "../../server/builds.ts";
import { readGlb, type BodyMesh } from "../../server/glb.ts";
import { split } from "../../server/shards.ts";
import { validateSpec, type TrainSpec } from "../../shared/spec.ts";
import { randomSpec, seeded } from "../model/helpers.ts";
import { modelled, spec, tempFolder } from "./helpers.ts";

const folder = tempFolder();

function volume({ positions: p, indices }: BodyMesh): number {
  let sum = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => { const i = 3 * indices[t + k]!; return [p[i]!, p[i + 1]!, p[i + 2]!]; }) as [Vec3, Vec3, Vec3];
    sum += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return sum;
}

/** Everything the fast route gives must equal a build from scratch by the plain command line program. */
async function compare(service: BuildService, vehicle: TrainSpec, what: string): Promise<void> {
  const fast = await service.build(vehicle, "draft");
  const plan = buildCommands(vehicle);
  const slow = readMeasure((await build(plan, { after: [MEASURE] })).results[0]);
  expect(fast.warnings, what).toEqual([]);
  expect(fast.parts.length, what).toBe(plan.parts.length);
  const meshes = new Map(readGlb(readFileSync((await service.file(fast.id, "model.glb"))!)).map((m) => [m.name, m]));
  expect([...meshes.keys()].sort(), what).toEqual(slow.map((b) => b.name).sort());
  for (const body of slow) {
    const part = fast.parts.find((p) => p.body === body.name);
    if (part) {
      expect(Math.abs(part.volume_mm3 / body.volume - 1), `${what}: volume of ${body.name}`).toBeLessThan(1e-6);
      for (const k of [0, 1, 2] as const) {
        expect(Math.abs(part.bbox.min[k] - body.min[k]), `${what}: ${body.name}`).toBeLessThan(1e-4);
        expect(Math.abs(part.bbox.max[k] - body.max[k]), `${what}: ${body.name}`).toBeLessThan(1e-4);
      }
    }
    // The copies are only in the mesh, which is coarse in drafts.
    const mesh = meshes.get(body.name)!;
    expect(Math.abs(volume(mesh) / body.volume - 1), `${what}: mesh of ${body.name}`).toBeLessThan(0.06);
    for (const k of [0, 1, 2] as const) {
      const values = mesh.positions.filter((_, i) => i % 3 === k);
      expect(Math.abs(values.reduce((a, b) => Math.min(a, b)) - body.min[k]), `${what}: mesh of ${body.name}`).toBeLessThan(0.06);
      expect(Math.abs(values.reduce((a, b) => Math.max(a, b)) - body.max[k]), `${what}: mesh of ${body.name}`).toBeLessThan(0.06);
    }
  }
}

describe("the fast route equals a build from scratch", () => {
  test.concurrent.for(modelled)("%s", async (id) => {
    const service = new BuildService({ cacheDir: join(folder, id), sessions: 4 });
    await service.start();
    try {
      const random = seeded(id.length * 31 + id.charCodeAt(0));
      expect(split(buildCommands(spec(id))), "split into groups").not.toBeNull();
      await compare(service, spec(id), `${id} preset`);
      // Small changes, as a slider makes them, one after the other on the open design
      let now = spec(id);
      for (const [key, by] of [["wheelDiameter", 1], ["couplerHeight", 0.7], ["wheelbase", -3], ["edgeRadius", 0.3], ["bodyWidth", 1.5]] as const) {
        const next = { ...now, params: { ...now.params, [key]: now.params[key] + by } };
        if (!validateSpec(next).ok) continue;
        now = next;
        await service.build(now, "draft");
      }
      await compare(service, now, `${id} after changes`);
      // And a vehicle far away from the preset, reached from the open design
      await compare(service, randomSpec(id, random), `${id} random`);
      await compare(service, spec(id), `${id} back to the preset`);
    } finally {
      service.close();
    }
  });
});
