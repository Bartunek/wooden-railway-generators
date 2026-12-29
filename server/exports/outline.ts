/** The outline of parts seen from one side, from meshes that are finer than any machine here can cut. */
import { EndType, FillRule, inflatePathsD, JoinType, unionD, type PathsD } from "clipper2-ts";
import { weld, type BodyMesh } from "../glb.ts";
import { along, area, circle, distance, fitArcs, flatten, inside, type P2, type Path, type Segment } from "./drawing.ts";

/** Chord tolerance the meshes for outlines should have. */
export const FINE = 0.003;
const TOLERANCE = 0.005;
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
    if ((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) <= 0) continue;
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

/** Closed outer outlines and holes of what the bodies cover, made of lines and arcs. */
export function outline(bodies: BodyMesh[], project: (x: number, y: number, z: number) => P2): { outer: Path[]; holes: Path[] } {
  // For a mirrored drawing plane the back faces would count, but all planes here are seen from their front.
  let paths = unionD(bodies.flatMap((b) => rim(b, project)), FillRule.NonZero, 6);
  for (const by of [CLEAN, -2 * CLEAN, CLEAN]) paths = inflatePathsD(paths, by, JoinType.Miter, EndType.Polygon, 4, 6);
  return nest(paths.map((p) => toPath(p.map(({ x, y }): P2 => [x, y]))).filter((p) => Math.abs(area(p)) > 0.01));
}

/** Recovers lines, arcs and circles from a finely divided polygon. */
export function toPath(polygon: P2[]): Path {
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

/** Joins loose segments end to end into paths. */
export function join(segments: Segment[], tolerance = 2e-3): Path[] {
  const left = new Set(segments);
  const paths: Path[] = [];
  const flip = (s: Segment): Segment => ({ a: s.b, b: s.a, bulge: -s.bulge });
  for (const first of segments) {
    if (!left.delete(first)) continue;
    const chain = [first];
    let closed = false;
    for (;;) {
      const end = chain.at(-1)!.b;
      closed = chain.length > 1 && distance(end, first.a) < tolerance;
      if (closed) break;
      const next = [...left].find((s) => distance(s.a, end) < tolerance || distance(s.b, end) < tolerance);
      if (!next) break;
      left.delete(next);
      chain.push({ ...(distance(next.a, end) < tolerance ? next : flip(next)), a: end });
    }
    if (closed) chain.at(-1)!.b = first.a;
    paths.push({ segments: chain, closed });
  }
  return paths;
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
