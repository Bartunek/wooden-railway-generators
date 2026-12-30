/** Reads the GLB files SolidCraft writes and finds the model's sharp edges in them. */

interface Gltf {
  asset: object;
  scene: number;
  scenes: { nodes: number[] }[];
  materials: object[];
  buffers: { byteLength: number }[];
  nodes: { name?: string; mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  meshes: { name?: string; primitives: { attributes: { POSITION: number; NORMAL: number }; indices: number; material?: number }[] }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number }[];
  bufferViews: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
}

export interface BodyMesh {
  name: string;
  /** Model mm, Z up. */
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

function parse(file: Buffer): { gltf: Gltf; start: number } {
  if (file.length < 28 || file.readUInt32LE(0) !== 0x46546c67) throw new Error("not a GLB file");
  const jsonLength = file.readUInt32LE(12);
  return { gltf: JSON.parse(file.toString("utf8", 20, 20 + jsonLength)) as Gltf, start: 20 + jsonLength + 8 };
}

/** Joins files that SolidCraft wrote with the same settings into one: the bodies side by side under one root, in the given order. */
export function mergeGlb(files: Buffer[], order: string[]): Buffer {
  const all: Gltf = { ...parse(files[0]!).gltf, nodes: [], meshes: [], accessors: [], bufferViews: [], materials: [], buffers: [] };
  const bins: Buffer[] = [];
  const bodies: Gltf["nodes"] = [];
  let top: Gltf["nodes"][number] | undefined;
  let length = 0;
  for (const file of files) {
    const { gltf, start } = parse(file);
    const bin = file.subarray(start, start + gltf.buffers[0]!.byteLength);
    const [views, accessors, materials, meshes] = [all.bufferViews.length, all.accessors.length, all.materials.length, all.meshes.length];
    all.bufferViews.push(...gltf.bufferViews.map((v) => ({ ...v, byteOffset: (v.byteOffset ?? 0) + length })));
    all.accessors.push(...gltf.accessors.map((a) => ({ ...a, bufferView: a.bufferView + views })));
    all.materials.push(...(gltf.materials ?? []));
    all.meshes.push(...gltf.meshes.map((m) => ({
      ...m,
      primitives: m.primitives.map((p) => ({
        ...p, indices: p.indices + accessors, attributes: { POSITION: p.attributes.POSITION + accessors, NORMAL: p.attributes.NORMAL + accessors },
        ...(p.material === undefined ? {} : { material: p.material + materials }),
      })),
    })));
    const root = gltf.nodes[gltf.scenes[gltf.scene]!.nodes[0]!]!;
    top ??= root;
    for (const child of root.children ?? []) bodies.push({ ...gltf.nodes[child]!, mesh: gltf.nodes[child]!.mesh! + meshes });
    const padded = Buffer.alloc(Math.ceil(bin.length / 4) * 4);
    bin.copy(padded);
    bins.push(padded);
    length += padded.length;
  }
  bodies.sort((a, b) => order.indexOf(a.name!) - order.indexOf(b.name!));
  all.nodes = [{ ...top!, name: "Vehicle", children: bodies.map((_, i) => i + 1) }, ...bodies];
  all.scene = 0;
  all.scenes = [{ nodes: [0] }];
  all.buffers = [{ byteLength: length }];
  const text = Buffer.from(JSON.stringify(all));
  const json = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const words = (...values: number[]) => Buffer.from(Uint32Array.from(values).buffer);
  return Buffer.concat([words(0x46546c67, 2, 28 + json.length + length, json.length, 0x4e4f534a), json, words(length, 0x004e4942), ...bins]);
}

export function readGlb(file: Buffer): BodyMesh[] {
  const { gltf, start } = parse(file);
  const data = (index: number, width: number) => {
    const accessor = gltf.accessors[index]!;
    const view = gltf.bufferViews[accessor.bufferView]!;
    if (view.byteStride && view.byteStride !== width * 4) throw new Error("unexpected interleaved GLB data");
    const at = start + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    // Copied, because a view needs 4-byte alignment.
    return { type: accessor.componentType, bytes: Uint8Array.from(file.subarray(at, at + accessor.count * width * 4)).buffer };
  };
  const bodies: BodyMesh[] = [];
  for (const node of gltf.nodes) {
    if (node.mesh === undefined) continue;
    if (node.matrix || node.translation || node.rotation || node.scale) throw new Error(`the body "${node.name}" is not in model coordinates`);
    const primitives = gltf.meshes[node.mesh]!.primitives;
    if (primitives.length !== 1) throw new Error(`the body "${node.name}" has ${primitives.length} meshes`);
    const { attributes, indices } = primitives[0]!;
    const triangles = data(indices, 1);
    if (triangles.type !== 5125) throw new Error("unexpected GLB index type");
    bodies.push({ name: node.name ?? "", positions: new Float32Array(data(attributes.POSITION, 3).bytes), normals: new Float32Array(data(attributes.NORMAL, 3).bytes), indices: new Uint32Array(triangles.bytes) });
  }
  return bodies;
}

/** Faces that meet at less than this angle count as smooth. */
const SMOOTH = Math.cos((4 * Math.PI) / 180);
const GRID = 1e4; // 0.0001 mm

const welded = new WeakMap<Float32Array, { ids: Uint32Array; count: number }>();

/** Gives equal numbers to vertices at the same place. */
export function weld(positions: Float32Array): { ids: Uint32Array; count: number } {
  const known = welded.get(positions);
  if (known) return known;
  const seen = new Map<string, number>();
  const ids = new Uint32Array(positions.length / 3);
  for (let i = 0; i < ids.length; i++) {
    const key = `${Math.round(positions[3 * i]! * GRID)},${Math.round(positions[3 * i + 1]! * GRID)},${Math.round(positions[3 * i + 2]! * GRID)}`;
    let id = seen.get(key);
    if (id === undefined) seen.set(key, (id = seen.size));
    ids[i] = id;
  }
  const result = { ids, count: seen.size };
  welded.set(positions, result);
  return result;
}

/**
 * The true edges of a body as polylines of flat [x,y,z,...]. SolidCraft gives every face its own vertices with exact normals, so
 * where two faces meet at an angle, the same mesh edge has different normals on its two sides.
 */
export function sharpEdges({ positions, normals, indices }: BodyMesh): number[][] {
  const { ids, count } = weld(positions);
  const first = new Map<number, [number, number]>();
  const next = new Map<number, number[]>(); // welded vertex -> welded neighbours along sharp edges
  const link = (a: number, b: number) => {
    const list = next.get(a);
    if (list) list.push(b);
    else next.set(a, [b]);
  };
  const alike = (a: number, b: number) =>
    a === b || normals[3 * a]! * normals[3 * b]! + normals[3 * a + 1]! * normals[3 * b + 1]! + normals[3 * a + 2]! * normals[3 * b + 2]! > SMOOTH;
  for (let t = 0; t < indices.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [indices[t + k]!, indices[t + ((k + 1) % 3)]!];
      const [ia, ib] = [ids[a]!, ids[b]!];
      if (ia === ib) continue;
      const key = ia < ib ? ia * count + ib : ib * count + ia;
      const other = first.get(key);
      if (!other) {
        first.set(key, ia < ib ? [a, b] : [b, a]);
        continue;
      }
      const [low, high] = ia < ib ? [a, b] : [b, a];
      if (alike(low, other[0]) && alike(high, other[1])) continue;
      link(ia, ib);
      link(ib, ia);
    }

  const place = new Map<number, number>();
  ids.forEach((id, i) => { if (!place.has(id)) place.set(id, i); });
  const push = (line: number[], id: number) => {
    const i = 3 * place.get(id)!;
    line.push(round(positions[i]!), round(positions[i + 1]!), round(positions[i + 2]!));
  };
  const lines: number[][] = [];
  const take = (from: number, to: number) => {
    for (const [a, b] of [[from, to], [to, from]] as const) next.get(a)!.splice(next.get(a)!.indexOf(b), 1);
  };
  // Ends and crossings start a line; what is left afterwards are closed loops.
  const degree = new Map([...next].map(([id, list]) => [id, list.length]));
  for (const loops of [false, true])
    for (const [id, list] of next) {
      if (!loops && degree.get(id) === 2) continue;
      while (list.length) {
        const line: number[] = [];
        push(line, id);
        for (let at = id; ; ) {
          const to = next.get(at)![0]!;
          take(at, to);
          push(line, to);
          at = to;
          if (degree.get(at) !== 2 || !next.get(at)!.length) break;
        }
        lines.push(line);
      }
    }
  return lines;
}

const round = (v: number): number => Math.round(v * 1000) / 1000;
