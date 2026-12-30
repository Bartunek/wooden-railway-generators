/** Wooden track: scenery only, drawn from the measured sizes in shared/compat.ts. World space, Y up, mm. */
import * as THREE from "three";
import { COMPAT } from "../../../shared/compat.ts";
import type { Pose, TrackPiece } from "./layout.ts";

const c = COMPAT;
export const TRACK_BOTTOM = c.grooveDepth.nominal - c.trackThickness.nominal;

/** Cross-section as [sideways to the left, up], counter-clockwise seen from the front. Groove floor at 0. */
export function trackProfile(): [number, number][] {
  const w = c.trackWidth.nominal / 2;
  const top = c.grooveDepth.nominal;
  const g = c.grooveWidth.nominal / 2;
  const s = c.grooveSpacing.nominal / 2;
  const r = 0.8;
  const left: [number, number][] = [[w - r, TRACK_BOTTOM], [w, TRACK_BOTTOM + r], [w, top - r], [w - r, top], [s + g + 0.4, top], [s + g, top - 0.4], [s + g - 0.3, 0], [s - g + 0.3, 0], [s - g, top - 0.4], [s - g - 0.4, top]];
  return [...left, ...left.toReversed().map(([y, z]): [number, number] => [-y, z])];
}

/** The front end of a piece, where the next one joins. */
export function endOf(piece: TrackPiece): Pose {
  const [x, y] = piece.kind === "curve" ? [piece.radius * Math.sin(piece.angle), piece.radius * (1 - Math.cos(piece.angle))] : [piece.length, 0];
  const [cos, sin] = [Math.cos(piece.start.angle), Math.sin(piece.start.angle)];
  return { x: piece.start.x + x * cos - y * sin, y: piece.start.y + x * sin + y * cos, angle: piece.start.angle + piece.angle };
}

function sweep(piece: TrackPiece): THREE.BufferGeometry {
  const profile = trackProfile();
  const gap = 0.25;
  const steps = piece.kind === "curve" ? 28 : 1;
  const [cos, sin] = [Math.cos(piece.start.angle), Math.sin(piece.start.angle)];
  const place = (t: number, y: number, z: number): THREE.Vector3 => {
    let x = gap + t * (piece.length - 2 * gap);
    let left = y;
    if (piece.kind === "curve") {
      const a = x / piece.radius;
      x = (piece.radius - y) * Math.sin(a);
      left = piece.radius - (piece.radius - y) * Math.cos(a);
    }
    return new THREE.Vector3(piece.start.x + x * cos - left * sin, z, -(piece.start.y + x * sin + left * cos));
  };
  const positions: number[] = [];
  const uvs: number[] = [];
  const put = (p: THREE.Vector3, u: number, v: number) => {
    positions.push(p.x, p.y, p.z);
    uvs.push(u, v);
  };
  // Every piece is cut from another plank.
  let run = Math.abs(piece.start.x * 0.37 + piece.start.y * 0.61) % 72;
  for (let k = 0; k < profile.length; k++) {
    const [y0, z0] = profile[k]!;
    const [y1, z1] = profile[(k + 1) % profile.length]!;
    const width = Math.hypot(y1 - y0, z1 - z0);
    for (let i = 0; i < steps; i++) {
      const [t0, t1] = [i / steps, (i + 1) / steps];
      const [a, b, e, d] = [place(t0, y0, z0), place(t1, y0, z0), place(t1, y1, z1), place(t0, y1, z1)];
      const [u0, u1] = [t0 * piece.length, t1 * piece.length];
      put(a, u0, run); put(d, u0, run + width); put(e, u1, run + width);
      put(a, u0, run); put(e, u1, run + width); put(b, u1, run);
    }
    run += width;
  }
  const sideCount = positions.length / 3;
  const shape = profile.map(([y, z]) => new THREE.Vector2(y, z));
  for (const triangle of THREE.ShapeUtils.triangulateShape(shape, []))
    for (const [t, order] of [[0, triangle.toReversed()], [1, triangle]] as const)
      for (const i of order) put(place(t, shape[i!]!.x, shape[i!]!.y), shape[i!]!.x, shape[i!]!.y);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.addGroup(0, sideCount, 0);
  g.addGroup(sideCount, positions.length / 3 - sideCount, 1);
  g.computeVertexNormals();
  return g;
}

/** The seam of a peg and socket joint, flush with the track top. */
function jointSeam(piece: TrackPiece): THREE.BufferGeometry {
  const height = c.grooveDepth.nominal + 0.02;
  const [neck, head, reach] = [3, 5.8, 11];
  const open = Math.asin(neck / head);
  const path = new THREE.Path();
  path.moveTo(0, -neck);
  path.absarc(reach, 0, head, open - Math.PI, Math.PI - open, false);
  path.lineTo(0, neck);
  const points = path.getPoints(28);
  const end = endOf(piece);
  const [cos, sin] = [Math.cos(end.angle), Math.sin(end.angle)];
  const place = (p: THREE.Vector2) => [end.x + p.x * cos - p.y * sin, height, -(end.y + p.x * sin + p.y * cos)];
  const positions: number[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [p, q] = [points[i]!, points[i + 1]!];
    const d = q.clone().sub(p);
    if (d.length() < 1e-6) continue;
    const n = new THREE.Vector2(-d.y, d.x).setLength(0.17);
    const [a, b, e, f] = [p.clone().add(n), q.clone().add(n), q.clone().sub(n), p.clone().sub(n)].map(place) as [number[], number[], number[], number[]];
    positions.push(...a, ...f, ...e, ...a, ...e, ...b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

export function trackObject(pieces: TrackPiece[], materials: THREE.Material[], seam: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  for (const piece of pieces) {
    const mesh = new THREE.Mesh(sweep(piece), materials);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    const end = endOf(piece);
    if (pieces.some((q) => q !== piece && Math.hypot(q.start.x - end.x, q.start.y - end.y) < 0.5)) group.add(new THREE.Mesh(jointSeam(piece), seam));
  }
  return group;
}
