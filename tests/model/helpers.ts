/** Checks of built pieces against their spec, with the real SolidCraft. Expected shapes come from a calculation of their own, never from the model. */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildCommands } from "../../model/index.ts";
import { build, MEASURE, readMeasure, type BodyMeasure } from "../../model/solidcraft.ts";
import { readGlb, type BodyMesh } from "../../server/glb.ts";
import { CATALOG, type ArchetypeId } from "../../shared/catalog.ts";
import { pointOn, routeLength, routesOf, type Pose } from "../../shared/routes.ts";
import { createSpec, validateSpec, type PieceSpec } from "../../shared/spec.ts";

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

const errors = (spec: PieceSpec): number => {
  const result = validateSpec(spec);
  return result.ok ? 0 : result.errors.length;
};

function mutate(spec: PieceSpec, random: Random, pinned: ReadonlySet<string>): PieceSpec {
  const type = CATALOG[spec.archetype];
  const keys = [...type.params, ...type.options].map((d) => d.key).filter((k) => !pinned.has(k));
  const key = keys[Math.floor(random() * keys.length)]!;
  const param = type.params.find((d) => d.key === key);
  if (param) {
    const steps = Math.round((param.max - param.min) / param.step);
    // The ends are tried often: they are where shapes break.
    const share = random() < 0.3 ? Math.round(random()) : random();
    return { ...spec, params: { ...spec.params, [key]: Math.min(param.max, Number((param.min + Math.round(share * steps) * param.step).toFixed(3))) } };
  }
  const option = type.options.find((d) => d.key === key)!;
  const value = option.type === "boolean" ? random() < 0.5 : option.type === "integer" ? option.min : option.values[Math.floor(random() * option.values.length)]!.value;
  return { ...spec, options: { ...spec.options, [key]: value } };
}

/** Changes other values until the validator accepts the pinned ones. Null when none is found: the value is then out of reach. */
export function settle(spec: PieceSpec, pinned: string[], random: Random): PieceSpec | null {
  let best = spec;
  let left = errors(best);
  for (let i = 0; left > 0 && i < 3000; i++) {
    const next = mutate(best, random, new Set(pinned));
    const count = errors(next);
    if (count <= left) [best, left] = [next, count];
  }
  return left === 0 ? best : null;
}

/** A valid spec with many values far from their defaults. */
export function randomSpec(archetype: ArchetypeId, random: Random): PieceSpec {
  let spec = createSpec(archetype);
  for (let i = 0; i < 60; i++) {
    const next = mutate(spec, random, new Set());
    if (errors(next) === 0) spec = next;
  }
  return spec;
}

/** Every parameter at both ends and every option value, each with as few other changes as the validator needs. */
export function extremes(archetype: ArchetypeId): { cases: { name: string; spec: PieceSpec }[]; unreachable: string[] } {
  const type = CATALOG[archetype];
  const base = createSpec(archetype);
  const random = seeded(11);
  const cases: { name: string; spec: PieceSpec }[] = [];
  const unreachable: string[] = [];
  const put = (name: string, key: string, spec: PieceSpec) => {
    const found = settle(spec, [key], random);
    if (found) cases.push({ name, spec: found });
    else unreachable.push(name);
  };
  for (const d of type.params) for (const value of [d.min, d.max]) if (value !== base.params[d.key]) put(`${d.key} ${value}`, d.key, { ...base, params: { ...base.params, [d.key]: value } });
  for (const d of type.options) for (const value of d.type === "enum" ? d.values.map((v) => v.value) : [true, false]) if (value !== base.options[d.key]) put(`${d.key} ${value}`, d.key, { ...base, options: { ...base.options, [d.key]: value } });
  return { cases, unreachable };
}

// ---------------------------------------------------------------- building

export interface Built {
  bodies: BodyMeasure[];
  meshes: Map<string, BodyMesh>;
}
export async function make(spec: PieceSpec): Promise<Built> {
  const folder = await mkdtemp(join(tmpdir(), "track-test-"));
  try {
    const path = join(folder, "m.glb");
    const { results } = await build(buildCommands(spec), { after: [MEASURE, { command: "file.export", params: { path, format: "glb", chord: 0.01, hierarchy: false } }] });
    return { bodies: readMeasure(results[0]), meshes: new Map(readGlb(await readFile(path)).map((m) => [m.name, m])) };
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 3 });
  }
}

type P3 = [number, number, number];
/** Is a point in a closed mesh? Counts how often a slanted line from it goes through the surface. */
export function insideMesh({ positions: v, indices }: BodyMesh, p: P3): boolean {
  const d: P3 = [0.3713906763541037, 0.5570860145311556, 0.7427813527082074];
  let hits = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [3 * indices[t]!, 3 * indices[t + 1]!, 3 * indices[t + 2]!];
    const e1: P3 = [v[b]! - v[a]!, v[b + 1]! - v[a + 1]!, v[b + 2]! - v[a + 2]!];
    const e2: P3 = [v[c]! - v[a]!, v[c + 1]! - v[a + 1]!, v[c + 2]! - v[a + 2]!];
    const h: P3 = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
    if (Math.abs(det) < 1e-12) continue;
    const s: P3 = [p[0] - v[a]!, p[1] - v[a + 1]!, p[2] - v[a + 2]!];
    const u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det;
    if (u < 0 || u > 1) continue;
    const q: P3 = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const w = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
    if (w < 0 || u + w > 1) continue;
    if ((e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det > 0) hits++;
  }
  return hits % 2 === 1;
}

/**
 * Should there be material at this point? Worked out from the centre lines alone. Null where it is too close to a surface,
 * a bevel or a widened groove to say.
 */
export function expected(spec: PieceSpec, [x, y, z]: P3): boolean | null {
  const p = spec.params;
  const { routes, ends } = routesOf(spec);
  const [W, H, g, d, gs] = [p["trackWidth"]! / 2, p["trackHeight"]!, p["grooveWidth"]! / 2, p["grooveDepth"]!, p["grooveSpacing"]! / 2];
  const under = spec.options["both"] === true;
  const ramp = spec.archetype === "ramp";
  const solid = ramp && spec.options["base"] === "solid";
  const near = ramp ? 0.9 : 0.25;
  let unsure = false;
  /** Is the value above the limit? Too close: no answer. */
  const over = (value: number, limit: number, band = near): boolean => {
    if (Math.abs(value - limit) < band) unsure = true;
    return value > limit;
  };
  const frame = (e: Pose): [number, number] => [(x - e.x) * Math.cos(e.angle) + (y - e.y) * Math.sin(e.angle), (y - e.y) * Math.cos(e.angle) - (x - e.x) * Math.sin(e.angle)];

  let body = false;
  let groove = false;
  for (const r of routes) {
    const total = routeLength(r);
    // The nearest place on the centre line, seen from above.
    let best = { s: 0, d: Infinity };
    for (let s = 0; s <= total; s += total / 200) {
      const q = pointOn(r, s);
      const dist = Math.hypot(q.x - x, q.y - y);
      if (dist < best.d) best = { s, d: dist };
    }
    for (let width = total / 200; width > 1e-4; width /= 2)
      for (const s of [best.s - width, best.s + width]) {
        if (s < 0 || s > total) continue;
        const q = pointOn(r, s);
        const dist = Math.hypot(q.x - x, q.y - y);
        if (dist < best.d) best = { s, d: dist };
      }
    const at = pointOn(r, best.s);
    const [ahead, off] = frame(at);
    // Beyond an end the nearest point is the end itself.
    if (Math.abs(ahead) > 0.02) {
      if (Math.abs(ahead) < 0.3 && Math.abs(off) < W + 0.3) unsure = true;
      continue;
    }
    if (Math.min(best.s, total - best.s) < 0.3 && Math.abs(off) < W + 0.3) unsure = true;
    if (over(Math.abs(off), W)) continue;
    // A slope is measured square to itself.
    const next = pointOn(r, Math.min(total, best.s + 0.5));
    const before = pointOn(r, Math.max(0, best.s - 0.5));
    const tilt = Math.cos(Math.atan2(next.z - before.z, Math.hypot(next.x - before.x, next.y - before.y)));
    const top = at.z + H;
    const depth = (top - z) * tilt;
    if (depth < 0) { over(-depth, 0); continue; }
    if (!solid && over(depth, H)) continue;
    if (solid && over(-z, 0)) continue;
    over(depth, 0);
    const bevel = p["edgeBevel"]! + p["grooveBevel"]! + near;
    if (W - Math.abs(off) < bevel && (depth < bevel || H - depth < bevel)) unsure = true;
    body = true;
    const wide = Math.abs(Math.abs(off) - gs);
    // The grooves widen evenly over the last 4 mm.
    const limit = g + p["grooveFlare"]! * Math.max(0, 1 - Math.min(best.s, total - best.s) / 4);
    const inTop = !over(depth, d);
    const inLow = under && !over(H - depth, d);
    if (inTop || inLow) {
      const rim = (inTop && depth < p["grooveBevel"]! + near) || (inLow && H - depth < p["grooveBevel"]! + near);
      if (Math.abs(wide - limit) < near || (rim && wide > limit && wide < limit + p["grooveBevel"]! + near)) unsure = true;
      if (wide <= limit) groove = true;
    }
  }
  // The two tracks of a double straight are one wide piece.
  if (spec.archetype === "double" && !body) {
    const lane = p["spacing"]!;
    if (x > 0.3 && x < p["length"]! - 0.3 && y > W + 0.3 && y < lane - W - 0.3 && z > 0.3 && z < H - 0.3) return true;
    if (x > -0.3 && x < p["length"]! + 0.3 && y > W - 0.3 && y < lane - W + 0.3 && z > -0.3 && z < H + 0.3) return null;
  }
  let added = false;
  let cut = false;
  for (const e of ends) {
    if (spec.archetype === "buffer" && e.id === "B") continue;
    const [ahead, side] = frame(e.pose);
    const level = z - e.pose.z;
    const inHeight = level > 0 && level < H;
    if (e.join === "peg") {
      const [R, n, q] = [p["pegDiameter"]! / 2, p["pegNeck"]! / 2, p["pegReach"]!];
      const inside = Math.hypot(ahead - q, side) < R || (ahead > -0.5 && ahead < q && Math.abs(side) < n);
      const edge = Math.min(Math.abs(Math.hypot(ahead - q, side) - R), ahead > -1 && ahead < q ? Math.abs(Math.abs(side) - n) : 9);
      if (ahead > -0.6 && (edge < 0.7 || Math.abs(level) < 0.6 || Math.abs(level - H) < 0.6) && Math.hypot(ahead - q, side) < q + R + 1) unsure = true;
      if (inside && inHeight && ahead > 0) added = true;
    }
    if (e.join === "socket") {
      const [R, n, q] = [p["socketDiameter"]! / 2, p["slotWidth"]! / 2, p["socketReach"]!];
      const back = -ahead;
      const hole = Math.hypot(back - q, side);
      if (back > -0.5 && back < q + R + 0.5 && (Math.abs(hole - R) < 0.3 || (back < q && Math.abs(side) > n - 0.3 && Math.abs(side) < n + 1.2 && hole > R - 0.3))) unsure = true;
      const within = hole < R || (back > 0 && back < q && Math.abs(side) < n);
      if (within) {
        if (!ramp) cut = true;
        else if (level > 0.5) cut = true;
        else if (level > -H - 1) unsure = true;
      }
    }
    // Room for the corner of the next piece.
    if (ends.length > 2 && ahead > -0.3 && ahead < 60 && Math.abs(side) < W + 0.8) {
      if (ahead < 0.3 || Math.abs(side) > W + 0.2) unsure = true;
      cut = true;
    }
  }
  if (unsure) return null;
  return added || (body && !groove && !cut);
}

export interface Audit {
  tested: number;
  material: number;
  wrong: string[];
}
/** Compares many random points with the calculation. */
export function audit(spec: PieceSpec, mesh: BodyMesh, points: number, seed = 1): Audit {
  const random = seeded(seed);
  const [min, max]: [P3, P3] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  mesh.positions.forEach((v, i) => { const k = (i % 3) as 0; min[k] = Math.min(min[k], v); max[k] = Math.max(max[k], v); });
  const { routes, ends } = routesOf(spec);
  const out: Audit = { tested: 0, material: 0, wrong: [] };
  for (let i = 0; i < points * 4 && out.tested < points; i++) {
    let p: P3;
    if (i % 8 === 5) {
      // Close to an end face, where the grooves widen.
      const e = ends[Math.floor(random() * ends.length)]!.pose;
      const [back, off] = [-random() * 5, (random() < 0.5 ? -1 : 1) * (spec.params["grooveSpacing"]! / 2 + (random() - 0.5) * 12)];
      p = [e.x + back * Math.cos(e.angle) - off * Math.sin(e.angle), e.y + back * Math.sin(e.angle) + off * Math.cos(e.angle), e.z + random() * spec.params["trackHeight"]!];
    } else if (i % 4 === 0) p = [0, 1, 2].map((k) => min[k as 0] - 1 + random() * (max[k as 0] - min[k as 0] + 2)) as P3;
    else if (i % 4 === 1) {
      // Around the ends, where pegs, sockets and corners are.
      const e = ends[Math.floor(random() * ends.length)]!.pose;
      p = [e.x + (random() - 0.5) * 50, e.y + (random() - 0.5) * 50, e.z + random() * spec.params["trackHeight"]!];
    } else {
      const r = routes[Math.floor(random() * routes.length)]!;
      const q = pointOn(r, random() * routeLength(r));
      const off = (random() - 0.5) * (spec.params["trackWidth"]! + 4);
      p = [q.x - Math.sin(q.angle) * off, q.y + Math.cos(q.angle) * off, q.z + random() * (spec.params["trackHeight"]! + 1)];
    }
    const want = expected(spec, p);
    if (want === null) continue;
    out.tested++;
    if (want) out.material++;
    if (insideMesh(mesh, p) !== want && out.wrong.length < 12) out.wrong.push(`${want ? "missing" : "extra"} at ${p.map((v) => v.toFixed(2)).join(", ")}`);
  }
  return out;
}

// ---------------------------------------------------------------- STL files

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
