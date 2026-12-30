/** 3D printing: 3MF with everything on the bed, or one STL per part. */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PartInfo } from "../../model/index.ts";
import { rebuild } from "../../model/solidcraft.ts";
import { safeFileName } from "../../shared/spec.ts";
import { zip } from "../zip.ts";
import { extent, footprint, layOut, openEdges, readStl, write3mf, type Mesh } from "./mesh.ts";
import { printNotes } from "./notes.ts";
import { cancel, made, measured, mm, withFolder, type Exporter, type ExportOption, type Job } from "./types.ts";

const CHORD: Record<string, number> = { draft: 0.05, standard: 0.02, fine: 0.005 };
const quality: ExportOption = {
  key: "quality", label: "Mesh quality", type: "enum", default: "standard",
  values: [{ value: "draft", label: "Draft (0.05 mm)" }, { value: "standard", label: "Standard (0.02 mm)" }, { value: "fine", label: "Fine (0.005 mm)" }],
  help: "How far the mesh may stand off a curved face. Standard is finer than a 0.4 mm nozzle can show.",
};
const bedSize = (key: string, label: string): ExportOption => ({ key, label, type: "number", default: 220, min: 80, max: 1000, help: "Printable size of your printer's bed in mm." });

interface PrintMesh {
  part: PartInfo;
  mesh: Mesh;
  stl: Buffer;
}

/** The first copy of every part you make, turned onto its print face, resting on Z = 0. */
async function meshes({ design, options, signal }: Job): Promise<PrintMesh[]> {
  const parts = made(design);
  return withFolder(async (folder) => {
    const path = (i: number) => join(folder, `${i}.stl`);
    await rebuild(design.sc, {}, {
      after: parts.map((p, i) => ({ command: "file.export", params: { path: path(i), format: "stl", bodies: [p.body], lay_on_print_faces: true, chord: CHORD[String(options["quality"])], flat_faces: "compact", curved_faces: "chord" } })),
      ...cancel(signal),
    });
    return Promise.all(parts.map(async (part, i) => {
      const stl = await readFile(path(i));
      const mesh = readStl(stl);
      const lowest = extent(mesh).min[2];
      if (Math.abs(lowest) > 0.01) throw new Error(`${part.body} does not rest on the bed (Z ${lowest})`);
      return { part, mesh, stl };
    }));
  });
}

/** Tall parts on a small foot come off the bed. More than four times as high as the foot is wide is too much. */
function brims(list: PrintMesh[]): Map<string, string> {
  return new Map(list.flatMap(({ part, mesh }) => {
    const height = extent(mesh).max[2];
    const foot = footprint(mesh);
    return height > 15 && height > 4 * Math.sqrt(foot)
      ? [[part.body, `Use a brim of 5 mm or more, and print slowly: ${mm(height, 0)} mm high on only ${mm(foot, 0)} mm2 of bed.`] as const] : [];
  }));
}

function meshWarnings(list: PrintMesh[], job: Job): string[] {
  const tall = brims(list);
  return list.flatMap(({ part, mesh }) => {
    const volume = measured(job.design, part.body).volume;
    const brim = tall.get(part.body);
    return [
      ...(brim ? [`${part.label}: ${brim}`] : []),
      ...(openEdges(mesh) ? [`The mesh of ${part.label} is not closed. Let your slicer repair it, or choose another mesh quality.`] : []),
      ...(volume < 5 ? [`${part.label} is tiny (${mm(volume, 1)} mm3) and may not print well.`] : []),
    ];
  });
}

/** Long pieces of track fit many beds only from corner to corner. Turns such a mesh by 45 degrees; null if that does not help. */
function diagonal(mesh: Mesh, bed: { x: number; y: number }, margin: number): Mesh | null {
  const half = Math.SQRT1_2;
  const turned: Mesh = { points: mesh.points.slice(), triangles: mesh.triangles };
  for (let i = 0; i < turned.points.length; i += 3) {
    const [x, y] = [mesh.points[i]!, mesh.points[i + 1]!];
    turned.points[i] = (x - y) * half;
    turned.points[i + 1] = (x + y) * half;
  }
  const { min, max } = extent(turned);
  return max[0] - min[0] <= bed.x - 2 * margin && max[1] - min[1] <= bed.y - 2 * margin ? turned : null;
}
const MARGIN = 5;

export const print3mf: Exporter = {
  target: "print-3mf", label: "3MF for 3D printing", category: "print", extension: "3mf",
  description: "All parts laid out on the bed in their best print orientation, with names, colours and the right number of copies.",
  options: [quality, bedSize("bedX", "Bed width (mm)"), bedSize("bedY", "Bed depth (mm)")],
  run: async (job) => {
    const bed = { x: Number(job.options["bedX"]), y: Number(job.options["bedY"]) };
    const list = (await meshes(job)).map((entry) => {
      const { min, max } = extent(entry.mesh);
      const [w, d] = [max[0] - min[0], max[1] - min[1]];
      const fits = (x: number, y: number) => x <= bed.x - 2 * MARGIN && y <= bed.y - 2 * MARGIN;
      const mesh = fits(w, d) || fits(d, w) ? null : diagonal(entry.mesh, bed, MARGIN);
      return mesh ? { ...entry, mesh } : entry;
    });
    const warnings = meshWarnings(list, job);
    const copies = list.flatMap((entry, index) => Array.from({ length: entry.part.quantity }, () => ({ index, box: extent(entry.mesh) })));
    const { placed, plates, tooLarge } = layOut(copies.map(({ box }) => ({ x: box.max[0] - box.min[0], y: box.max[1] - box.min[1] })), bed, 4, MARGIN);
    // Plates lie side by side, a fifth of the bed apart, as slicers with several plates show them.
    const pitch = bed.x * 1.2;
    const places: number[][][] = list.map(() => []);
    for (const { item, plate, x, y, turned } of placed) {
      const { index, box } = copies[item]!;
      places[index]!.push(turned
        ? [0, 1, 0, -1, 0, 0, 0, 0, 1, plate * pitch + x + box.max[1], y - box.min[0], 0]
        : [1, 0, 0, 0, 1, 0, 0, 0, 1, plate * pitch + x - box.min[0], y - box.min[1], 0]);
    }
    const layout = [`Bed: ${mm(bed.x)} x ${mm(bed.y)} mm, ${plates} plate${plates > 1 ? "s" : ""}.`];
    if (plates > 1) warnings.push(`The parts need ${plates} plates. Plates after the first lie beside the bed, every ${mm(pitch)} mm: move them to their own plates in your slicer.`);
    tooLarge.forEach((item, k) => {
      const { index, box } = copies[item]!;
      warnings.push(`${list[index]!.part.label} (${mm(box.max[0] - box.min[0], 1)} x ${mm(box.max[1] - box.min[1], 1)} mm) does not fit on the bed. It lies behind the bed.`);
      places[index]!.push([1, 0, 0, 0, 1, 0, 0, 0, 1, (k * 1.2 + 0.5) * Math.max(bed.x, box.max[0] - box.min[0]), bed.y * 1.2 - box.min[1], 0]);
    });
    const notes = printNotes(job.design, [...layout, ...warnings], brims(list));
    const objects = list.map(({ part, mesh }, i) => ({ name: part.label, color: job.design.spec.colors[part.slot]!, material: part.material, mesh, places: places[i]! }));
    return { data: write3mf(job.design.spec.name, objects, notes), warnings };
  },
};

export const printStl: Exporter = {
  target: "print-stl", label: "STL files for 3D printing", category: "print", extension: "zip", options: [quality],
  description: "One STL in mm per part, in print orientation. The number in the file name says how many to print.",
  run: async (job) => {
    const list = await meshes(job);
    const warnings = meshWarnings(list, job);
    const files = list.map(({ part, stl }) => ({ name: `${safeFileName(part.label, "part")}-x${part.quantity}.stl`, data: stl }));
    const seen = new Map<string, number>();
    for (const file of files) {
      const n = (seen.get(file.name) ?? 0) + 1;
      seen.set(file.name, n);
      if (n > 1) file.name = file.name.replace(/-x(\d+)\.stl$/, `-${n}-x$1.stl`);
    }
    return { data: zip([...files, { name: "print-notes.txt", data: printNotes(job.design, files.map((f, i) => `${f.name}: ${list[i]!.part.label}`), brims(list)) }]), warnings };
  },
};
