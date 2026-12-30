/** A package for Blender: the coloured model, what must stay exact, and a script that sets everything up. */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Vec3 } from "../../model/index.ts";
import { rebuild } from "../../model/solidcraft.ts";
import { measure } from "../../shared/hints.ts";
import { zip } from "../zip.ts";
import { readGlb, type BodyMesh } from "../glb.ts";
import { hardware, header, safety, text } from "./notes.ts";
import { cancel, withFolder, type Exporter } from "./types.ts";

/** The scripts lie beside this file, except where a web host packs the code into one file. */
const script = (name: string): string => join(process.env["EXPORT_SCRIPTS"] ?? import.meta.dirname, name);

/** Middle of the surface: tells a mirrored copy from a moved one. */
function balance({ positions, indices }: BodyMesh): { middle: Vec3; weight: Vec3 } {
  const [min, max, sum]: [Vec3, Vec3, Vec3] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity], [0, 0, 0]];
  let total = 0;
  for (let i = 0; i < positions.length; i++) {
    const k = (i % 3) as 0 | 1 | 2;
    min[k] = Math.min(min[k], positions[i]!);
    max[k] = Math.max(max[k], positions[i]!);
  }
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => [0, 1, 2].map((k) => positions[3 * indices[t + j]! + k]!)) as [Vec3, Vec3, Vec3];
    const [u, v] = [b.map((x, k) => x - a[k as 0]) as Vec3, c.map((x, k) => x - a[k as 0]) as Vec3];
    const size = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
    total += size;
    for (const k of [0, 1, 2] as const) sum[k] += (size * (a[k] + b[k] + c[k])) / 3;
  }
  return { middle: min.map((v, k) => (v + max[k as 0]) / 2) as Vec3, weight: sum.map((v) => v / total) as Vec3 };
}

/** How the first copy of a part becomes another one: moved, and mirrored along the axes where `flip` is -1. */
function placeCopy(first: BodyMesh, copy: BodyMesh): (p: Vec3, direction?: boolean) => Vec3 {
  const [a, b] = [balance(first), balance(copy)];
  const flip = [0, 1, 2].map((k) => {
    const [from, to] = [a.weight[k]! - a.middle[k]!, b.weight[k]! - b.middle[k]!];
    if (Math.abs(from) > 0.002) return Math.sign(from) === Math.sign(to) ? 1 : -1;
    // Evenly balanced: copies on the other side of the vehicle are mirrored ones.
    return Math.abs(a.middle[k]!) > 0.01 && Math.abs(a.middle[k]! + b.middle[k]!) < 0.01 ? -1 : 1;
  });
  return (p, direction = false) => p.map((v, k) => (direction ? v * flip[k]! + 0 : b.middle[k]! + (v - a.middle[k]!) * flip[k]!)) as Vec3;
}

export const blender: Exporter = {
  target: "blender", label: "Blender package", category: "blender", extension: "zip",
  description: "The coloured model with a script that sets up mm units, collections and markers for everything that must keep its exact shape.",
  options: [{ key: "tolerance", label: "Mesh tolerance (mm)", type: "number", default: 0.02, min: 0.005, max: 0.2, help: "How far the mesh may stand off a curved face. Smaller gives more triangles to sculpt." }],
  run: ({ design, options, signal }) => withFolder(async (folder) => {
    const path = join(folder, "model.glb");
    await rebuild(design.sc, {}, { after: [{ command: "file.export", params: { path, format: "glb", chord: options["tolerance"], hierarchy: false } }], ...cancel(signal) });
    const glb = await readFile(path);
    const meshes = new Map(readGlb(glb).map((m) => [m.name, m]));
    const { spec, plan } = design;
    const zones = plan.parts.flatMap((part) => part.bodies.flatMap((body) => {
      const place = placeCopy(meshes.get(part.body)!, meshes.get(body)!);
      return part.functionalZones.map((z) => ({ body, kind: z.kind, centre: place(z.centre), axis: place(z.axis, true), diameter: z.size.diameter, length: z.size.length, ...(z.note ? { note: z.note } : {}) }));
    }));
    const data = {
      format: 1, name: spec.name, length: measure(spec).totalLength, units: "mm", axes: "X forward, Y left, Z up, Z 0 at the floor of the track groove",
      parts: plan.parts.map((p) => ({
        label: p.label, bodies: p.bodies, role: p.role, material: p.material, color: spec.colors[p.slot], quantity: p.quantity, printable: p.printable,
        ...(p.print ? { print_rotation: p.print.rotation, print_note: p.print.note } : {}), ...(p.purchase ? { purchase: p.purchase } : {}),
      })),
      zones,
    };
    const readme = text(
      header(design),
      ["BLENDER (4.2 LTS or newer)", "1. Unpack this zip into a folder.", "2. In Blender open the Scripting workspace, choose Text > Open and pick import_train.py.", "3. Press the Run Script button (or Alt+P).",
        "Run the script of another vehicle in the same scene and it is coupled behind the last one.",
        "The vehicle appears in mm, sorted into collections. 1 Blender unit is 1 mm."],
      ["RESHAPING", "Body parts and details have two modifiers that are switched off: \"Soft edges\" rounds the corners, \"Even mesh for sculpting\" makes an even mesh. Apply the second one before you sculpt.",
        "The collection \"Do not sculpt\" shows every bore, pocket, hole and running surface as a wire. Keep the material around them as it is, or the vehicle will not fit together or run.",
        "Sidebar (key N) > Train > Export parts to STL writes your changed parts in mm, turned for printing. It checks every mesh, separates surfaces that touch themselves, and names parts that are not closed."],
      hardware(design), safety(design),
    );
    const files = [{ name: "model.glb", data: glb }, { name: "train.json", data: JSON.stringify(data, null, 2) }, { name: "import_train.py", data: await readFile(script("import_train.py")) }, { name: "README.txt", data: readme }];
    return { data: zip(files), files, warnings: [] };
  }),
  // One script brings in every vehicle, in order.
  train: async (order) => [
    { name: "import_whole_train.py", data: await readFile(script("import_whole_train.py")) },
    { name: "train-order.json", data: JSON.stringify({ format: 1, folders_from_front: order }, null, 2) },
  ],
};
