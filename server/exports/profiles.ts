/** Flat outlines of every part and of the whole vehicle, for lasers, routers and scroll saws. */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { rebuild } from "../../model/solidcraft.ts";
import type { Command } from "../../model/types.ts";
import { safeFileName } from "../../shared/spec.ts";
import { readGlb } from "../glb.ts";
import { zip, type ZipEntry } from "../zip.ts";
import { BLUE, GREY, readDxf, RED, writeDxf, writeSvg, type Layer, type P2 } from "./drawing.ts";
import { hardware, header, safety, text } from "./notes.ts";
import { cuttable, FINE, outline, shadow } from "./outline.ts";
import { breathe, cancel, made, mm, withFolder, type Exporter } from "./types.ts";

/** Narrower openings are left out: they are gaps between parts seen edge-on, and no cutter makes them. */
const LEAST_OPENING = 0.5;

interface View {
  name: "side" | "top" | "front";
  x: [number, number, number];
  y: [number, number, number];
  yaw: number;
  pitch: number;
}
/** Drawing axes in model directions: side seen from the right, top from above, front from ahead. */
const VIEWS: View[] = [
  { name: "side", x: [1, 0, 0], y: [0, 0, 1], yaw: 0, pitch: 0 },
  { name: "top", x: [1, 0, 0], y: [0, 1, 0], yaw: 0, pitch: Math.PI / 2 },
  { name: "front", x: [0, 1, 0], y: [0, 0, 1], yaw: -Math.PI / 2, pitch: 0 },
];

export const cncProfiles: Exporter = {
  target: "cnc-profiles", label: "2D profiles (DXF and SVG)", category: "cnc", extension: "zip",
  description: "True-size side, top and front outlines of every part and of the whole vehicle, in mm with real arcs.",
  options: [
    { key: "edges", label: "Inner edges", type: "boolean", default: true, help: "Adds the visible inner edges on their own layer, to engrave or as a guide." },
    { key: "bought", label: "Bought parts", type: "boolean", default: false, help: "Also draws magnets, screws and axles." },
  ],
  run: ({ design, options, signal }) => withFolder(async (folder) => {
    const parts = options["bought"] ? design.plan.parts : made(design);
    const all = design.plan.parts.flatMap((p) => p.bodies);
    const subjects = [{ name: "whole-vehicle", label: design.spec.name, bodies: all }, ...parts.map((p) => ({ name: safeFileName(p.label, "part"), label: p.label, bodies: [p.body] }))];
    subjects.forEach((s, i) => { if (subjects.findIndex((o) => o.name === s.name) !== i) s.name = `${s.name}-${i}`; });

    const glb = join(folder, "mesh.glb");
    const file = (i: number, view: View) => join(folder, `${i}-${view.name}.dxf`);
    await rebuild(design.sc, {}, {
      after: [
        { command: "file.export", params: { path: glb, format: "glb", chord: FINE, hierarchy: false } },
        ...(options["edges"] ? subjects : []).flatMap(({ bodies }, i): Command[] => [
          { command: "browser.visibility", params: { visible: true, items: bodies, isolate: true } },
          ...VIEWS.map((view): Command => ({
            command: "file.export_view_dxf",
            params: { camera: { target: [0, 0, 0], yaw: view.yaw, pitch: view.pitch, distance: 1000, fov: 0 }, path: file(i, view), curves: "arcs", tangent_edges: false, zero: "origin", section: [] },
          })),
          { command: "browser.visibility", params: { visible: true, unisolate: true } },
        ]),
      ],
      ...cancel(signal),
    });

    const meshes = new Map(readGlb(await readFile(glb)).map((m) => [m.name, m]));
    const files: ZipEntry[] = [];
    const sizes: string[] = [];
    for (const view of VIEWS) {
      const project = (x: number, y: number, z: number): P2 => [x * view.x[0] + y * view.x[1] + z * view.x[2], x * view.y[0] + y * view.y[1] + z * view.y[2]];
      const shadows = new Map<string, ReturnType<typeof shadow>>();
      for (const body of new Set(subjects.flatMap((s) => s.bodies))) {
        shadows.set(body, shadow(meshes.get(body)!, project));
        await breathe();
      }
      for (const [i, subject] of subjects.entries()) {
        const { outer, holes } = cuttable(outline(subject.bodies.map((b) => shadows.get(b)!)), LEAST_OPENING);
        const layers: Layer[] = [{ name: "OUTLINE", color: RED, paths: outer }, { name: "HOLES", color: BLUE, paths: holes }];
        if (options["edges"]) layers.push({ name: "EDGES", color: GREY, paths: readDxf(await readFile(file(i, view), "utf8")).map((e) => e.path) });
        const name = `${subject.name}/${subject.name}-${view.name}`;
        files.push({ name: `${name}.dxf`, data: writeDxf(layers) }, { name: `${name}.svg`, data: writeSvg(layers, `${subject.label}, ${view.name}`) });
      }
    }
    for (const part of parts) {
      const body = design.bodies.find((b) => b.name === part.body)!;
      sizes.push(`${part.quantity} x ${part.label}: ${[0, 1, 2].map((a) => mm(body.max[a as 0] - body.min[a as 0])).join(" x ")} mm (length x width x height)`);
    }
    const notes = text(
      header(design),
      ["2D PROFILES", "1 drawing unit = 1 mm. Every part is drawn where it sits in the vehicle: X 0 is the middle, height 0 is the floor of the track groove.",
        `Layer OUTLINE: outer contour. Layer HOLES: openings that go right through. Openings narrower than ${LEAST_OPENING} mm are left out, because no cutter fits. Layer EDGES: visible inner edges, not for cutting.`,
        "The outlines are the shadow of each part, with no allowance for the tool. Rounded edges and pockets are not in a flat outline: finish them by hand, or mill from the STEP file."],
      ["PARTS", ...sizes], hardware(design), safety(design),
    );
    return { data: zip([...files, { name: "README.txt", data: notes }]), warnings: [] };
  }),
};
