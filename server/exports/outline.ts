/** The outline of parts seen from one side, from meshes that are finer than any machine here can cut. */
import { booleanOpD, ClipType, EndType, FillRule, inflatePathsD, JoinType, unionD, type PathsD } from "clipper2-ts";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { rebuild } from "../../model/solidcraft.ts";
import type { Design } from "../builds.ts";
import { readGlb, weld, type BodyMesh } from "../glb.ts";
import { along, area, circle, distance, fitArcs, flatten, inside, type P2, type Path } from "./drawing.ts";
import { cancel, withFolder } from "./types.ts";

/** Chord tolerance the meshes for outlines should have. */
export const FINE = 0.005;
const TOLERANCE = 0.006;
/** Slits and slivers narrower than twice this are closed. They come from the mesh, not from the design. */
const CLEAN = 0.01;

/** The rim of all triangles that face the viewer. In a closed body it winds around every covered point at least once. */
function rim({ positions, indices }: BodyMesh, project: (x: number, y: number, z: number) => P2): PathsD {
  const { ids, count } = weld(positions);
  const points: P2[] = [];
  ids.forEach((id, i) => { points[id] ??= project(positions[3 * i]!, positions[3 * i + 1]!, positions[3 * i + 2]!); });
  const edges = new Map<number, number>();
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [ids[indices[t]!]!, ids[indices[t + 1]!]!, ids[indices[t + 2]!]!];
    const [p, q, r] = [points[a]!, points[b]!, points[c]!];
    // Walls seen edge-on would only add slivers. Without them the rim still consists of closed loops.
    const seen = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    if (seen <= 1e-3 * Math.max(distance(p, q), distance(q, r), distance(r, p)) ** 2 && seen < 1e-3) continue;
    for (const [from, to] of [[a, b], [b, c], [c, a]] as const) {
      const back = edges.get(to * count + from) ?? 0;
      if (back > 1) edges.set(to * count + from, back - 1);
      else if (back === 1) edges.delete(to * count + from);
      else edges.set(from * count + to, (edges.get(from * count + to) ?? 0) + 1);
    }
  }
  const next = new Map<number, number[]>();
  for (const [key, times] of edges) for (let i = 0; i < times; i++) next.set(Math.floor(key / count), [...(next.get(Math.floor(key / count)) ?? []), key % count]);
  const loops: PathsD = [];
  for (const [start, out] of next)
    while (out.length) {
      const loop: PathsD[number] = [];
      for (let at = start; ; ) {
        loop.push({ x: points[at]![0], y: points[at]![1] });
        const to = next.get(at)?.pop();
        if (to === undefined || to === start) break;
        at = to;
      }
      if (loop.length > 2) loops.push(loop);
    }
  return loops;
}

/** Moves outlines and holes outwards into the waste by `by`, so that a cut of twice that width leaves the true size. */
export function widen(paths: Path[], by: number): Path[] {
  const polygons = paths.map((p) => flatten(p, 0.002).map(([x, y]) => ({ x, y })));
  const wide = inflatePathsD(polygons, by, JoinType.Round, EndType.Polygon, 2, 6, 0.002);
  return wide.map((p) => toPath(p.map(({ x, y }): P2 => [x, y])));
}

/** The meshes of all bodies of a design, fine enough for outlines. */
export const fineMeshes = (design: Design, signal: AbortSignal | undefined, chord = FINE): Promise<Map<string, BodyMesh>> => withFolder(async (folder) => {
  const path = join(folder, "mesh.glb");
  await rebuild(design.sc, {}, { after: [{ command: "file.export", params: { path, format: "glb", chord, hierarchy: false } }], ...cancel(signal) });
  return new Map(readGlb(await readFile(path)).map((m) => [m.name, m]));
});

/** Leaves out openings narrower than `width`, which no cutter makes, and the islands in them. */
export function cuttable({ outer, holes }: { outer: Path[]; holes: Path[] }, width: number): { outer: Path[]; holes: Path[] } {
  const wide = (hole: Path) => inflatePathsD([flatten(hole, 0.01).map(([x, y]) => ({ x, y })).reverse()], -width / 2, JoinType.Miter, EndType.Polygon, 2, 6).length > 0;
  const ringWide = (hole: Path): boolean => {
    // The width that counts is that of the gap around an island, such as a pin in its hole.
    const polygon = flatten(hole, 0.01);
    const islands = outer.filter((o) => inside(along(o.segments[0]!, 0.5), polygon)).map((o) => flatten(o, 0.01));
    if (!islands.length) return wide(hole);
    const gap = booleanOpD(ClipType.Difference, [polygon.map(([x, y]) => ({ x, y }))], islands.map((i) => i.map(([x, y]) => ({ x, y }))), FillRule.NonZero, 6);
    return inflatePathsD(gap, -width / 2, JoinType.Miter, EndType.Polygon, 2, 6).length > 0;
  };
  const kept = holes.filter(ringWide);
  const closed = holes.filter((h) => !kept.includes(h)).map((h) => flatten(h, 0.01));
  return { outer: outer.filter((o) => !closed.some((h) => inside(along(o.segments[0]!, 0.5), h))), holes: kept };
}

/** What one body covers, seen square to the drawing axes. */
export function shadow(body: BodyMesh, project: (x: number, y: number, z: number) => P2): PathsD {
  return unionD(rim(body, project), FillRule.NonZero, 6);
}

/** Closed outer outlines and holes of the shadows together, made of lines and arcs. */
export function outline(shadows: PathsD[]): { outer: Path[]; holes: Path[] } {
  let paths = unionD(shadows.flat(), FillRule.NonZero, 6);
  for (const by of [CLEAN, -2 * CLEAN, CLEAN]) paths = inflatePathsD(paths, by, JoinType.Miter, EndType.Polygon, 4, 6);
  return nest(paths.map((p) => toPath(p.map(({ x, y }): P2 => [x, y]))).filter((p) => Math.abs(area(p)) > 0.01));
}

/** Joins closed rings (holes by the even-odd rule) with added pieces, closing the hairline between them. */
export function addMaterial(rings: P2[][], pieces: P2[][]): P2[][] {
  const paths = (list: P2[][]): PathsD => list.map((p) => p.map(([x, y]) => ({ x, y })));
  let result = booleanOpD(ClipType.Union, paths(rings), paths(pieces), FillRule.EvenOdd, 6);
  for (const by of [CLEAN, -CLEAN]) result = inflatePathsD(result, by, JoinType.Miter, EndType.Polygon, 4, 6);
  return result.map((p) => p.map(({ x, y }): P2 => [x, y]));
}

/** Leaves out corners in the middle of straight sides, where mesh triangles happen to meet. */
function withoutMidpoints(corners: P2[]): P2[] {
  const kept: P2[] = [];
  corners.forEach((p, i) => {
    const [before, after] = [kept.at(-1) ?? corners.at(-1)!, corners[(i + 1) % corners.length]!];
    const length = distance(before, after);
    const off = length < 1e-9 ? 1 : Math.abs((after[0] - before[0]) * (p[1] - before[1]) - (after[1] - before[1]) * (p[0] - before[0])) / length;
    if (off > 2e-4) kept.push(p);
  });
  return kept.length > 2 ? kept : corners;
}

/** Recovers lines, arcs and circles from a finely divided polygon. */
export function toPath(corners: P2[]): Path {
  const polygon = withoutMidpoints(corners);
  const n = polygon.length;
  const centre: P2 = [0, 1].map((k) => (Math.min(...polygon.map((p) => p[k]!)) + Math.max(...polygon.map((p) => p[k]!))) / 2) as P2;
  const radii = polygon.map((p) => distance(p, centre));
  const radius = Math.max(...radii);
  if (n > 8 && radius - Math.min(...radii) < TOLERANCE) return circle(centre, radius);
  // Start at the sharpest corner, so that no line or arc is divided there.
  let [start, sharpest] = [0, -1];
  for (let i = 0; i < n; i++) {
    const [p, q, r] = [polygon[(i + n - 1) % n]!, polygon[i]!, polygon[(i + 1) % n]!];
    const turn = Math.abs(Math.atan2((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]), (q[0] - p[0]) * (r[0] - q[0]) + (q[1] - p[1]) * (r[1] - q[1])));
    if (turn > sharpest) [start, sharpest] = [i, turn];
  }
  return { closed: true, segments: fitArcs([...polygon.slice(start), ...polygon.slice(0, start + 1)], TOLERANCE) };
}

/** Sorts closed paths into outer outlines and holes. Outer ones run counterclockwise, holes clockwise. */
export function nest(paths: Path[]): { outer: Path[]; holes: Path[] } {
  const polygons = paths.map((p) => flatten(p, 0.01));
  const outer: Path[] = [];
  const holes: Path[] = [];
  paths.forEach((path, i) => {
    const probe = along(path.segments[0]!, 0.5);
    const isHole = polygons.filter((polygon, j) => j !== i && inside(probe, polygon)).length % 2 === 1;
    const backwards = area(path) > 0 === isHole;
    (isHole ? holes : outer).push(backwards ? { closed: true, segments: path.segments.toReversed().map((s) => ({ a: s.b, b: s.a, bulge: -s.bulge })) } : path);
  });
  return { outer, holes };
}

export interface Plane {
  origin: [number, number, number];
  /** Unit vectors at right angles: the drawing's axes. */
  x: [number, number, number];
  y: [number, number, number];
}

/** Closed polygons where a plane cuts a closed mesh. */
export function section({ positions, indices }: BodyMesh, { origin, x, y }: Plane): P2[][] {
  const { ids, count } = weld(positions);
  const normal = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const height = new Float64Array(count);
  const flat: P2[] = [];
  ids.forEach((id, i) => {
    if (flat[id]) return;
    const p = [0, 1, 2].map((k) => positions[3 * i + k]! - origin[k]!) as [number, number, number];
    const dot = (v: number[]) => p[0] * v[0]! + p[1] * v[1]! + p[2] * v[2]!;
    // A corner exactly on the plane counts as just above it.
    height[id] = dot(normal) || 1e-9;
    flat[id] = [dot(x), dot(y)];
  });
  // Every cut mesh edge joins two triangles, so following the edges closes the loops without any tolerance.
  const next = new Map<number, number>();
  for (let t = 0; t < indices.length; t += 3) {
    const c = [ids[indices[t]!]!, ids[indices[t + 1]!]!, ids[indices[t + 2]!]!];
    let [from, to] = [-1, -1];
    for (let k = 0; k < 3; k++) {
      const [a, b] = [c[k]!, c[(k + 1) % 3]!];
      if (height[a]! > 0 === height[b]! > 0) continue;
      const key = Math.min(a, b) * count + Math.max(a, b);
      if (height[a]! > 0) from = key;
      else to = key;
    }
    if (from >= 0) next.set(from, to);
  }
  const loops: P2[][] = [];
  while (next.size) {
    const loop: P2[] = [];
    for (let at = next.keys().next().value!; ; ) {
      const [a, b] = [Math.floor(at / count), at % count];
      const t = height[a]! / (height[a]! - height[b]!);
      loop.push([flat[a]![0] + t * (flat[b]![0] - flat[a]![0]), flat[a]![1] + t * (flat[b]![1] - flat[a]![1])]);
      const to = next.get(at);
      if (to === undefined) break;
      next.delete(at);
      at = to;
      if (!next.has(at)) break;
    }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}
