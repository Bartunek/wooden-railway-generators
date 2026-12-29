/** The line where a plane cuts a mesh. Pure. */
export function cutLine(positions: ArrayLike<number>, indices: ArrayLike<number>, axis: 0 | 1 | 2, at: number): Float32Array {
  const out: number[] = [];
  const point = [0, 0, 0];
  for (let t = 0; t < indices.length; t += 3) {
    const v = [indices[t]! * 3, indices[t + 1]! * 3, indices[t + 2]! * 3];
    const d = v.map((i) => positions[i + axis]! - at);
    const above = d.map((x) => x >= 0);
    if (above[0] === above[1] && above[1] === above[2]) continue;
    for (let k = 0; k < 3; k++) {
      const n = (k + 1) % 3;
      if (above[k] === above[n]) continue;
      const f = d[k]! / (d[k]! - d[n]!);
      for (let c = 0; c < 3; c++) point[c] = positions[v[k]! + c]! + f * (positions[v[n]! + c]! - positions[v[k]! + c]!);
      point[axis] = at;
      out.push(point[0]!, point[1]!, point[2]!);
    }
  }
  return new Float32Array(out);
}
