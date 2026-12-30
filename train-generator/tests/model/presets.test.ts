import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALL_PRESETS } from "../../shared/catalog.ts";
import { createSpec, specFromPreset, validateSpec } from "../../shared/spec.ts";
import { buildCommands, isModelled } from "../../model/index.ts";
import { build, MEASURE, measure, readMeasure, rebuild, SolidCraftError } from "../../model/solidcraft.ts";
import { check, steepOverhang } from "./helpers.ts";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "train-presets-"));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

describe.concurrent("presets, built by SolidCraft", () => {
  it.each(ALL_PRESETS.filter((p) => isModelled(p.archetype)).map((p) => p.preset.id))("%s", async (id) => {
    expect((await check(specFromPreset(id), { walls: true })).problems).toEqual([]);
  });
});

describe.concurrent("a disc magnet behind its plug", () => {
  // Diameter, thickness, clearance, coupler wall, protrusion, undercarriage width, magnet height
  it.each([[6, 1.5, 0.8, 0.8, 4, 14, 13], [10, 3, 0.4, 1.2, 10, 20, 13], [12, 6, 0, 1.2, 10, 20, 14], [13, 4, 0.8, 1.2, 10, 20, 13.5]])("%s x %s mm goes in from below and cannot leave forwards", async (magnetDiameter, magnetThickness, magnetClearance, couplerWall, couplerProtrusion, chassisWidth, couplerHeight) => {
    const spec = createSpec("boxcar", undefined, { params: { magnetDiameter, magnetThickness, magnetClearance, couplerWall, couplerProtrusion, chassisWidth, couplerHeight }, options: { coupler: "magnet-press" } });
    expect(validateSpec(spec)).toMatchObject({ ok: true });
    const { problems, plan } = await check(spec, { walls: couplerWall >= 1.2 });
    expect(problems).toEqual([]);

    // The magnet itself, moved: back into its slot and down, forwards, and forwards from every side of its pocket.
    const back = -(magnetThickness + 0.3);
    const shift = magnetClearance / 2;
    const free = [[back / 2, 0, 0], [back, 0, 0], [back, 0, -magnetDiameter / 2], [back, 0, -magnetDiameter]];
    const held = [[0.5, 0, 0], [0.5, shift, 0], [0.5, -shift, 0], [0.5, 0, shift], [0.5, 0, -shift], [back, 0, magnetDiameter / 2], [back, magnetDiameter / 4, -1]];
    const moves = [...free, ...held].map((translate, i) => ({ name: `Try ${i}`, translate }));
    const magnet = "Magnet front";
    const { results } = await build(plan, { after: [
      ...moves.map(({ name, translate }) => ({ command: "solid.move", params: { name, bodies: [magnet], copy: true, translate, body_names: [name] } })),
      { command: "inspect.interference", params: { bodies: moves.map((m) => m.name), against: ["Chassis"] } },
    ] });
    const hits = (results.at(-1) as { interferences: { a: string; b: string; volume_mm3: number }[] }).interferences;
    const volume = (name: string) => hits.find((h) => h.a === name || h.b === name)?.volume_mm3 ?? 0;
    for (const [i] of free.entries()) expect(volume(`Try ${i}`), `free ${i}`).toBeLessThan(0.01);
    // Its whole face, less the rounded rim, meets the closed front.
    const face = 0.5 * Math.PI * (magnetDiameter / 2 - 0.2) ** 2;
    for (let i = 0; i < 5; i++) expect(volume(`Try ${free.length + i}`), `held ${i}`).toBeGreaterThan(0.98 * face);
    for (const i of [5, 6]) expect(volume(`Try ${free.length + i}`), `held ${i}`).toBeGreaterThan(1);
  });
});

describe.concurrent("a streamliner's nose", () => {
  it.each([["swift", {}], ["comet", {}], ["swift", { noseLength: 8, noseAngle: 50 }], ["swift", { bodyLength: 120, noseLength: 40, noseAngle: 20 }]] as const)("prints on its rear end without supports: %s %j", async (name, params) => {
    const spec = createSpec("streamliner", `streamliner-${name}`, { params });
    expect(validateSpec(spec)).toMatchObject({ ok: true });
    const path = join(folder, `nose-${name}-${JSON.stringify(params).length}.stl`);
    await build(buildCommands(spec), { after: [{ command: "file.export", params: { path, bodies: ["Nose"], lay_on_print_faces: true, flat_faces: "compact", curved_faces: "chord" } }] });
    // Only the round roofs of the small holes for dowel and lamps are left.
    expect(steepOverhang(await readFile(path))).toBeLessThan(25);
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
    // The bar's length has no real value at 10.05 mm, but it has one at 0.985 of that.
    const commands = [
      { command: "parameters.add", params: { name: "size", expression: "10.05 mm", unit: "mm" } },
      { command: "solid.box", params: { name: "Bar", body_name: "Bar", length: "sqrt((10 mm)^2 - size^2)", width: 10, height: 10 } },
    ];
    await expect(build({ ...plan, commands })).rejects.toMatchObject({ kind: "step", step: { feature: "Bar" } });
    const { results, nudged } = await build({ ...plan, commands, nudge: { feature: "Bar", param: "size" } }, { after: [MEASURE] });
    expect(nudged).toBe(0.985);
    expect(readMeasure(results[0])[0]!.volume).toBeCloseTo(100 * Math.sqrt(100 - (0.985 * 10.05) ** 2), 2);
  });
  it("stops after its time limit, and when cancelled", async () => {
    await expect(build(plan, { timeoutMs: 100 })).rejects.toMatchObject({ kind: "timeout" });
    await expect(build(plan, { signal: AbortSignal.timeout(100) })).rejects.toMatchObject({ kind: "aborted" });
  });
});
