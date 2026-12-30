/** Reads the meshes of a GLB written by SolidCraft: named nodes under one root, geometry in mm with Z up. Pure. */
export interface RawMesh {
  name: string;
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

interface Gltf {
  nodes?: { name?: string; mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  meshes?: { primitives: { attributes: Record<string, number>; indices?: number }[] }[];
  accessors?: { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string }[];
  bufferViews?: { byteOffset?: number; byteLength: number; byteStride?: number }[];
  scenes?: { nodes: number[] }[];
}

const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

export function readGlb(buffer: ArrayBuffer): RawMesh[] {
  const view = new DataView(buffer);
  if (buffer.byteLength < 28 || view.getUint32(0, true) !== 0x46546c67) throw new Error("This is not a GLB file.");
  const jsonLength = view.getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLength))) as Gltf;
  const start = 20 + jsonLength + 8;

  const read = (index: number): { data: Float32Array | Uint32Array; count: number } => {
    const a = gltf.accessors![index]!;
    const bv = gltf.bufferViews![a.bufferView]!;
    const width = WIDTH[a.type]!;
    const size = a.componentType === 5126 || a.componentType === 5125 ? 4 : a.componentType === 5123 ? 2 : 1;
    const stride = bv.byteStride ?? width * size;
    const from = start + (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const float = a.componentType === 5126;
    if (stride === width * size && size === 4 && from % 4 === 0) {
      const copy = buffer.slice(from, from + a.count * stride);
      return { data: float ? new Float32Array(copy) : new Uint32Array(copy), count: a.count };
    }
    const data = float ? new Float32Array(a.count * width) : new Uint32Array(a.count * width);
    for (let i = 0; i < a.count; i++)
      for (let k = 0; k < width; k++) {
        const at = from + i * stride + k * size;
        data[i * width + k] = float ? view.getFloat32(at, true) : size === 4 ? view.getUint32(at, true) : size === 2 ? view.getUint16(at, true) : view.getUint8(at);
      }
    return { data, count: a.count };
  };

  const out: RawMesh[] = [];
  const identity = (n: NonNullable<Gltf["nodes"]>[number]) => !n.matrix && !n.translation && !n.rotation && !n.scale;
  const roots = new Set(gltf.scenes?.[0]?.nodes ?? []);
  for (const [i, node] of (gltf.nodes ?? []).entries()) {
    if (node.mesh === undefined) continue;
    // The root holds the metre scale and the Y-up turn; anything below it must be plain.
    if (!identity(node) || roots.has(i)) throw new Error("The model has an unexpected structure.");
    const parts = gltf.meshes![node.mesh]!.primitives.map((p) => {
      const position = read(p.attributes["POSITION"]!);
      const normals = read(p.attributes["NORMAL"]!).data as Float32Array;
      const indices = p.indices === undefined ? Uint32Array.from({ length: position.count }, (_, k) => k) : (read(p.indices).data as Uint32Array);
      return { positions: position.data as Float32Array, normals, indices };
    });
    out.push({ name: node.name ?? `Part ${i}`, ...join(parts) });
  }
  return out;
}

function join(parts: Omit<RawMesh, "name">[]): Omit<RawMesh, "name"> {
  if (parts.length === 1) return parts[0]!;
  const sum = (f: (p: Omit<RawMesh, "name">) => number) => parts.reduce((n, p) => n + f(p), 0);
  const positions = new Float32Array(sum((p) => p.positions.length));
  const normals = new Float32Array(positions.length);
  const indices = new Uint32Array(sum((p) => p.indices.length));
  let v = 0;
  let k = 0;
  for (const p of parts) {
    positions.set(p.positions, v);
    normals.set(p.normals, v);
    for (const index of p.indices) indices[k++] = index + v / 3;
    v += p.positions.length;
  }
  return { positions, normals, indices };
}
