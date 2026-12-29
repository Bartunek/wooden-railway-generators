/** GLB plus edges.json to buffers that are ready for the graphics card. Runs in a worker. Pure. */
import { readGlb } from "./glb.ts";
import { findSilhouettes, type Silhouettes } from "./silhouette.ts";
import { longestAxis, mapBox, type Mapped } from "./uv.ts";

export interface Prepared extends Mapped {
  name: string;
  /** True edges as separate segments: ax, ay, az, bx, by, bz. */
  edges: Float32Array;
  silhouettes: Silhouettes;
}

export interface EdgesFile {
  bodies: Record<string, number[][]>;
}

export function prepare(glb: ArrayBuffer, edges: EdgesFile): Prepared[] {
  return readGlb(glb).map((mesh) => ({
    name: mesh.name,
    ...mapBox(mesh.positions, mesh.normals, mesh.indices, longestAxis(mesh.positions)),
    edges: segments(edges.bodies[mesh.name] ?? []),
    silhouettes: findSilhouettes(mesh.positions, mesh.indices),
  }));
}

export function segments(lines: number[][]): Float32Array {
  const out: number[] = [];
  for (const line of lines) for (let i = 0; i + 5 < line.length; i += 3) out.push(line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!, line[i + 4]!, line[i + 5]!);
  return new Float32Array(out);
}
