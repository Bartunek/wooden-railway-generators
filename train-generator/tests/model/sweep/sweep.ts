/**
 * The full sweep of one vehicle type: every parameter at both ends, every option value, random vehicles, and saved designs
 * changed by parameter. Each type has its own test file in this folder, so that they run side by side.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CATALOG, type ArchetypeId } from "../../../shared/catalog.ts";
import { createSpec } from "../../../shared/spec.ts";
import { buildCommands, buildFile, fileRange } from "../../../model/index.ts";
import { build, measure, setConcurrency } from "../../../model/solidcraft.ts";
import { check, extremes, hardSpecs, randomSpec, seeded, type Case } from "../helpers.ts";

const RANDOM = Number(process.env["RANDOM_SPECS"] ?? 40);
/** Vehicles in the regions where shapes have broken before. */
const HARD_SPECS = Number(process.env["HARD_SPECS"] ?? 24);

/** SolidCraft processes per file. Files that run at once are limited in vitest.config.ts. */
setConcurrency(Number(process.env["SWEEP_JOBS"] ?? 3));

export function sweep(id: ArchetypeId): void {
  let folder: string;
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), "train-sweep-"));
  });
  afterAll(() => rm(folder, { recursive: true, force: true }));

  describe(id, () => {
    const { cases, unreachable } = extremes(id);
    const random = seeded(20261229);
    const randoms = Array.from({ length: RANDOM }, (_, i): Case => ({ name: `random ${i + 1}`, spec: randomSpec(id, random) }));

    const hard = hardSpecs(id, seeded(20261230), HARD_SPECS).map((spec, i): Case => ({ name: `hard ${i + 1}`, spec }));

    it("can reach both ends of every slider", () => expect(unreachable).toEqual([]));

    const saved = new Map<string, Promise<string>>();
    const design = (spec: Case["spec"]): Promise<string> => {
      const plan = buildCommands(spec);
      let file = saved.get(plan.structureKey);
      if (!file) {
        const path = join(folder, `${id}-${saved.size}.sc`);
        file = build(plan, { save: path }).then(() => path);
        saved.set(plan.structureKey, file);
      }
      return file;
    };
    const base = createSpec(id);
    const baseKey = buildCommands(base).structureKey;

    // Every end of every range that the comments in a saved file promise.
    const file = buildFile(base);
    describe.concurrent("the saved file takes", () => {
      it.each(CATALOG[id].params.map((def) => ({ key: def.key, range: fileRange(base, baseKey, def) })))("$key from $range", async ({ key, range }) => {
        for (const value of new Set(range)) {
          const bodies = await measure(await design(base), { params: { ...file.params, [key]: value } });
          expect(bodies.filter((b) => !b.closed || !(b.volume > 0)).map((b) => b.name), `${key} = ${value}`).toEqual([]);
          expect(bodies.length).toBe(file.parts.flatMap((p) => p.bodies).length);
        }
      });
    });

    describe.concurrent("builds", () => {
      it.each([...cases, ...randoms, ...hard])("$name", async ({ spec }) => {
        const { problems, bodies, plan } = await check(spec, { walls: true }).catch((error: Error) => {
          throw new Error(`${error.message}\n${JSON.stringify({ ...spec, colors: undefined })}`);
        });
        expect(problems, JSON.stringify({ ...spec, colors: undefined })).toEqual([]);
        if (plan.structureKey !== baseKey) return;
        // The default design, changed by parameters alone, must become the same vehicle.
        const changed = await measure(await design(base), { params: plan.params });
        const off = bodies.filter((b) => {
          const c = changed.find((x) => x.name === b.name);
          return !c || Math.abs(c.volume / b.volume - 1) > 1e-4 || [0, 1, 2].some((i) => Math.abs(c.min[i]! - b.min[i]!) > 0.01 || Math.abs(c.max[i]! - b.max[i]!) > 0.01);
        });
        expect(off.map((b) => b.name), "differs from the saved design with changed parameters").toEqual([]);
      });
    });
  });
}
