/** Box-projected texture coordinates in mm, with the wood grain along the longest side of the part. Pure. */
export interface Mapped {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  /** Triangles on side grain first, then those on end grain. */
  indices: Uint32Array;
  sideCount: number;
}

export type Axis = 0 | 1 | 2;

export function longestAxis(positions: Float32Array): Axis {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const v = positions[i]!;
    if (v < low[i % 3]!) low[i % 3] = v;
    if (v > high[i % 3]!) high[i % 3] = v;
  }
  const size = [0, 1, 2].map((k) => high[k]! - low[k]!);
  // Equal sides keep the grain along the vehicle.
  return (size[1]! > size[0]! + 0.01 && size[1]! >= size[2]! ? 1 : size[2]! > size[0]! + 0.01 ? 2 : 0) as Axis;
}

export function mapBox(positions: Float32Array, normals: Float32Array, indices: Uint32Array, grain: Axis): Mapped {
  const count = positions.length / 3;
  const [u, v] = [(grain + 1) % 3, (grain + 2) % 3] as [Axis, Axis];
  /** New index of each vertex per projection axis, plus one. */
  const copies = new Uint32Array(count * 3);
  const source: number[] = [];
  const axisOf: number[] = [];
  const side: number[] = [];
  const end: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    const n = [0, 0, 0];
    for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) n[c]! += normals[indices[t + k]! * 3 + c]!;
    const [g, a, b] = [Math.abs(n[grain]!), Math.abs(n[u]!), Math.abs(n[v]!)];
    const axis = g > a * 1.02 && g > b * 1.02 ? grain : a > b ? u : v;
    const list = axis === grain ? end : side;
    for (let k = 0; k < 3; k++) {
      const old = indices[t + k]!;
      const slot = old * 3 + axis;
      if (copies[slot] === 0) {
        source.push(old);
        axisOf.push(axis);
        copies[slot] = source.length;
      }
      list.push(copies[slot]! - 1);
    }
  }
  const out: Mapped = {
    positions: new Float32Array(source.length * 3), normals: new Float32Array(source.length * 3), uvs: new Float32Array(source.length * 2),
    indices: new Uint32Array(side.length + end.length), sideCount: side.length,
  };
  out.indices.set(side);
  out.indices.set(end, side.length);
  for (let i = 0; i < source.length; i++) {
    const old = source[i]! * 3;
    for (let k = 0; k < 3; k++) {
      out.positions[i * 3 + k] = positions[old + k]!;
      out.normals[i * 3 + k] = normals[old + k]!;
    }
    const axis = axisOf[i]!;
    out.uvs[i * 2] = positions[old + (axis === grain ? u : grain)]!;
    out.uvs[i * 2 + 1] = positions[old + (axis === grain ? v : axis === u ? v : u)]!;
  }
  return out;
}
