/** Checks of a built vehicle against its spec, with the real SolidCraft. Expected numbers come from the spec, never from the model. */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CATALOG, MIN_WALL, type ArchetypeId } from "../../shared/catalog.ts";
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

type Narrowed = Record<string, [number, number] | string | number | boolean>;
const TIGHT_CORNERS: Narrowed = { cornerRadius: [7, 12], windscreenAngle: [76, 86] };
/** Regions where shapes have broken before, by vehicle type: ranges for parameters and fixed options. */
const HARD: Partial<Record<ArchetypeId, Narrowed[]>> = {
  steam: [{ boilerDiameter: [12, 18], domeDiameter: [10, 16], domes: 1 }, { chimneyDiameter: [9, 16] }],
  shunter: [{ cornerRadius: [7, 12], bonnetAngle: [45, 60] }],
  diesel: [TIGHT_CORNERS, { noseLength: [0, 3], doubleCab: true }],
  electric: [{ ...TIGHT_CORNERS, windowHeight: [9, 16] }, { pantographs: 2, pantographState: "folded", bodyLength: [45, 60] }],
  streamliner: [{ printClearance: [0.5, 0.6] }, { noseLength: [8, 14], tailLength: [0, 6] }],
  tram: [{ ...TIGHT_CORNERS, windowHeight: [8, 16] }, { pickup: "pole", pickupHeight: [3, 4.5] }],
  tender: [{ load: "wood", loadHeight: [0, 3], height: [27, 36] }, { load: "coal", loadHeight: [0, 3], height: [27, 36] }],
  flat: [{ couplerHeight: [9, 11.5], underbodyHeight: [4, 6] }, { load: "pipes", loadHeight: [3, 8] }],
  gondola: [{ load: "gravel", height: [25, 34], wallAngle: [60, 80] }, { load: "barrels", height: [25, 32], cornerRadius: [6, 12] }],
  boxcar: [{ couplerWall: [2, 3], underbodyHeight: [5, 8] }, { cornerRadius: [8, 12], edgeRadius: [1, 1.3] }],
  tanker: [{ tankDiameter: [14, 22], domeDiameter: [10, 18] }, { bands: 3, ladder: true }],
  hopper: [{ load: "gravel", hopperAngle: [30, 45] }, { rimHeight: [3, 5], wallThickness: [4, 6] }],
  coach: [{ cornerRadius: [6, 12], doors: true }, { hollow: false, height: [33, 40] }],
  log: [{ printClearance: [0.35, 0.6] }, { stakeAngle: [75, 82] }],
};

/** Random vehicles inside the regions of `HARD`. */
export function hardSpecs(archetype: ArchetypeId, random: Random, count: number): TrainSpec[] {
  const type = CATALOG[archetype];
  const regions = HARD[archetype] ?? [];
  const found: TrainSpec[] = [];
  for (let i = 0; found.length < count && i < 4 * count; i++) {
    const region = regions[i % regions.length]!;
    const spec = randomSpec(archetype, random);
    const [params, options] = [{ ...spec.params }, { ...spec.options }];
    for (const [key, want] of Object.entries(region)) {
      const def = type.params.find((d) => d.key === key);
      if (def && Array.isArray(want)) params[key] = Number((want[0] + Math.round((random() * (want[1] - want[0])) / def.step) * def.step).toFixed(3));
      else options[key] = want as string | number | boolean;
    }
    const settled = settle({ ...spec, params, options }, Object.keys(region), random);
    if (settled) found.push(settled);
  }
  return found;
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
  /** Separate lumps of material. A closed body can still be several of them. */
  pieces: number;
}

/** Reads a binary STL and checks that it is closed and consistently oriented. */
export function checkStl(data: Buffer): MeshReport {
  const triangles = data.readUInt32LE(80);
  const ids = new Map<string, number>();
  const edges = new Map<string, number>();
  const shares: [corner: number, volume: number][] = [];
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
    const share = (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    volume += share;
    shares.push([ia, share]);
    minZ = Math.min(minZ, a[2], b[2], c[2]);
    if (Math.max(Math.abs(a[2]), Math.abs(b[2]), Math.abs(c[2])) < 1e-3) bedArea += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
  }
  // Join the corners of every triangle, then add up each connected surface. Cavities have a negative volume.
  const root = Array.from({ length: ids.size }, (_, i) => i);
  const find = (i: number): number => {
    while (root[i] !== i) i = root[i] = root[root[i]!]!;
    return i;
  };
  for (const edge of edges.keys()) {
    const [from, to] = edge.split(",").map(Number) as [number, number];
    root[find(from)] = find(to);
  }
  const volumes = new Map<number, number>();
  for (const [corner, part] of shares) volumes.set(find(corner), (volumes.get(find(corner)) ?? 0) + part);
  const pieces = [...volumes.values()].filter((v) => v > 0).length;
  let badEdges = 0;
  for (const [edge, count] of edges) {
    const [from, to] = edge.split(",");
    if (from === to || count !== 1 || edges.get(`${to},${from}`) !== 1) badEdges++;
  }
  return { triangles, badEdges, volume, minZ, bedArea, pieces };
}

/** Area above the bed that faces down flatter than 45 degrees, for a part in its printing position. */
export function steepOverhang(data: Buffer): number {
  let area = 0;
  for (let t = 0; t < data.readUInt32LE(80); t++) {
    const [a, b, c] = [0, 1, 2].map((i) => [0, 4, 8].map((o) => data.readFloatLE(84 + t * 50 + 12 + i * 12 + o)));
    const [u, v] = [b!, c!].map((q) => q.map((e, k) => e - a![k]!));
    const n = [u![1]! * v![2]! - u![2]! * v![1]!, u![2]! * v![0]! - u![0]! * v![2]!, u![0]! * v![1]! - u![1]! * v![0]!];
    const double = Math.hypot(...n);
    if (n[2]! < -0.715 * double && Math.min(a![2]!, b![2]!, c![2]!) > 0.3) area += double / 2;
  }
  return area;
}

type Point = [number, number, number];

/** Parts whose acute edges lie against a neighbour, where nobody can touch them: inside a body, flush in the nose, or on the deck. */
const HIDDEN_EDGES = /^windows|windscreen|band/i;
/** Parts whose top, with ribs of 1 mm on it, another one covers, or whose printing face meets a neighbour. */
const COVERED = /^(Cab|Body|Lower body|Upper body)$/;
const MATED = /^(Nose|Tail)$/;

/**
 * What is too thin or too sharp in one printed part, as it lies on the bed. Walls that the user sizes directly may be as thin
 * as asked for: the wall around the magnet, and the ribs of a gondola.
 */
export function flaws(spec: TrainSpec, body: string, data: Buffer): string[] {
  const p = spec.params;
  const asked = body === "Chassis" && spec.options.coupler !== "none" ? p.couplerWall : body === "Ribs" ? p["ribDepth"]! + 0.6 : MIN_WALL;
  const found: string[] = [];
  const thin = tooThin(data, Math.min(LEAST_WALL, asked - 0.1));
  if (thin) found.push(`${body}: ${show(thin.thickness)} mm thin over ${thin.area.toFixed(0)} mm2, at ${thin.at.map((v) => v.toFixed(1)).join(", ")} on the bed`);
  let top = -Infinity;
  for (let i = 0; i < data.readUInt32LE(80) * 3; i++) top = Math.max(top, data.readFloatLE(84 + Math.floor(i / 3) * 50 + 20 + (i % 3) * 12));
  const sharp = HIDDEN_EDGES.test(body) ? undefined : sharpEdges(data).find((e) => !(COVERED.test(body) && e.at[2] > top - 1.05) && !(MATED.test(body) && e.at[2] < 0.05));
  if (sharp) found.push(`${body}: an edge of ${show(sharp.angle)} degrees, ${show(sharp.length)} mm long, at ${sharp.at.map((v) => v.toFixed(1)).join(", ")} on the bed`);
  return found;
}

/** Outer edges sharper than `limit` degrees, longest first. Connected edges count together, and bits below 1 mm not at all. */
export function sharpEdges(data: Buffer, limit = 44): { angle: number; length: number; at: Point }[] {
  const sides = new Map<string, { n: Point; mid: Point; a: Point; b: Point }>();
  const found: { angle: number; length: number; at: Point; ends: string[] }[] = [];
  for (let t = 0; t < data.readUInt32LE(80); t++) {
    const c = [0, 1, 2].map((i) => [0, 4, 8].map((o) => data.readFloatLE(84 + t * 50 + 12 + i * 12 + o)) as Point) as [Point, Point, Point];
    const [u, v] = [c[1], c[2]].map((q) => q.map((e, k) => e - c[0][k]!) as Point) as [Point, Point];
    const n: Point = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const size = Math.hypot(...n);
    // Triangles less than 0.02 mm high are folds and stitches of the mesher, and point anywhere.
    const longest = Math.max(...[[0, 1], [1, 2], [2, 0]].map(([i, j]) => Math.hypot(...[0, 1, 2].map((k) => c[i!]![k]! - c[j!]![k]!))));
    if (size < 0.02 * longest) continue;
    const unit = n.map((e) => e / size) as Point;
    const mid = [0, 1, 2].map((k) => (c[0][k]! + c[1][k]! + c[2][k]!) / 3) as Point;
    for (let i = 0; i < 3; i++) {
      const [a, b] = [c[i]!, c[(i + 1) % 3]!];
      const other = sides.get(`${b.join()}|${a.join()}`);
      if (!other) {
        sides.set(`${a.join()}|${b.join()}`, { n: unit, mid, a, b });
        continue;
      }
      // Convex where the neighbour falls away behind this face
      if (unit.reduce((sum, e, k) => sum + e * (other.mid[k]! - a[k]!), 0) > -1e-6) continue;
      const angle = 180 - (Math.acos(Math.max(-1, Math.min(1, unit.reduce((sum, e, k) => sum + e * other.n[k]!, 0)))) * 180) / Math.PI;
      if (angle < limit) found.push({ angle, length: Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), at: a, ends: [a.join(), b.join()] });
    }
  }
  const chains: typeof found = [];
  for (const edge of found) {
    const joined = chains.filter((c) => c.ends.some((e) => edge.ends.includes(e)));
    for (const c of joined) {
      chains.splice(chains.indexOf(c), 1);
      edge.length += c.length;
      edge.angle = Math.min(edge.angle, c.angle);
      edge.ends.push(...c.ends);
    }
    chains.push(edge);
  }
  return chains.filter((c) => c.length >= 1).sort((a, b) => b.length - a.length);
}

/** Least wall across the layers of a print: the app's own MIN_WALL, less the error of a mesh. A nozzle of 0.4 mm needs that. */
const LEAST_WALL = 1.13;
/** Ridges and steps no higher than this may be narrower. */
const RELIEF = 0.65;
/** Least thickness along the print's height, where a layer is 0.2 mm. */
const LEAST_FLOOR = 0.77;

/**
 * The thinnest place between two nearly parallel surfaces of a part that lies on the bed, found with rays from points
 * spread over the mesh straight into the material. Null when nothing is too thin. Edges that taper off do not count, nor do
 * places smaller than `patch` mm2 together.
 */
export function tooThin(data: Buffer, wall = LEAST_WALL, patch = 3): { thickness: number; area: number; at: Point } | null {
  const limit = wall;
  const count = data.readUInt32LE(80);
  const corners = Array.from({ length: count }, (_, t) => [0, 1, 2].map((i) => [0, 4, 8].map((o) => data.readFloatLE(84 + t * 50 + 12 + i * 12 + o)) as Point) as [Point, Point, Point]);
  const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const faces = corners.map(([a, b, c]) => {
    const [u, v] = [minus(b, a), minus(c, a)];
    const n = cross(u, v);
    const double = Math.hypot(...n);
    const box = [0, 1, 2].flatMap((k) => [Math.min(a[k]!, b[k]!, c[k]!), Math.max(a[k]!, b[k]!, c[k]!)]);
    return { a, u, v, area: double / 2, n: n.map((e) => e / (double || 1)) as Point, box };
  });
  // Faces by the 2 mm cubes they pass, so that a short ray meets only its neighbours.
  const cube = (v: number) => Math.floor(v / 2);
  const cubes = new Map<number, typeof faces>();
  const eachCube = (box: number[], visit: (key: number) => void) => {
    for (let x = cube(box[0]!); x <= cube(box[1]!); x++)
      for (let y = cube(box[2]!); y <= cube(box[3]!); y++) for (let z = cube(box[4]!); z <= cube(box[5]!); z++) visit(((x + 512) * 1024 + y + 512) * 1024 + z + 512);
  };
  for (const f of faces)
    eachCube(f.box, (key) => {
      const list = cubes.get(key);
      if (list) list.push(f);
      else cubes.set(key, [f]);
    });
  /** Distance along `d` from `p` to the first face, if that lies nearly parallel to where the ray started. */
  const through = (p: Point, d: Point, reach = limit, any = false): number => {
    let [nearest, facing] = [reach, 0];
    const far: Point = [p[0] + d[0] * reach, p[1] + d[1] * reach, p[2] + d[2] * reach];
    const near = new Set<(typeof faces)[number]>();
    eachCube([0, 1, 2].flatMap((k) => [Math.min(p[k]!, far[k]!), Math.max(p[k]!, far[k]!)]), (key) => cubes.get(key)?.forEach((f) => near.add(f)));
    for (const f of near) {
      const h = cross(d, f.v);
      const det = dot(f.u, h);
      if (Math.abs(det) < 1e-12) continue;
      const s = minus(p, f.a);
      const x = dot(s, h) / det;
      const q = cross(s, f.u);
      const y = dot(d, q) / det;
      const t = dot(f.v, q) / det;
      if (x < 0 || y < 0 || x + y > 1 || t < 1e-3 || t >= nearest) continue;
      [nearest, facing] = [t, dot(f.n, d)];
    }
    return facing > (any ? 0 : 0.97) ? nearest : Infinity;
  };
  let [area, thickness, at] = [0, Infinity, [0, 0, 0] as Point];
  /** One ray for each `share` mm2, whether that is part of a triangle or many small ones. */
  const share = 0.7;
  let due = share / 2;
  for (const f of faces) {
    due -= f.area;
    if (due > 0) continue;
    const rays = Math.ceil(-due / share + 1e-9);
    due += rays * share;
    for (let i = 0; i < rays; i++) {
      // Points spread evenly over the triangle (the R2 sequence, folded into it)
      let [r, s] = [(0.5 + 0.7548776662 * i) % 1, (0.35 + 0.5698402909 * i) % 1];
      if (r + s > 1) [r, s] = [1 - r, 1 - s];
      const p = [0, 1, 2].map((k) => f.a[k]! + r * f.u[k]! + s * f.v[k]! - 1e-4 * f.n[k]!) as Point;
      const t = through(p, f.n.map((e) => -e) as Point);
      if (t >= (Math.abs(f.n[2]) > 0.8 ? LEAST_FLOOR : wall)) continue;
      // Shallow relief, such as the ridge between two grooves, stands on solid material: its top is near.
      const middle = [0, 1, 2].map((k) => p[k]! - (f.n[k]! * t) / 2) as Point;
      const aside = cross(f.n, Math.abs(f.n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]);
      const size = Math.hypot(...aside);
      const one = aside.map((e) => e / size) as Point;
      const two = cross(f.n, one);
      if ([one, two].some((w) => [1, -1].some((sign) => through(middle, w.map((e) => e * sign) as Point, RELIEF, true) < RELIEF))) continue;
      area += share;
      if (t < thickness) [thickness, at] = [t, p];
    }
  }
  return area >= patch ? { thickness, area, at } : null;
}

/** Thickness of each piece of material that a line through a mesh passes. */
export function slabs(data: Buffer, from: Point, way: Point): number[] {
  const hits: number[] = [];
  for (let t = 0; t < data.readUInt32LE(80); t++) {
    const [a, b, c] = [0, 1, 2].map((i) => [0, 4, 8].map((o) => data.readFloatLE(84 + t * 50 + 12 + i * 12 + o)) as Point) as [Point, Point, Point];
    const [u, v, s] = [b, c, from].map((q) => q.map((e, k) => e - a[k]!) as Point) as [Point, Point, Point];
    const cross = (p: Point, q: Point): Point => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const dot = (p: Point, q: Point) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const h = cross(way, v);
    const det = dot(u, h);
    if (Math.abs(det) < 1e-12) continue;
    const [x, q] = [dot(s, h) / det, cross(s, u)];
    const y = dot(way, q) / det;
    if (x >= 0 && y >= 0 && x + y <= 1) hits.push(dot(v, q) / det);
  }
  const sorted = hits.sort((a, b) => a - b).filter((d, i, all) => i === 0 || d - all[i - 1]! > 1e-5);
  return Array.from({ length: Math.floor(sorted.length / 2) }, (_, i) => sorted[2 * i + 1]! - sorted[2 * i]!);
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

/** Builds a spec and returns everything that is wrong with the result. `walls` also looks for places too thin to print, for shapes whose sizes are sensible. */
export async function check(spec: TrainSpec, o: { save?: string; walls?: boolean } = {}): Promise<Checked> {
  const plan = buildCommands(spec);
  const folder = await mkdtemp(join(tmpdir(), "train-test-"));
  try {
    const printed = plan.parts.filter((p) => p.printable);
    const stl = (i: number) => join(folder, `${i}.stl`);
    const exclude = plan.intendedOverlaps.map((o) => [o.a, o.b, o.reason]);
    const moving = [...WHEELS, ...AXLES].map((body) => [CHASSIS, body]);
    const { results, ms, nudged } = await patiently(() => build(plan, {
      ...(o.save ? { save: o.save } : {}),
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

    type Clash = { interferences: { a: string; b: string; intent: string }[]; unchecked: { a: string; b: string }[]; budget_exceeded?: boolean; truncated?: boolean };
    let clash = results[1] as Clash;
    if (clash.unchecked.length > 0) {
      // Parts that touch along nearly the same curve can defeat the kernel. A hair apart they can be compared, and a real overlap stays one.
      const pairs = clash.unchecked;
      const lifted = pairs.map(({ b }, i): Command => ({ command: "solid.move", params: { name: `Lift ${i}`, bodies: [b], copy: true, translate: [0, 0, 0.01], body_names: [`Lifted ${i}`] } }));
      const again = await patiently(() => build(plan, { after: [...lifted, ...pairs.map(({ a }, i): Command => ({ command: "inspect.interference", params: { bodies: [`Lifted ${i}`], against: [a] } }))] }));
      const second = again.results.slice(lifted.length) as Clash[];
      clash = { ...clash, interferences: [...clash.interferences, ...second.flatMap((s) => s.interferences)], unchecked: second.flatMap((s) => s.unchecked) };
    }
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
      expect(mesh.pieces === 1, `${part.body} falls into ${mesh.pieces} pieces`);
      if (o.walls && part.role !== "cargo") problems.push(...flaws(spec, part.body, await readFile(stl(i))));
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
  // A magnet without a screw sits behind a closed front.
  const lip = spec.options.coupler === "magnet-press" ? 1.2 : 0;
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
