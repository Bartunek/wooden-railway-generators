/** Shapes that an independent audit found broken. Each test failed before its fix. */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CATALOG, type ArchetypeId } from "../../shared/catalog.ts";
import { createSpec, undersideProfile, validateSpec, type TrainSpec } from "../../shared/spec.ts";
import { buildCommands, buildFile, fileRange } from "../../model/index.ts";
import { build, MEASURE, readMeasure, rebuild } from "../../model/solidcraft.ts";
import { check, sharpEdges, slabs } from "./helpers.ts";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "train-audit-"));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

function make(id: ArchetypeId, preset: string | undefined, params: Record<string, number>, options: Record<string, string | number | boolean> = {}): TrainSpec {
  const spec = createSpec(id, preset, { params, options });
  expect(validateSpec(spec)).toMatchObject({ ok: true });
  return spec;
}
async function mesh(spec: TrainSpec, body: string): Promise<Buffer> {
  const path = join(folder, `${body}-${Math.random()}.stl`);
  await build(buildCommands(spec), { after: [{ command: "file.export", params: { path, bodies: [body], flat_faces: "compact", curved_faces: "chord" } }] });
  return readFile(path);
}
const corners = (data: Buffer): [number, number, number][] =>
  Array.from({ length: data.readUInt32LE(80) * 3 }, (_, i) => [0, 4, 8].map((o) => data.readFloatLE(84 + Math.floor(i / 3) * 50 + 12 + (i % 3) * 12 + o)) as [number, number, number]);

describe.concurrent("sound shapes", () => {
  it.each<[string, () => TrainSpec]>([
    ["wood in a low tender", () => make("tender", "tender-old-copper", { height: 32, loadHeight: 2 })],
    ["wood level with a very low tender", () => make("tender", "tender-old-copper", { height: 31, loadHeight: 0 })],
    ["wood in a long low tender", () => make("tender", "tender-old-copper", { bodyLength: 155.5, height: 38, deckHeight: 29.1, loadHeight: 2 })],
    ...[[10, 80, 11], [12, 82, 11]].map(([cornerRadius, windscreenAngle, windowHeight]): [string, () => TrainSpec] => [`electric ${cornerRadius}/${windscreenAngle}/${windowHeight}`, () => make("electric", undefined, { cornerRadius: cornerRadius!, windscreenAngle: windscreenAngle!, windowHeight: windowHeight! })]),
    ...[[8, 80, 12.5], [12, 82, 12]].map(([cornerRadius, windscreenAngle, windowHeight]): [string, () => TrainSpec] => [`tram ${cornerRadius}/${windscreenAngle}/${windowHeight}`, () => make("tram", undefined, { cornerRadius: cornerRadius!, windscreenAngle: windscreenAngle!, windowHeight: windowHeight! })]),
    ["streamliner with a clearance of 0.55", () => make("streamliner", undefined, { printClearance: 0.55 })],
    ["streamliner with a clearance of 0.6", () => make("streamliner", undefined, { printClearance: 0.6 })],
    ["ladders under a wide dome", () => make("tanker", undefined, { domeDiameter: 22 })],
    ["coupler level with the undercarriage", () => make("flat", undefined, { couplerWall: 2.3 })],
  ])("%s", async (_, spec) => expect((await check(spec())).problems).toEqual([]));

  it("rounds the end of a pole pickup", async () => {
    for (const pickupHeight of [3, 5.5, 12]) expect((await check(make("tram", "tram-riverside", { pickupHeight }), { walls: true })).problems).toEqual([]);
  });
  it.each([3, 6, 12])("keeps coach doors on the straight sides with corners of %s mm", async (cornerRadius) => {
    const spec = make("coach", undefined, { cornerRadius, bodyLength: 90 });
    const { problems, bodies } = await check(spec);
    expect(problems).toEqual([]);
    const door = bodies.find((b) => b.name === "Door front left")!;
    expect(door.max[0]).toBeLessThanOrEqual(spec.params.bodyLength / 2 - cornerRadius);
  });
  it("keeps the dowels of the log wagon at any clearance", () => {
    for (const printClearance of [0, 0.35, 0.6]) expect(buildCommands(make("log", undefined, { printClearance })).parts.find((p) => p.label === "Dowel")?.quantity).toBe(2);
  });
  it("says that ladders go on last", () => {
    expect(buildCommands(make("tanker", undefined, {})).parts.find((p) => p.label === "Ladder")?.print?.note).toMatch(/last, when the tank/);
  });
});

describe.concurrent("no thin walls and no sharp edges", () => {
  it.each<[string, ArchetypeId, string | undefined, Record<string, number>, Record<string, string | number | boolean>]>([
    ["tram with the tallest windows", "tram", "tram-old-town", { windowHeight: 13 }, {}],
    ["shunter with corners of 12 mm", "shunter", undefined, { cornerRadius: 12 }, {}],
    ["shunter with a short cab", "shunter", undefined, { cabLength: 14 }, {}],
    ["electric with a windscreen of 31 degrees", "electric", undefined, { windscreenAngle: 31, bodyLength: 110 }, {}],
    ["folded pantographs 8 mm wide", "electric", "electric-night-mail", { pantographWidth: 8 }, {}],
    ["diesel with a windscreen of 30 degrees", "diesel", undefined, { windscreenAngle: 30, cabLength: 40, bodyLength: 110 }, {}],
    ["diesel with a short cab", "diesel", undefined, { cabLength: 12 }, {}],
    ["roof grooves with a wide clearance", "diesel", undefined, { printClearance: 0.6 }, {}],
    ["boxcar door sill with a wide clearance", "boxcar", undefined, { printClearance: 0.6 }, {}],
    ["tank with flat ends", "tanker", undefined, { endBulge: 0 }, {}],
    ["coach with thin walls", "coach", undefined, { wallThickness: 1.6, printClearance: 0.6 }, {}],
    ["streamliner with a wide clearance", "streamliner", undefined, { printClearance: 0.6 }, {}],
    ["gondola with thin ribbed walls", "gondola", undefined, { wallThickness: 1.6, printClearance: 0.5 }, {}],
    ["tender with thin walls", "tender", undefined, { wallThickness: 1.6 }, {}],
    ["log wagon with low bolsters", "log", undefined, { bolsterHeight: 2.5 }, {}],
    ["tank ladder over a middle band", "tanker", undefined, { bodyLength: 117.5, bodyWidth: 48, height: 49, tankDiameter: 24.5, tankLength: 41, tankSink: 1.5, endBulge: 4, domeDiameter: 5, saddleWidth: 10, printClearance: 0.5 }, { bands: 1, ladder: true }],
    ["flat wagon with corners of 12 mm", "flat", undefined, { cornerRadius: 12 }, {}],
    ["tall hopper", "hopper", undefined, { height: 62 }, {}],
    ["streamliner with a long flat nose", "streamliner", undefined, { bodyLength: 110, noseLength: 60, noseAngle: 10, windowHeight: 5 }, {}],
  ])("%s", async (_, id, preset, params, options) => expect((await check(make(id, preset, params, options), { walls: true })).problems).toEqual([]));

  it("ends a sloping bonnet in an upright foot", async () => {
    const spec = make("shunter", undefined, { bonnetAngle: 45 });
    expect(sharpEdges(await mesh(spec, "Bonnet"), 50).filter((e) => e.at[2] < spec.params.deckHeight + 0.1)).toEqual([]);
  });
});

describe.concurrent("sizes", () => {
  it("builds the coupler wall that was asked for", async () => {
    // 13 - (10.4 / 2 + 2.3) = 5.5: level with the undercarriage, where a round shape needs a hair of help.
    const low = Math.min(...corners(await mesh(make("flat", undefined, { couplerWall: 2.3 }), "Chassis")).filter((c) => c[0] > 36 && c[0] < 43).map((c) => c[2]));
    expect(low).toBeGreaterThan(5.5 - 0.05);
  });
  it.each([["magnet-screw"], ["magnet-press"]])("matches the underside profile that the hints use: %s", async (coupler) => {
    const spec = make("flat", undefined, {}, { coupler });
    const real = corners(await mesh(spec, "Chassis")).filter((c) => c[0] > 0);
    const profile = undersideProfile(spec);
    /** How far a set of points reaches down in a slanting direction. */
    const reach = (points: { x: number; z: number }[], angle: number) => Math.max(...points.map((q) => q.x * Math.sin(angle) - q.z * Math.cos(angle)));
    for (const degrees of [0, 5, 10, 13, 20, 40]) {
      const angle = (degrees * Math.PI) / 180;
      // Never too kind; the small rounding at the ends of the undercarriage is left out.
      const kind = reach(real.map(([x, , z]) => ({ x, z })), angle) - reach(profile, angle);
      expect(kind, `${degrees} degrees`).toBeLessThan(0.02);
      expect(kind, `${degrees} degrees`).toBeGreaterThan(-0.12);
    }
  });
  it("leaves no slivers beside a wide dome or chimney", async () => {
    const steam = make("steam", undefined, { boilerDiameter: 20, domeDiameter: 18, domeHeight: 5 }, { boilerBands: 0 });
    const tanker = make("tanker", undefined, { tankDiameter: 26, domeDiameter: 22 }, { bands: 0, ladder: false });
    for (const [spec, body, scope] of [[steam, "Boiler", "domeFoot"], [tanker, "Tank", "domeFoot"]] as const) {
      const data = await mesh(spec, body);
      const foot = Number(plain(spec, scope));
      const x = corners(data).filter((c) => Math.abs(c[2] - foot) < 0.01).map((c) => c[0]);
      const middle = (Math.min(...x) + Math.max(...x)) / 2;
      for (const z of [0.1, 0.3, 0.6]) for (const thick of slabs(data, [middle, -40, foot + z], [0, 1, 0])) expect(thick, `${body} at ${z}`).toBeGreaterThan(0.6);
    }
  });
});

/** The value of a derived parameter. */
function plain(spec: TrainSpec, name: string): number {
  const command = buildCommands(spec).commands.find((c) => c.command === "parameters.add" && c.params["name"] === name)!;
  const p = spec.params;
  const [r, dome] = spec.archetype === "steam" ? [p["boilerDiameter"]! / 2, p["domeDiameter"]! / 2] : [p["tankDiameter"]! / 2, p["domeDiameter"]! / 2];
  expect(command).toBeDefined();
  const top = p.deckHeight - (spec.archetype === "steam" ? p["boilerSink"]! : p["tankSink"]!) + 2 * r;
  return top - (r - Math.sqrt(r * r - dome * dome)) - 0.8;
}

describe.concurrent("saved files", () => {
  it.each<[ArchetypeId, string[]]>([
// The sweep does this for every parameter of every type.
    ["streamliner", ["tailLength"]], ["flat", ["loadHeight"]],
  ])("%s takes every value that its comments promise", async (id, keys) => {
    const spec = createSpec(id);
    const plan = buildFile(spec);
    const sc = join(folder, `${id}.sc`);
    await build(plan, { save: sc });
    for (const key of keys) {
      const def = CATALOG[id].params.find((d) => d.key === key)!;
      const [low, high] = fileRange(spec, plan.structureKey, def);
      const comment = plan.commands.find((c) => c.params["name"] === key)!.params["comment"];
      expect(comment).toContain(low === high ? `takes only ${low}` : `takes ${low} to ${high} `);
      for (const value of [low, high]) {
        const params = { ...plan.params, [key]: value };
        const { results } = await rebuild(sc, params, { after: [MEASURE] });
        const fresh = readMeasure((await build(buildCommands({ ...spec, params: { ...spec.params, [key]: value } }), { after: [MEASURE] })).results[0]);
        for (const b of readMeasure(results[0])) expect(b.volume / fresh.find((f) => f.name === b.name)!.volume, `${key} = ${value}: ${b.name}`).toBeCloseTo(1, 3);
      }
    }
  });
  it("says so where a value would need other features", () => {
    const comment = (id: ArchetypeId, key: string) => String(buildFile(createSpec(id)).commands.find((c) => c.params["name"] === key)!.params["comment"]);
    expect(comment("streamliner", "tailLength")).toMatch(/takes [1-9].* to .* Other values need the app \(0 to 40\)/);
    expect(comment("steam", "cornerRadius")).not.toMatch(/takes 0 to/);
  });
});
