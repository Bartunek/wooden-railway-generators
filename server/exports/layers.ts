/** Parts sliced into sheets that are cut flat and glued into a stack. */
import type { PartInfo } from "../../model/index.ts";
import { safeFileName } from "../../shared/spec.ts";
import { zip, type ZipEntry } from "../zip.ts";
import { BLUE, bounds, circle, distance, flatten, GREEN, GREY, inside, move, RED, writeDxf, writeSvg, type Layer, type P2 } from "./drawing.ts";
import { findAxis } from "./lathe.ts";
import { hardware, header, safety, text } from "./notes.ts";
import { fineMeshes, nest, widen } from "./outline.ts";
import { AXES, bestStack, dot, suits, TINY, type Axis, type Slab } from "./stack.ts";
import { breathe, made, measured, mm, type Exporter } from "./types.ts";

const edgeDistance = (p: P2, [a, b]: [P2, P2]): number => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return distance(p, [a[0] + t * dx, a[1] + t * dy]);
};

/** Up to two places, far apart, where a pin through the whole stack stays inside the material and clear of bores and pockets. */
export function pinPlaces(layers: Slab[], part: PartInfo, axis: Axis, radius: number): P2[] {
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

const letter = (i: number): string => String.fromCharCode(97 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : "");
const percent = (v: number): string => `${Math.round(v * 100)} %`;

export const cncLayers: Exporter = {
  target: "cnc-layers", label: "Stacked sheets (DXF and SVG)", category: "cnc", extension: "zip",
  description: "Slices the wooden parts into numbered layers of plywood or solid wood to cut flat and glue together.",
  options: [
    { key: "thickness", label: "Sheet thickness (mm)", type: "number", default: 6, min: 1, max: 30, help: "Measure your sheet: plywood is often thinner than its name says." },
    { key: "axis", label: "Stack direction", type: "enum", default: "auto", values: [{ value: "auto", label: "Best for each part" }, { value: "Z", label: "Bottom to top" }, { value: "Y", label: "Side to side" }, { value: "X", label: "Rear to front" }], help: "The best direction gives the fewest loose pieces and stays closest to the shape." },
    { key: "parts", label: "Parts", type: "enum", default: "main", values: [{ value: "main", label: "Body, chassis and load" }, { value: "all", label: "Every part you make" }], help: "Small round parts such as chimneys and wheels are better turned on a lathe." },
    { key: "pins", label: "Pin holes", type: "boolean", default: true, help: "Adds up to two holes through the whole stack that line the layers up. They stay inside the material." },
    { key: "pinDiameter", label: "Pin diameter (mm)", type: "number", default: 4, min: 1.5, max: 12, help: "Diameter of the wooden dowel for the pin holes." },
    { key: "kerf", label: "Cut width (mm)", type: "number", default: 0, min: 0, max: 5, help: "Width your laser or cutter removes. The lines are moved by half of it into the waste. Leave it at 0 when your CAM program does this." },
  ],
  run: async ({ design, options, signal }) => {
    const [sheet, kerf, pin] = [Number(options["thickness"]), Number(options["kerf"]), Number(options["pinDiameter"])];
    const axes: Axis[] = options["axis"] === "auto" ? ["Z", "Y", "X"] : [options["axis"] as Axis];
    const chosen = made(design).filter((p) => options["parts"] === "all" || (["body", "chassis", "cargo"].includes(p.role) && ["wood", "painted"].includes(p.material)));
    const meshes = await fineMeshes(design, signal);
    const roundness = (part: PartInfo): number => findAxis(meshes.get(part.body)!)?.share ?? 0;
    const better = (part: PartInfo): string => (roundness(part) >= 0.6 ? "turn it on a lathe (export Lathe profiles)" : "3D print it, or mill it from the STEP file");
    const files: ZipEntry[] = [];
    const warnings: string[] = [];
    const list: string[] = [];
    for (const [n, part] of chosen.entries()) {
      signal?.throwIfAborted();
      const body = measured(design, part.body);
      const mesh = meshes.get(part.body)!;
      const stack = await bestStack(mesh, part, body, sheet, axes, breathe);
      const { slabs, axis } = stack;
      const { from, to, name: direction, index } = AXES[axis];
      const height = body.max[index] - body.min[index];
      const folder = `${String(n + 1).padStart(2, "0")}-${safeFileName(part.label, "part")}`;
      const loose = slabs.flatMap((l, i) => (l.outer.length > 1 ? [`layer ${i + 1} is ${l.outer.length} pieces`] : []));
      const pins = options["pins"] && slabs.length > 1 ? pinPlaces(slabs, part, axis, pin / 2) : [];
      if (options["pins"] && slabs.length > 1 && pins.length < 2) warnings.push(`${part.label}: ${pins.length ? "only one pin hole fits" : "no pin hole fits"} inside the material of every layer. Line the layers up by their edges.`);

      const good = suits(stack);
      let advice = "";
      if (!good) {
        // Thinner sheets may be all it takes.
        for (const thinner of [4, 3, 2].filter((t) => t < sheet - 0.5)) {
          const other = await bestStack(mesh, part, body, thinner, axes, breathe);
          if (!suits(other)) continue;
          advice = ` Sheets of ${thinner} mm would do.`;
          break;
        }
        warnings.push(`${part.label} does not suit sheets of ${mm(sheet)} mm: ${percent(stack.error)} of its volume would be in the wrong place${loose.length ? `, and ${loose.join(", ")}` : ""}. Better: ${better(part)}.${advice}`);
      } else {
        if (loose.length) warnings.push(`${part.label}: ${loose.join(", ")}. Layer BELOW in the drawing shows where they go.`);
        if (stack.tiny) warnings.push(`${part.label}: ${stack.tiny} piece${stack.tiny > 1 ? "s are" : " is"} smaller than ${TINY} mm2 and hard to cut and glue.`);
        if (stack.error > 0.1) warnings.push(`${part.label}: the plain stack differs from the real shape by ${percent(stack.error)} of its volume. Use thinner sheets or shape it after gluing.`);
      }

      const drawings = slabs.map(({ outer, holes }, i): Layer[] => {
        const paths = kerf ? nest(widen([...outer, ...holes], kerf / 2)) : { outer, holes };
        const box = bounds(paths.outer);
        const below = slabs[i - 1];
        // Loose pieces need to show where they sit on the layer before.
        const guide = below && (outer.length > 1 || below.outer.length > 1) ? [...below.outer, ...below.holes] : [];
        const marks = paths.outer.length > 1 ? paths.outer.map((p, k) => { const b = bounds([p]); return { text: `${i + 1}${letter(k)}`, at: [b.min[0], b.max[1] + 0.6] as P2, height: 2 }; }) : [];
        return [
          { name: "OUTLINE", color: RED, paths: paths.outer },
          { name: "HOLES", color: BLUE, paths: paths.holes },
          { name: "PINS", color: GREEN, paths: pins.map((p) => circle(p, (pin - kerf) / 2)) },
          { name: "BELOW", color: GREY, paths: guide },
          { name: "LABEL", color: GREY, paths: [], labels: [{ text: `${n + 1}.${i + 1} ${part.label} ${i + 1}/${slabs.length}`, at: [box.min[0], box.min[1] - 5], height: 3 }, ...marks] },
        ];
      });
      drawings.forEach((layer, i) => {
        const name = `${folder}/layer-${String(i + 1).padStart(2, "0")}`;
        files.push({ name: `${name}.dxf`, data: writeDxf(layer) }, { name: `${name}.svg`, data: writeSvg(layer, `${part.label}, layer ${i + 1} of ${slabs.length}`) });
      });
      // All layers of the part side by side, ready to cut from one sheet.
      const box = bounds(drawings.flatMap((layer) => layer[0]!.paths));
      const pitch = box.max[1] - box.min[1] + 12;
      const together = drawings[0]!.map((layer, k): Layer => ({
        ...layer,
        paths: layer.name === "BELOW" ? [] : drawings.flatMap((d, i) => d[k]!.paths.map((p) => move(p, [0, i * pitch]))),
        labels: drawings.flatMap((d, i) => (d[k]!.labels ?? []).map((l) => ({ ...l, at: [l.at[0], l.at[1] + i * pitch] as P2 }))),
      }));
      files.push({ name: `${folder}/all-layers.dxf`, data: writeDxf(together) }, { name: `${folder}/all-layers.svg`, data: writeSvg(together, `${part.label}, all layers`) });

      const planed = slabs.flatMap((l, i) => (sheet - l.thickness > 0.05 ? [`layer ${i + 1} to ${mm(l.thickness)} mm`] : []));
      list.push(`${n + 1}. ${part.label}: make ${part.quantity}. ${slabs.length} layer${slabs.length > 1 ? "s" : ""}, stacked ${direction}: layer 1 is at ${from}, layer ${slabs.length} at ${to}. Height of the stack ${mm(height)} mm.`,
        ...(planed.length ? [`   Plane down ${planed.join(" and ")}.`] : []),
        ...(pins.length ? [`   ${pins.length} pin hole${pins.length > 1 ? "s" : ""} of ${mm(pin)} mm, pins ${mm(height)} mm long.`] : []),
        ...(loose.length ? [`   Loose pieces: ${loose.join(", ")}. They are lettered from a. Glue them where they sit on the outline in layer BELOW.`] : []),
        ...(good && part.role !== "chassis" && roundness(part) > 0.95 ? ["   This part is round: turning it on a lathe is easier (export Lathe profiles)."] : []),
        ...(good ? [] : [`   NOT RECOMMENDED in this way. Better: ${better(part)}.${advice}`]));
    }
    const left = made(design).filter((p) => !chosen.includes(p)).map((part) => {
      const { min, max } = measured(design, part.body);
      const sides = [0, 1, 2].map((k) => max[k as 0] - min[k as 0]).sort((a, b) => a - b);
      return part.label === "Dowel" ? `- ${part.quantity} x Dowel: buy ${mm(sides[0]!)} mm dowel rod and cut ${part.quantity} piece${part.quantity > 1 ? "s" : ""} of ${mm(sides[2]!)} mm.` : `- ${part.quantity} x ${part.label}: ${better(part)}.`;
    });
    const notes = text(
      header(design),
      ["STACKED SHEETS", `Sheet: ${mm(sheet)} mm. 1 drawing unit = 1 mm.`,
        "OUTLINE (red): cut outside. HOLES (blue): cut inside. PINS (green): drill or cut. LABEL and BELOW (grey): do not cut. BELOW is the layer underneath, to place loose pieces.",
        kerf ? `Cut width ${mm(kerf)} mm: all lines are already moved by half of it into the waste. Turn off the offset in your CAM program.` : "The lines are the true size. Set the offset for your cutter or laser in the CAM program."],
      ["PARTS", ...list],
      ...(left.length ? [["NOT IN THESE SHEETS, BUT NEEDED", ...left]] : []),
      ["ASSEMBLY", "Cut everything, then sort the layers by number.", "Put pins into the holes, spread wood glue thinly and press the stack together until it is dry. Use child-safe glue.",
        "Each layer has the shape that fits its thickness best. Sand the small steps on slopes and rounded edges smooth.",
        "Axle bores that run along the sheets are left out on purpose. Drill them after gluing, and finish pockets and holes that come out stepped, to the sizes below.",
        ...chosen.flatMap((p) => p.functionalZones.filter((z) => z.kind !== "wheel-tread").map((z) => `- ${p.label}: ${z.kind.replace("-", " ")} ${mm(z.size.diameter)} mm, ${mm(z.size.length)} mm long, middle at X ${mm(z.centre[0])}, Y ${mm(z.centre[1])}, Z ${mm(z.centre[2])}`))],
      ...(warnings.length ? [["WARNINGS", ...warnings]] : []), hardware(design), safety(design),
    );
    return { data: zip([...files, { name: "README.txt", data: notes }]), warnings };
  },
};
