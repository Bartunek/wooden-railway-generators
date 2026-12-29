/** The full sweep: every parameter at both ends, every option value, random vehicles, and saved designs changed by parameter. */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ARCHETYPE_IDS } from "../../shared/catalog.ts";
import { createSpec } from "../../shared/spec.ts";
import { buildCommands, isModelled } from "../../model/index.ts";
import { build, measure } from "../../model/solidcraft.ts";
import { check, extremes, randomSpec, seeded, type Case } from "./helpers.ts";

const RANDOM = Number(process.env["RANDOM_SPECS"] ?? 40);
const only = process.env["ARCHETYPE"];

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "train-sweep-"));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

describe.each(ARCHETYPE_IDS.filter((id) => isModelled(id) && (!only || id === only)))("%s", (id) => {
  const { cases, unreachable } = extremes(id);
  const random = seeded(20261229);
  const randoms = Array.from({ length: RANDOM }, (_, i): Case => ({ name: `random ${i + 1}`, spec: randomSpec(id, random) }));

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

  describe.concurrent("builds", () => {
    it.each([...cases, ...randoms])("$name", async ({ spec }) => {
      const { problems, bodies, plan } = await check(spec);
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
