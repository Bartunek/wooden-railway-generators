/**
 * Edges that may form the outline of a rounded surface. The model's true edges come from the server; a cylinder seen
 * from the side has no edge along its flanks, so those lines are found per view: an edge is drawn when one of its two
 * triangles faces the viewer and the other does not. Pure.
 */
export interface Silhouettes {
  /** Per edge: ax, ay, az, bx, by, bz. */
  ends: Float32Array;
  /** Per edge: the normals of its two triangles. */
  normals: Float32Array;
}

/** Sine of the angle between two triangles of the same flat face, with room for rounding. */
const FLAT = 2e-4;
/** Sharper than this is a true edge, which is drawn anyway. */
const SHARP = Math.cos((30 * Math.PI) / 180);

export function findSilhouettes(positions: Float32Array, indices: Uint32Array): Silhouettes {
  // Vertices are doubled where faces meet, so join them by position first (0.1 micrometre grid).
  const count = positions.length / 3;
  const weld = new Uint32Array(count);
  const size = 1 << Math.ceil(Math.log2(Math.max(16, count * 2)));
  const table = new Int32Array(size).fill(-1);
  const q = (v: number) => Math.round(v * 1e4);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [q(positions[i * 3]!), q(positions[i * 3 + 1]!), q(positions[i * 3 + 2]!)];
    let slot = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (size - 1);
    for (;;) {
      const other = table[slot]!;
      if (other < 0) {
        table[slot] = i;
        weld[i] = i;
        break;
      }
      if (q(positions[other * 3]!) === x && q(positions[other * 3 + 1]!) === y && q(positions[other * 3 + 2]!) === z) {
        weld[i] = other;
        break;
      }
      slot = (slot + 1) & (size - 1);
    }
  }

  const triangles = indices.length / 3;
  const face = new Float32Array(triangles * 3);
  const open = new Map<number, number>();
  const ends: number[] = [];
  const normals: number[] = [];
  for (let t = 0; t < triangles; t++) {
    const [a, b, c] = [weld[indices[t * 3]!]!, weld[indices[t * 3 + 1]!]!, weld[indices[t * 3 + 2]!]!];
    if (a === b || b === c || c === a) continue;
    const at = (v: number, k: number) => positions[v * 3 + k]!;
    const [ux, uy, uz] = [at(b, 0) - at(a, 0), at(b, 1) - at(a, 1), at(b, 2) - at(a, 2)];
    const [vx, vy, vz] = [at(c, 0) - at(a, 0), at(c, 1) - at(a, 1), at(c, 2) - at(a, 2)];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.hypot(nx, ny, nz) || 1;
    face[t * 3] = nx / length;
    face[t * 3 + 1] = ny / length;
    face[t * 3 + 2] = nz / length;
    for (const [i, j] of [[a, b], [b, c], [c, a]] as const) {
      const key = Math.min(i, j) * count + Math.max(i, j);
      const other = open.get(key);
      if (other === undefined) {
        open.set(key, t);
        continue;
      }
      open.delete(key);
      const dot = face[t * 3]! * face[other * 3]! + face[t * 3 + 1]! * face[other * 3 + 1]! + face[t * 3 + 2]! * face[other * 3 + 2]!;
      if (dot < SHARP) continue;
      const [ax, ay, az, bx, by, bz] = [face[t * 3]!, face[t * 3 + 1]!, face[t * 3 + 2]!, face[other * 3]!, face[other * 3 + 1]!, face[other * 3 + 2]!];
      if (Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) < FLAT) continue;
      ends.push(at(i, 0), at(i, 1), at(i, 2), at(j, 0), at(j, 1), at(j, 2));
      normals.push(face[t * 3]!, face[t * 3 + 1]!, face[t * 3 + 2]!, face[other * 3]!, face[other * 3 + 1]!, face[other * 3 + 2]!);
    }
  }
  return { ends: new Float32Array(ends), normals: new Float32Array(normals) };
}
