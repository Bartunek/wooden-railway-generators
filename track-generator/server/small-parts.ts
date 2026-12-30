/** Which bodies a small child could choke on. */
import type { BodyMesh } from "./glb.ts";

/** The small-parts cylinder of 16 CFR 1501 and EN 71-1: 31.7 mm wide, with a slanted bottom 25.4 to 57.1 mm deep. */
const RADIUS = 31.7 / 2;
const DEPTH = 57.1;

/** Directions spread evenly over half a ball, and the three axes. */
const DIRECTIONS = [[1, 0, 0], [0, 1, 0], [0, 0, 1], ...Array.from({ length: 300 }, (_, i) => {
  const z = (i + 0.5) / 300;
  const turn = i * Math.PI * (3 - Math.sqrt(5));
  return [Math.sqrt(1 - z * z) * Math.cos(turn), Math.sqrt(1 - z * z) * Math.sin(turn), z];
})] as [number, number, number][];

/** Radius of a circle around all points: at most a few percent more than the smallest one. */
function around(points: [number, number][]): number {
  let [cx, cy, r] = [points[0]![0], points[0]![1], 0];
  // Moving towards the farthest point in ever smaller steps finds the middle (Badoiu and Clarkson).
  for (let i = 1; i <= 60; i++) {
    let far = points[0]!;
    r = 0;
    for (const p of points) {
      const d = Math.hypot(p[0] - cx, p[1] - cy);
      if (d > r) [far, r] = [p, d];
    }
    cx += (far[0] - cx) / (i + 1);
    cy += (far[1] - cy) / (i + 1);
  }
  return r;
}

/** True when the body fits the cylinder in some position. The slant is ignored, so parts near the limit count as small. */
export function fitsSmallPartsCylinder({ positions }: BodyMesh): boolean {
  // Extreme points in many directions stand for the whole body.
  const picked = new Set<number>();
  const reach = DIRECTIONS.map((d) => {
    let [low, high, from, to] = [Infinity, -Infinity, 0, 0];
    for (let i = 0; i < positions.length; i += 3) {
      const v = positions[i]! * d[0] + positions[i + 1]! * d[1] + positions[i + 2]! * d[2];
      if (v < low) [low, from] = [v, i];
      if (v > high) [high, to] = [v, i];
    }
    picked.add(from).add(to);
    return high - low;
  });
  const corners = [...picked].map((i) => [positions[i]!, positions[i + 1]!, positions[i + 2]!] as const);
  return DIRECTIONS.some((d, k) => {
    if (reach[k]! > DEPTH) return false;
    const side = Math.abs(d[2]) < 0.9 ? [d[1], -d[0], 0] : [0, d[2], -d[1]];
    const length = Math.hypot(...side);
    const u = side.map((v) => v / length) as [number, number, number];
    const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]] as const;
    return around(corners.map((p) => [p[0] * u[0] + p[1] * u[1] + p[2] * u[2], p[0] * w[0] + p[1] * w[1] + p[2] * w[2]])) <= RADIUS;
  });
}
