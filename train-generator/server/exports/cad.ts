/** Exports for CAD programs and viewers: STEP, the SolidCraft design itself, GLB. */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { rebuild } from "../../model/solidcraft.ts";
import { cancel, made, withFolder, type Exporter, type ExportOption } from "./types.ts";

const content: ExportOption = {
  key: "content", label: "Parts", type: "enum", default: "all", values: [{ value: "all", label: "Whole assembly" }, { value: "made", label: "Only the parts you make" }],
  help: "Bought parts are the magnets, screws and steel axles.",
};

export const step: Exporter = {
  target: "step", label: "STEP", category: "cad", extension: "step", options: [content],
  description: "Exact solids in mm for CAM and CAD programs. Every body keeps its name and place.",
  run: ({ design, options, signal, name }) => withFolder(async (folder) => {
    const path = join(folder, "model.step");
    const all = design.plan.parts.flatMap((p) => p.bodies);
    const kept = options["content"] === "made" ? made(design).flatMap((p) => p.bodies) : all;
    const left = all.filter((b) => !kept.includes(b));
    // One component for each body: every program shows their names, while many ignore the names of bodies.
    await rebuild(design.sc, {}, {
      after: [
        { command: "component.from_bodies", params: { bodies: all } },
        { command: "component.rename", params: { component: "root", name } },
        ...(left.length ? [{ command: "browser.visibility", params: { visible: false, items: left } }] : []),
        { command: "file.export", params: { path, format: "step", visible_only: left.length > 0, instance_suffix: false } },
      ],
      ...cancel(signal),
    });
    return { data: await readFile(path), warnings: [] };
  }),
};

export const solidcraft: Exporter = {
  target: "solidcraft", label: "SolidCraft design", category: "cad", extension: "sc", options: [],
  description: "The parametric model with its named parameters and full history, to go on in SolidCraft.",
  run: async ({ design }) => ({ data: await readFile(design.sc), warnings: [] }),
};

export const glb: Exporter = {
  target: "glb", label: "GLB", category: "cad", extension: "glb",
  description: "A coloured mesh in metres for viewers, game engines and presentations. Not for making parts.",
  options: [{ key: "tolerance", label: "Mesh tolerance (mm)", type: "number", default: 0.02, min: 0.005, max: 0.2, help: "How far the mesh may stand off a curved face. Smaller is smoother and larger to download." }],
  run: ({ design, options, signal }) => withFolder(async (folder) => {
    const path = join(folder, "model.glb");
    await rebuild(design.sc, {}, { after: [{ command: "file.export", params: { path, format: "glb", chord: options["tolerance"], hierarchy: false } }], ...cancel(signal) });
    return { data: await readFile(path), warnings: [] };
  }),
};
