/** Checks of a built vehicle against its spec, with the real SolidCraft. Expected numbers come from the spec, never from the model. */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CATALOG, type ArchetypeId } from "../../shared/catalog.ts";
import { measure as sizes } from "../../shared/hints.ts";
import { createSpec, validateSpec, type TrainSpec } from "../../shared/spec.ts";
import { buildCommands, type BuildPlan, type Command } from "../../model/index.ts";
import { AXLES, CHASSIS, COUPLER_SCREWS, MAGNETS, WHEELS } from "../../model/kit/names.ts";
import { build, MEASURE, readMeasure, type BodyMeasure } from "../../model/solidcraft.ts";

// ---------------------------------------------------------------- specs

/** Small seeded random generator (mulberry32). */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Random = () => number;
const errors = (spec: TrainSpec): number => {
  const result = validateSpec(spec);
  return result.ok ? 0 : result.errors.length;
};

function mutate(spec: TrainSpec, random: Random, pinned: ReadonlySet<string>): TrainSpec {
  const type = CATALOG[spec.archetype];
  const keys = [...type.params, ...type.options].map((d) => d.key).filter((k) => !pinned.has(k));
  const key = keys[Math.floor(random() * keys.length)]!;
  const param = type.params.find((d) => d.key === key);
  if (param) {
    const steps = Math.round((param.max - param.min) / param.step);
    // The ends are tried often: they are where shapes break.
    const share = random() < 0.3 ? Math.round(random()) : random();
    const value = Number((param.min + Math.round(share * steps) * param.step).toFixed(3));
    return { ...spec, params: { ...spec.params, [key]: Math.min(param.max, value) } };
  }
  const option = type.options.find((d) => d.key === key)!;
  const value = option.type === "boolean" ? random() < 0.5
    : option.type === "integer" ? option.min + Math.floor(random() * (option.max - option.min + 1))
    : option.values[Math.floor(random() * option.values.length)]!.value;
  return { ...spec, options: { ...spec.options, [key]: value } };
}

/** Changes other values until the validator accepts the pinned ones. Null when none is found: the value is then out of reach. */
export function settle(spec: TrainSpec, pinned: string[], random: Random): TrainSpec | null {
  let best = spec;
  let left = errors(best);
  for (let i = 0; left > 0 && i < 20_000; i++) {
    const next = mutate(best, random, new Set(pinned));
    const count = errors(next);
    if (count <= left) [best, left] = [next, count];
  }
  return left === 0 ? best : null;
}

/** A valid spec with many values far from their defaults. */
export function randomSpec(archetype: ArchetypeId, random: Random): TrainSpec {
  let spec = createSpec(archetype);
  for (let i = 0; i < 150; i++) {
    const next = mutate(spec, random, new Set());
    if (errors(next) === 0) spec = next;
  }
  return spec;
}

export interface Case {
  name: string;
  spec: TrainSpec;
}

/** Every parameter at both ends and every option value, each with as few other changes as the validator needs. */
export function extremes(archetype: ArchetypeId): { cases: Case[]; unreachable: string[] } {
  const type = CATALOG[archetype];
  const cases: Case[] = [];
  const unreachable: string[] = [];
  const base = createSpec(archetype);
  const add = (name: string, key: string, spec: TrainSpec) => {
    const found = settle(spec, [key], seeded(name.length * 7919 + key.length));
    if (found) cases.push({ name, spec: found });
    else unreachable.push(name);
  };
  for (const d of type.params)
    for (const value of [d.min, d.max]) add(`${d.key} = ${value}`, d.key, { ...base, params: { ...base.params, [d.key]: value } });
  for (const d of type.options) {
    const values = d.type === "boolean" ? [true, false] : d.type === "enum" ? d.values.map((v) => v.value) : Array.from({ length: d.max - d.min + 1 }, (_, i) => d.min + i);
    for (const value of values)
      if (value !== base.options[d.key] || d.type === "integer") add(`${d.key} = ${value}`, d.key, { ...base, options: { ...base.options, [d.key]: value, ...(d.key === "spokeCount" ? { wheelStyle: "spoked" } : {}) } });
  }
  return { cases, unreachable };
}

// ---------------------------------------------------------------- meshes

export interface MeshReport {
  triangles: number;
  /** Edges not shared by exactly two triangles that run along them in opposite directions. */
  badEdges: number;
  volume: number;
  minZ: number;
  /** Area lying on Z = 0. */
  bedArea: number;
}

/** Reads a binary STL and checks that it is closed and consistently oriented. */
export function checkStl(data: Buffer): MeshReport {
  const triangles = data.readUInt32LE(80);
  const ids = new Map<string, number>();
  const edges = new Map<string, number>();
  let [volume, minZ, bedArea] = [0, Infinity, 0];
  for (let t = 0; t < triangles; t++) {
    const at = 84 + t * 50 + 12;
    const corner = (i: number) => [0, 4, 8].map((o) => data.readFloatLE(at + i * 12 + o)) as [number, number, number];
    const [a, b, c] = [corner(0), corner(1), corner(2)];
    const [ia, ib, ic] = [a, b, c].map((p) => {
      const key = p.map((v) => (v === 0 ? 0 : v)).join();
      return ids.get(key) ?? (ids.set(key, ids.size), ids.size - 1);
    }) as [number, number, number];
    for (const [from, to] of [[ia, ib], [ib, ic], [ic, ia]] as const) edges.set(`${from},${to}`, (edges.get(`${from},${to}`) ?? 0) + 1);
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    minZ = Math.min(minZ, a[2], b[2], c[2]);
    if (Math.max(Math.abs(a[2]), Math.abs(b[2]), Math.abs(c[2])) < 1e-3) bedArea += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
  }
  let badEdges = 0;
  for (const [edge, count] of edges) {
    const [from, to] = edge.split(",");
    if (from === to || count !== 1 || edges.get(`${to},${from}`) !== 1) badEdges++;
  }
  return { triangles, badEdges, volume, minZ, bedArea };
}

// ---------------------------------------------------------------- the checks

const near = (a: number, b: number, tolerance = 0.02): boolean => Math.abs(a - b) <= tolerance;
const show = (v: number): string => v.toFixed(3);

export interface Checked {
  plan: BuildPlan;
  bodies: BodyMeasure[];
  problems: string[];
  ms: number;
}

/** SolidCraft refuses to work while memory is short. That says nothing about the model, so it is tried again a little later. */
async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (let left = 3; ; left--)
    try {
      return await work();
    } catch (error) {
      if (left === 0 || !(error as Error).message.includes("not enough available memory")) throw error;
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
}

/** Builds a spec and returns everything that is wrong with the result. */
export async function check(spec: TrainSpec, save?: string): Promise<Checked> {
  const plan = buildCommands(spec);
  const folder = await mkdtemp(join(tmpdir(), "train-test-"));
  try {
    const printed = plan.parts.filter((p) => p.printable);
    const stl = (i: number) => join(folder, `${i}.stl`);
    const exclude = plan.intendedOverlaps.map((o) => [o.a, o.b, o.reason]);
    const moving = [...WHEELS, ...AXLES].map((body) => [CHASSIS, body]);
    const { results, ms, nudged } = await patiently(() => build(plan, {
      ...(save ? { save } : {}),
      after: [
        MEASURE,
        { command: "inspect.interference", params: { exclude_pairs: exclude } },
        { command: "inspect.clearance", params: { pairs: moving, clearance: 20 } },
        { command: "body.print_faces", params: { bodies: printed.map((p) => p.body) } },
        ...printed.map((p, i): Command => ({ command: "file.export", params: { path: stl(i), bodies: [p.body], lay_on_print_faces: true, flat_faces: "compact", curved_faces: "chord" } })),
      ],
    }));
    if (nudged) console.log(`Built only with ${plan.nudge?.param} at ${nudged} of its size: ${JSON.stringify({ ...spec, colors: undefined })}`);
    const problems: string[] = [];
    const expect = (ok: boolean, text: string) => {
      if (!ok) problems.push(text);
    };
    const bodies = readMeasure(results[0]);
    checkBodies(spec, plan, bodies, expect);

    const clash = results[1] as { count: number; interferences: { a: string; b: string; intent: string }[]; unchecked: unknown[]; budget_exceeded?: boolean; truncated?: boolean };
    expect(clash.unchecked.length === 0 && !clash.budget_exceeded && !clash.truncated, "the interference check is incomplete");
    for (const c of clash.interferences) if (c.intent === "unintended") problems.push(`${c.a} and ${c.b} overlap`);

    const gaps = results[2] as { overlaps: { a: string; b: string }[]; near: { a: string; b: string; distance_mm: number }[] };
    const p = spec.params;
    const side = (p.gauge - p.hubWidth - p.chassisWidth) / 2;
    for (const [, body] of moving) {
      const gap = gaps.near.find((g) => g.a === body || g.b === body)?.distance_mm;
      const least = body!.startsWith("Axle") ? p.axleClearance / 2 : Math.min(side, 1);
      expect(gap !== undefined && gap >= least - 0.005, `${body} is ${gap} mm from the chassis, not ${show(least)}`);
    }

    expect((results[3] as { all_set: boolean }).all_set, "a print face is missing");
    for (const [i, part] of printed.entries()) {
      const mesh = checkStl(await readFile(stl(i)));
      const solid = bodies.find((b) => b.name === part.body);
      expect(mesh.triangles > 0 && mesh.badEdges === 0, `${part.body}: the STL has ${mesh.badEdges} bad edges in ${mesh.triangles} triangles`);
      expect(solid !== undefined && near(mesh.volume / solid.volume, 1, 0.02), `${part.body}: the STL holds ${show(mesh.volume)} mm3, the solid ${show(solid?.volume ?? 0)}`);
      // Where a smooth skin was cut, its edge follows the cut to within a few thousandths of a millimetre.
      expect(near(mesh.minZ, 0, 0.005), `${part.body}: reaches ${mesh.minZ} mm below the bed`);
      expect(mesh.bedArea > 3, `${part.body}: only ${show(mesh.bedArea)} mm2 lies on the bed`);
    }
    return { plan, bodies, problems, ms };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function checkBodies(spec: TrainSpec, plan: BuildPlan, bodies: BodyMeasure[], expect: (ok: boolean, text: string) => void): void {
  const p = spec.params;
  const names = plan.parts.flatMap((part) => part.bodies).sort();
  const found = bodies.map((b) => b.name).sort();
  expect(JSON.stringify(names) === JSON.stringify(found), `bodies are ${found.join(", ")}; expected ${names.join(", ")}`);
  for (const b of bodies) expect(b.closed && b.volume > 0, `${b.name} is not a closed solid`);

  const all = (side: "min" | "max", axis: 0 | 1 | 2) => bodies.map((b) => b[side][axis]).reduce((a, v) => (side === "min" ? Math.min(a, v) : Math.max(a, v)));
  const size = sizes(spec);
  const width = Math.max(p.bodyWidth, size.axleLength) / 2;
  for (const [axis, label, low, high] of [[0, "X", -size.totalLength / 2, size.totalLength / 2], [1, "Y", -width, width], [2, "Z", 0, size.overallHeight]] as const) {
    expect(near(all("min", axis), low), `lowest ${label} is ${show(all("min", axis))}, not ${show(low)}`);
    expect(near(all("max", axis), high), `highest ${label} is ${show(all("max", axis))}, not ${show(high)}`);
  }

  const body = (name: string) => bodies.find((b) => b.name === name);
  const middle = (b: BodyMeasure, axis: 0 | 1 | 2) => (b.min[axis] + b.max[axis]) / 2;
  for (const name of WHEELS) {
    const wheel = body(name);
    if (!wheel) continue;
    expect(near(wheel.min[2], 0, 0.005), `${name} is at Z ${show(wheel.min[2])}, not on the groove floor`);
    expect(near(wheel.max[2], p.wheelDiameter), `${name} is ${show(wheel.max[2])} high`);
    expect(near(Math.abs(middle(wheel, 1)), p.gauge / 2), `${name} is off gauge: ${show(middle(wheel, 1))}`);
    expect(near(middle(wheel, 0), (name.includes("front") ? 1 : -1) * p.wheelbase / 2), `${name} is at X ${show(middle(wheel, 0))}`);
  }
  if (spec.options.coupler === "none") return;
  // A thin lip covers the magnet of the pressed coupler.
  const lip = spec.options.coupler === "magnet-press" ? 0.6 : 0;
  for (const [name, sign] of [[MAGNETS[0], 1], [MAGNETS[1], -1]] as const) {
    const magnet = body(name);
    expect(magnet !== undefined && near(middle(magnet, 2), p.couplerHeight), `${name} is not ${p.couplerHeight} high`);
    if (!magnet) continue;
    const face = sign === 1 ? magnet.max[0] : -magnet.min[0];
    expect(near(face, size.totalLength / 2 - lip), `${name} has its face at ${show(face)}`);
    expect(near(magnet.max[2] - magnet.min[2], p.magnetDiameter), `${name} has the wrong diameter`);
  }
  expect((spec.options.coupler === "magnet-screw") === (body(COUPLER_SCREWS[0]) !== undefined), "the magnet screws do not match the coupler option");
}
