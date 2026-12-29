/** Triangle meshes for printing: reading STL, checking, placing on the bed, writing 3MF. */
import { zip } from "../zip.ts";
import { xml } from "./types.ts";

export interface Mesh {
  /** Flat x, y, z in mm. */
  points: number[];
  triangles: number[];
}

/** Reads a binary STL and joins equal corners. */
export function readStl(data: Buffer): Mesh {
  const count = data.readUInt32LE(80);
  if (data.length !== 84 + 50 * count) throw new Error("not a binary STL file");
  const mesh: Mesh = { points: [], triangles: [] };
  const seen = new Map<string, number>();
  for (let t = 0; t < count; t++) {
    const corners = [0, 1, 2].map((c) => {
      const at = 84 + t * 50 + 12 + c * 12;
      const p = [0, 4, 8].map((o) => Math.round(data.readFloatLE(at + o) * 1e5) / 1e5 + 0);
      const key = p.join();
      let id = seen.get(key);
      if (id === undefined) {
        seen.set(key, (id = seen.size));
        mesh.points.push(...p);
      }
      return id;
    });
    const [a, b, c] = corners as [number, number, number];
    if (a !== b && b !== c && c !== a) mesh.triangles.push(a, b, c);
  }
  return mesh;
}

/** Edges that are not shared by exactly two triangles in opposite directions. None: the mesh is closed. */
export function openEdges({ points, triangles }: Mesh): number {
  const n = points.length / 3;
  const edges = new Map<number, number>();
  for (let t = 0; t < triangles.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const key = triangles[t + k]! * n + triangles[t + ((k + 1) % 3)]!;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  let bad = 0;
  for (const [key, count] of edges) if (count !== 1 || edges.get((key % n) * n + Math.floor(key / n)) !== 1) bad++;
  return bad;
}

export function extent({ points }: Mesh): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  points.forEach((v, i) => {
    const axis = (i % 3) as 0 | 1 | 2;
    if (v < min[axis]) min[axis] = v;
    if (v > max[axis]) max[axis] = v;
  });
  return { min, max };
}

/** Area that lies on the bed, for a mesh that rests on Z = 0. */
export function footprint({ points, triangles }: Mesh): number {
  let area = 0;
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [3 * triangles[t]!, 3 * triangles[t + 1]!, 3 * triangles[t + 2]!];
    if (Math.max(points[a + 2]!, points[b + 2]!, points[c + 2]!) > 0.01) continue;
    area += Math.abs((points[b]! - points[a]!) * (points[c + 1]! - points[a + 1]!) - (points[b + 1]! - points[a + 1]!) * (points[c]! - points[a]!)) / 2;
  }
  return area;
}

export interface Placed {
  /** Index in the list of sizes. */
  item: number;
  plate: number;
  /** Low corner on its plate. */
  x: number;
  y: number;
  /** Turned by 90 degrees about Z. */
  turned: boolean;
}

/** Puts rectangles in rows on as few plates as this simple method finds. Items larger than the bed are returned in `tooLarge`. */
export function layOut(sizes: { x: number; y: number }[], bed: { x: number; y: number }, gap: number, margin: number): { placed: Placed[]; plates: number; tooLarge: number[] } {
  const [width, depth] = [bed.x - 2 * margin, bed.y - 2 * margin];
  const tooLarge: number[] = [];
  const items: { item: number; x: number; y: number; turned: boolean }[] = [];
  sizes.forEach((s, item) => {
    // Long side along the row, if it fits that way.
    const ways = [{ x: s.x, y: s.y, turned: false }, { x: s.y, y: s.x, turned: true }].filter((w) => w.x <= width && w.y <= depth).sort((a, b) => a.y - b.y || Number(a.turned) - Number(b.turned));
    if (ways[0]) items.push({ item, ...ways[0] });
    else tooLarge.push(item);
  });
  items.sort((a, b) => b.y - a.y || b.x - a.x || a.item - b.item);
  const rows: { plate: number; y: number; height: number; used: number }[] = [];
  const top: number[] = [];
  const placed = items.map(({ item, x, y, turned }) => {
    let row = rows.find((r) => y <= r.height && r.used + x <= width);
    if (!row) {
      let plate = top.findIndex((t) => t + y <= depth);
      if (plate < 0) plate = top.push(0) - 1;
      row = { plate, y: top[plate]!, height: y, used: 0 };
      top[plate] = row.y + y + gap;
      rows.push(row);
    }
    const spot = { item, plate: row.plate, x: margin + row.used, y: margin + row.y, turned };
    row.used += x + gap;
    return spot;
  });
  return { placed, plates: Math.max(1, top.length), tooLarge };
}

export interface PrintObject {
  name: string;
  color: string;
  material: string;
  mesh: Mesh;
  /** One 3 x 4 matrix (rows of the 3MF attribute) per copy. */
  places: number[][];
}

/** A 3MF core file in mm with one named and coloured object per part. The notes travel inside the file too. */
export function write3mf(title: string, objects: PrintObject[], notes: string): Buffer {
  const kinds = [...new Map(objects.map((o) => [`${o.color} ${o.material}`, o])).values()];
  const kind = (o: PrintObject) => kinds.findIndex((k) => k.color === o.color && k.material === o.material);
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n',
    `<metadata name="Title">${xml(title)}</metadata>\n<metadata name="Application">Train generator</metadata>\n<metadata name="Description">${xml(notes)}</metadata>\n<resources>\n<basematerials id="1">\n`,
    ...kinds.map((k) => `<base name="${xml(`${k.material} ${k.color}`)}" displaycolor="${k.color.toUpperCase()}"/>\n`),
    "</basematerials>\n",
  ];
  objects.forEach((o, i) => {
    const { points: p, triangles: t } = o.mesh;
    parts.push(`<object id="${i + 2}" type="model" name="${xml(o.name)}" pid="1" pindex="${kind(o)}"><mesh><vertices>\n`);
    for (let v = 0; v < p.length; v += 3) parts.push(`<vertex x="${p[v]}" y="${p[v + 1]}" z="${p[v + 2]}"/>\n`);
    parts.push("</vertices><triangles>\n");
    for (let k = 0; k < t.length; k += 3) parts.push(`<triangle v1="${t[k]}" v2="${t[k + 1]}" v3="${t[k + 2]}"/>\n`);
    parts.push("</triangles></mesh></object>\n");
  });
  parts.push("</resources>\n<build>\n");
  objects.forEach((o, i) => { for (const m of o.places) parts.push(`<item objectid="${i + 2}" transform="${m.map((v) => Number(v.toFixed(5))).join(" ")}"/>\n`); });
  parts.push("</build>\n</model>\n");
  return zip([
    { name: "[Content_Types].xml", data: '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="txt" ContentType="text/plain"/></Types>' },
    { name: "_rels/.rels", data: '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>' },
    { name: "3D/3dmodel.model", data: parts.join("") },
    { name: "Metadata/print-notes.txt", data: notes },
  ]);
}
