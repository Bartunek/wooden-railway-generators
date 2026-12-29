/** Parts sliced into sheets that are cut flat and glued into a stack. */
import type { PartInfo, Vec3 } from "../../model/index.ts";
import { safeFileName } from "../../shared/spec.ts";
import type { BodyMesh } from "../glb.ts";
import { zip, type ZipEntry } from "../zip.ts";
import { area, BLUE, bounds, circle, distance, flatten, GREEN, GREY, inside, move, RED, writeDxf, writeSvg, type Layer, type P2, type Path } from "./drawing.ts";
import { hardware, header, SAFETY, text } from "./notes.ts";
import { addMaterial, fineMeshes, nest, section, toPath, widen, type Plane } from "./outline.ts";
import { breathe, made, measured, mm, type Exporter } from "./types.ts";

const AXES = {
  Z: { index: 2, x: [1, 0, 0], y: [0, 1, 0], from: "the bottom", up: "top" },
  Y: { index: 1, x: [1, 0, 0], y: [0, 0, 1], from: "the right side", up: "left side" },
  X: { index: 0, x: [0, 1, 0], y: [0, 0, 1], from: "the rear", up: "front" },
} as const;

const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;

export interface Slab {
  outer: Path[];
  holes: Path[];
  /** Real thickness of the material in this layer. The last one can be thinner than the sheet. */
  thickness: number;
}

/** One slab for every sheet, cut at mid height. Starts at the low end of the axis. */
export function slabs(mesh: BodyMesh, part: PartInfo, axis: keyof typeof AXES, low: number, high: number, sheet: number): Slab[] {
  const { index, x, y } = AXES[axis];
  // A bore that runs along the sheets would cut them in two. It is drilled after gluing instead.
  const bores = part.functionalZones.filter((z) => z.kind === "axle-bore" && Math.abs(z.axis[index]) < 0.5);
  // A remainder thinner than 2 % of a sheet is not worth a layer.
  const count = Math.max(1, Math.ceil((high - low) / sheet - 0.02));
  return Array.from({ length: count }, (_, i) => {
    const thickness = Math.min(sheet, high - low - i * sheet);
    const origin: Vec3 = [0, 0, 0];
    // Slightly off the middle, so that the cut never runs along a flat face.
    origin[index] = low + i * sheet + thickness / 2 + 0.0037;
    const plane: Plane = { origin, x: [...x], y: [...y] };
    const filled = bores.filter((z) => Math.abs(origin[index] - z.centre[index]) < z.size.diameter / 2).map((z): P2[] => {
      const [cx, cy, ax, ay] = [dot(z.centre, x), dot(z.centre, y), Math.abs(dot(z.axis, x)), Math.abs(dot(z.axis, y))];
      const half: P2 = [(ax * z.size.length + ay * z.size.diameter) / 2, (ay * z.size.length + ax * z.size.diameter) / 2];
      return [[cx - half[0], cy - half[1]], [cx + half[0], cy - half[1]], [cx + half[0], cy + half[1]], [cx - half[0], cy + half[1]]];
    });
    const loops = section(mesh, plane);
    return { ...nest((filled.length ? addMaterial(loops, filled) : loops).map(toPath).filter((p) => Math.abs(area(p)) > 0.05)), thickness };
  });
}

const edgeDistance = (p: P2, [a, b]: [P2, P2]): number => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return distance(p, [a[0] + t * dx, a[1] + t * dy]);
};

/** Up to two places, far apart, where a pin through the whole stack stays inside the material and clear of bores and pockets. */
export function pinPlaces(layers: Slab[], part: PartInfo, axis: keyof typeof AXES, radius: number): P2[] {
  const { x, y } = AXES[axis];
  const flat = layers.map(({ outer, holes }) => {
    const polygons = [...outer, ...holes].map((p) => flatten(p, 0.05));
    return { polygons, edges: polygons.flatMap((p) => p.map((a, i): [P2, P2] => [a, p[(i + 1) % p.length]!])) };
  });
  const zones = part.functionalZones.filter((z) => z.kind !== "wheel-tread").map((z) => {
    const [c, half]: [P2, P2] = [[dot(z.centre, x), dot(z.centre, y)], [(dot(z.axis, x) * z.size.length) / 2, (dot(z.axis, y) * z.size.length) / 2]];
    return { line: [[c[0] - half[0], c[1] - half[1]], [c[0] + half[0], c[1] + half[1]]] as [P2, P2], radius: z.size.diameter / 2 };
  });
  const wall = 2;
  const { min, max } = bounds(layers.flatMap((l) => l.outer));
  const good: P2[] = [];
  for (let px = Math.ceil(min[0] + radius + wall); px <= max[0] - radius - wall; px++)
    for (let py = Math.ceil(min[1] + radius + wall); py <= max[1] - radius - wall; py++) {
      const p: P2 = [px, py];
      if (zones.some((z) => edgeDistance(p, z.line) < z.radius + radius + 1)) continue;
      if (flat.every(({ polygons, edges }) => polygons.filter((q) => inside(p, q)).length % 2 === 1 && edges.every((e) => edgeDistance(p, e) >= radius + wall))) good.push(p);
    }
  if (!good.length) return [];
  // The farthest pair: from the middle to one end, and from there to the other.
  const farthest = (from: P2) => good.reduce((a, b) => (distance(b, from) > distance(a, from) + 1e-9 ? b : a));
  const first = farthest([(min[0] + max[0]) / 2, (min[1] + max[1]) / 2]);
  const second = farthest(first);
  return distance(first, second) > 4 * radius + wall ? [first, second] : [first];
}

export const cncLayers: Exporter = {
  target: "cnc-layers", label: "Stacked sheets (DXF and SVG)", category: "cnc", extension: "zip",
  description: "Slices the wooden parts into numbered layers of plywood or solid wood to cut flat and glue together.",
  options: [
    { key: "thickness", label: "Sheet thickness (mm)", type: "number", default: 6, min: 1, max: 30, help: "Measure your sheet: plywood is often thinner than its name says." },
    { key: "axis", label: "Stack direction", type: "enum", default: "Z", values: [{ value: "Z", label: "Bottom to top" }, { value: "Y", label: "Side to side" }, { value: "X", label: "Rear to front" }], help: "Side to side keeps the side view smooth, bottom to top keeps the plan smooth." },
    { key: "parts", label: "Parts", type: "enum", default: "main", values: [{ value: "main", label: "Body, chassis and load" }, { value: "all", label: "Every part you make" }], help: "Small round parts such as chimneys and wheels are better turned on a lathe." },
    { key: "pins", label: "Pin holes", type: "boolean", default: true, help: "Adds up to two holes through the whole stack that line the layers up. They stay inside the material." },
    { key: "pinDiameter", label: "Pin diameter (mm)", type: "number", default: 4, min: 1.5, max: 12, help: "Diameter of the wooden dowel for the pin holes." },
    { key: "kerf", label: "Cut width (mm)", type: "number", default: 0, min: 0, max: 5, help: "Width your laser or cutter removes. The lines are moved by half of it into the waste. Leave it at 0 when your CAM program does this." },
  ],
  run: async ({ design, options, signal }) => {
    const [sheet, kerf, pin] = [Number(options["thickness"]), Number(options["kerf"]), Number(options["pinDiameter"])];
    const axis = options["axis"] as keyof typeof AXES;
    const { index, from, up } = AXES[axis];
    const chosen = made(design).filter((p) => options["parts"] === "all" || (["body", "chassis", "cargo"].includes(p.role) && ["wood", "painted"].includes(p.material)));
    const meshes = await fineMeshes(design, signal);
    const files: ZipEntry[] = [];
    const warnings: string[] = [];
    const list: string[] = [];
    for (const [n, part] of chosen.entries()) {
      await breathe();
      const body = measured(design, part.body);
      const [low, high] = [body.min[index], body.max[index]];
      const layers = slabs(meshes.get(part.body)!, part, axis, low, high, sheet);
      const folder = `${String(n + 1).padStart(2, "0")}-${safeFileName(part.label, "part")}`;
      const pins = options["pins"] && layers.length > 1 ? pinPlaces(layers, part, axis, pin / 2) : [];
      if (options["pins"] && layers.length > 1 && pins.length < 2) warnings.push(`${part.label}: ${pins.length ? "only one pin hole fits" : "no pin hole fits"} inside the material of every layer. Line the layers up by their edges.`);

      const drawings = layers.map(({ outer, holes }, i): Layer[] => {
        const cut = kerf ? { outer: widen([...outer, ...holes], kerf / 2) } : null;
        const paths = cut ? nest(cut.outer) : { outer, holes };
        const box = bounds(paths.outer);
        return [
          { name: "OUTLINE", color: RED, paths: paths.outer },
          { name: "HOLES", color: BLUE, paths: paths.holes },
          { name: "PINS", color: GREEN, paths: pins.map((p) => circle(p, (pin - kerf) / 2)) },
          { name: "LABEL", color: GREY, paths: [], labels: [{ text: `${n + 1}.${i + 1} ${part.label} ${i + 1}/${layers.length}`, at: [box.min[0], box.min[1] - 5], height: 3 }] },
        ];
      });
      drawings.forEach((layer, i) => {
        const name = `${folder}/layer-${String(i + 1).padStart(2, "0")}`;
        files.push({ name: `${name}.dxf`, data: writeDxf(layer) }, { name: `${name}.svg`, data: writeSvg(layer, `${part.label}, layer ${i + 1} of ${layers.length}`) });
      });
      // All layers of the part side by side, ready to cut from one sheet.
      const all = drawings.flatMap((layer) => layer[0]!.paths);
      const box = bounds(all);
      const pitch = box.max[1] - box.min[1] + 12;
      const together = drawings[0]!.map((layer, k): Layer => ({
        ...layer,
        paths: drawings.flatMap((d, i) => d[k]!.paths.map((p) => move(p, [0, i * pitch]))),
        labels: drawings.flatMap((d, i) => (d[k]!.labels ?? []).map((l) => ({ ...l, at: [l.at[0], l.at[1] + i * pitch] as P2 }))),
      }));
      files.push({ name: `${folder}/all-layers.dxf`, data: writeDxf(together) }, { name: `${folder}/all-layers.svg`, data: writeSvg(together, `${part.label}, all layers`) });

      const last = layers.at(-1)!.thickness;
      const volume = layers.reduce((sum, l) => sum + l.thickness * [...l.outer, ...l.holes].reduce((s, p) => s + area(p), 0), 0);
      const off = Math.abs(volume / body.volume - 1);
      if (off > 0.1) warnings.push(`${part.label}: the plain stack differs from the real shape by ${Math.round(off * 100)} % of its volume. Use thinner sheets or shape it after gluing.`);
      list.push(`${n + 1}. ${part.label}: make ${part.quantity}, ${layers.length} layer${layers.length > 1 ? "s" : ""} each, height ${mm(high - low)} mm.${sheet - last > 0.05 ? ` Plane the last layer (${up}) down to ${mm(last)} mm.` : ""}${pins.length ? ` ${pins.length} pin hole${pins.length > 1 ? "s" : ""}, ${mm(pin)} mm, pins ${mm(high - low)} mm long.` : ""}`);
    }
    const notes = text(
      header(design),
      ["STACKED SHEETS", `Sheet: ${mm(sheet)} mm. 1 drawing unit = 1 mm. Layer 1 is at ${from}, the numbers go up towards the ${up}.`,
        "OUTLINE (red): cut outside. HOLES (blue): cut inside. PINS (green): drill or cut. LABEL (grey): do not cut.",
        kerf ? `Cut width ${mm(kerf)} mm: all lines are already moved by half of it into the waste. Turn off the offset in your CAM program.` : "The lines are the true size. Set the offset for your cutter or laser in the CAM program."],
      ["PARTS", ...list],
      ["ASSEMBLY", "Cut everything, then sort the layers by number.", "Put pins into the holes, spread wood glue thinly and press the stack together until it is dry. Use child-safe glue.",
        "Each layer has the shape of its middle. Sand the small steps on slopes and rounded edges smooth.",
        "Axle bores that run along the sheets are left out on purpose. Drill them after gluing, and finish pockets and holes that come out stepped, to the sizes below.",
        ...chosen.flatMap((p) => p.functionalZones.filter((z) => z.kind !== "wheel-tread").map((z) => `- ${p.label}: ${z.kind.replace("-", " ")} ${mm(z.size.diameter)} mm, ${mm(z.size.length)} mm long, middle at X ${mm(z.centre[0])}, Y ${mm(z.centre[1])}, Z ${mm(z.centre[2])}`))],
      ...(warnings.length ? [["WARNINGS", ...warnings]] : []), hardware(design), SAFETY,
    );
    return { data: zip([...files, { name: "README.txt", data: notes }]), warnings };
  },
};
