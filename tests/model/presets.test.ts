import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALL_PRESETS } from "../../shared/catalog.ts";
import { specFromPreset } from "../../shared/spec.ts";
import { buildCommands, isModelled } from "../../model/index.ts";
import { build, MEASURE, measure, readMeasure, rebuild, SolidCraftError } from "../../model/solidcraft.ts";
import { check } from "./helpers.ts";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "train-presets-"));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

describe.concurrent("presets, built by SolidCraft", () => {
  it.each(ALL_PRESETS.filter((p) => isModelled(p.archetype)).map((p) => p.preset.id))("%s", async (id) => {
    expect((await check(specFromPreset(id))).problems).toEqual([]);
  });
});

describe("the runner", () => {
  const spec = specFromPreset("steam-fern");
  const plan = buildCommands(spec);

  it("saves a design whose parameters can be changed", async () => {
    const sc = join(folder, "a.sc");
    await build(plan, { save: sc });
    const longer = { ...plan.params, bodyLength: spec.params.bodyLength + 10 };
    const chassis = (await measure(sc, { params: longer })).find((b) => b.name === "Chassis")!;
    expect(chassis.max[0]).toBeCloseTo(spec.params.bodyLength / 2 + 5 + spec.params.couplerProtrusion, 2);
    // The file keeps its own values.
    expect((await measure(sc)).find((b) => b.name === "Chassis")!.max[0]).toBeCloseTo(spec.params.bodyLength / 2 + spec.params.couplerProtrusion, 2);
    await expect(rebuild(sc, { nonsense: 1 })).rejects.toThrow(SolidCraftError);
  });
  it("names the failing step", async () => {
    const commands = [...plan.commands, { command: "solid.fillet", params: { body: "Cab", radius: "500 mm", edges: [[0, 0, 0]], name: "Impossible" } }];
    const error = await build({ ...plan, commands }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SolidCraftError);
    expect(error).toMatchObject({ kind: "step", step: { index: plan.commands.length, command: "solid.fillet", feature: "Impossible" } });
  });
  it("tries again with a slightly smaller size where the plan allows it", async () => {
    // A round of 10.05 mm does not fit on a cube of 10 mm; one of 9.9 mm does.
    const commands = [
      { command: "parameters.add", params: { name: "size", expression: "10.05 mm", unit: "mm" } },
      { command: "solid.box", params: { name: "Cube", body_name: "Cube", length: 10, width: 10, height: 10 } },
      { command: "solid.fillet", params: { name: "Round", body: "Cube", radius: "size", edges: [[0, 0, 5]] } },
    ];
    await expect(build({ ...plan, commands })).rejects.toMatchObject({ kind: "step", step: { feature: "Round" } });
    const { results } = await build({ ...plan, commands, nudge: { feature: "Round", param: "size" } }, { after: [MEASURE] });
    expect(readMeasure(results[0])[0]!.volume).toBeCloseTo(1000 - (1 - Math.PI / 4) * (0.985 * 10.05) ** 2 * 10, 1);
  });
  it("stops after its time limit, and when cancelled", async () => {
    await expect(build(plan, { timeoutMs: 100 })).rejects.toMatchObject({ kind: "timeout" });
    await expect(build(plan, { signal: AbortSignal.timeout(100) })).rejects.toMatchObject({ kind: "aborted" });
  });
});
