/** A 2.5D job for a CNC router: one drawing per side of the board, with a layer for every depth. */
import { booleanOpD, ClipType, EndType, FillRule, inflatePathsD, JoinType, type PathsD } from "clipper2-ts";
import { linesOf } from "../../shared/layout.ts";
import { pointOn, step, type Route } from "../../shared/routes.ts";
import { safeFileName } from "../../shared/spec.ts";
import { ApiError } from "../errors.ts";
import type { BodyMesh } from "../glb.ts";
import { zip, type ZipEntry } from "../zip.ts";
import { area, bounds, BLUE, GREEN, GREY, RED, writeDxf, writeSvg, type Layer, type P2, type Path } from "./drawing.ts";
import { fits, header, safety, text } from "./notes.ts";
import { fineMeshes, nest, outline, section, shadow, toPath } from "./outline.ts";
import { made, mm, type Exporter } from "./types.ts";

/** Slivers narrower than twice this are not pockets. */
const LEAST = 0.15;
const polygons = (list: P2[][]): PathsD => list.map((p) => p.map(([x, y]) => ({ x, y })));

/** What is missing from the full outline at a height: the pockets that are open there. */
function pockets(mesh: BodyMesh, full: PathsD, height: number): PathsD {
  const solid = polygons(section(mesh, { origin: [0, 0, height], x: [1, 0, 0], y: [0, 1, 0] }));
  const open = booleanOpD(ClipType.Difference, full, booleanOpD(ClipType.Union, solid, [], FillRule.EvenOdd, 6), FillRule.NonZero, 6);
  return inflatePathsD(inflatePathsD(open, -LEAST, JoinType.Miter, EndType.Polygon, 4, 6), LEAST, JoinType.Miter, EndType.Polygon, 4, 6);
}
const paths = (list: PathsD): Path[] => list.map((p) => toPath(p.map(({ x, y }): P2 => [x, y]))).filter((p) => Math.abs(area(p)) > 1);

/** The middle of a groove as exact lines and arcs. */
function centreLine(route: Route, off: number): Path {
  const segments: Path["segments"] = [];
  let s = 0;
  for (const part of route.parts) {
    const [a, b] = [step(pointOn(route, s), 0, off), step(pointOn(route, s + part.length), 0, off)];
    // The bulge of an arc is the tangent of a quarter of its angle.
    segments.push({ a: [a.x, a.y], b: [b.x, b.y], bulge: part.kind === "arc" ? Math.tan(part.turn / 4) : 0 });
    s += part.length;
  }
  return { closed: false, segments };
}

const mirrored = (path: Path): Path => ({ closed: path.closed, segments: path.segments.map((s) => ({ a: [s.a[0], -s.a[1]], b: [s.b[0], -s.b[1]], bulge: -s.bulge })) });

export const cncRouter: Exporter = {
  target: "cnc-router", label: "Router job for flat track (DXF and SVG)", category: "cnc", extension: "zip", options: [],
  description: "Flat track from one board: the outline to cut through, the grooves as pockets and as centre lines, each on its own layer.",
  run: async ({ design, signal }) => {
    const { spec } = design;
    const p = spec.params;
    const flat = linesOf(spec).routes.length > 0 && spec.archetype !== "ramp";
    if (!flat && spec.archetype !== "plug") throw new ApiError(422, "invalid", `A ${spec.archetype === "ramp" ? "ramp" : "support"} cannot be cut from a flat board in one plane. Use 2D profiles, stacked sheets or STEP.`);
    const meshes = await fineMeshes(design, signal);
    const files: ZipEntry[] = [];
    const lines: string[] = [];
    const warnings: string[] = [];
    for (const part of made(design)) {
      if (part.role !== "track" && part.role !== "plug") {
        lines.push(`${part.quantity} x ${part.label}: not in these drawings. 3D print it, or mill it from the STEP file.`);
        warnings.push(`${part.label} is not flat, so it is not in this job. Export STEP for it.`);
        continue;
      }
      const mesh = meshes.get(part.body)!;
      const full = shadow(mesh, (x, y) => [x, y]);
      const edge = outline([full]);
      const [H, d] = [p["trackHeight"] ?? p["height"]!, p["grooveDepth"] ?? 0];
      const top: Layer[] = [{ name: "OUTLINE", color: RED, paths: [...edge.outer, ...edge.holes] }];
      const under: Layer[] = [];
      if (part.role === "track") {
        const { routes } = linesOf(spec);
        const middles = routes.flatMap((r) => [-1, 1].map((side) => centreLine(r, (side * p["grooveSpacing"]!) / 2)));
        // Deeper pockets, such as the one for an end stop, are cut apart from the grooves.
        const deep = pockets(mesh, full, H - d - 0.4);
        const shallow = booleanOpD(ClipType.Difference, pockets(mesh, full, H - d / 2), deep, FillRule.NonZero, 6);
        const grooves = nest(paths(shallow));
        top.push({ name: "GROOVE_POCKETS", color: BLUE, paths: [...grooves.outer, ...grooves.holes] }, { name: "GROOVE_CENTRES", color: GREEN, paths: middles });
        const deeper = spec.options["both"] === true ? [] : paths(deep);
        if (deeper.length) top.push({ name: "DEEP_POCKETS", color: BLUE, paths: deeper });
        if (spec.archetype === "buffer") lines.push(`DEEP_POCKETS: ${mm(H / 2 + 0.3)} mm deep, for the tenon of the stop.`);
        if (spec.options["both"] === true) {
          const below = nest(paths(pockets(mesh, full, d / 2)).map(mirrored));
          under.push({ name: "OUTLINE", color: GREY, paths: [...edge.outer, ...edge.holes].map(mirrored) }, { name: "GROOVE_POCKETS", color: BLUE, paths: [...below.outer, ...below.holes] }, { name: "GROOVE_CENTRES", color: GREEN, paths: middles.map(mirrored) });
        }
        if (spec.archetype === "roadcrossing") {
          const lip = Math.min(4, 0.35 * H);
          const below = nest(paths(pockets(mesh, full, lip / 2)).map(mirrored));
          under.push({ name: "OUTLINE", color: GREY, paths: [...edge.outer, ...edge.holes].map(mirrored) }, { name: "LIP_POCKETS", color: BLUE, paths: [...below.outer, ...below.holes] });
          lines.push(`LIP_POCKETS (underside): ${mm(lip)} mm deep.`);
        }
      }
      const name = safeFileName(part.label, "part");
      const { min, max } = bounds(edge.outer);
      lines.push(`${part.quantity} x ${part.label}: board ${mm(H)} mm thick, at least ${mm(max[0] - min[0], 1)} x ${mm(max[1] - min[1], 1)} mm.`);
      files.push({ name: `${name}-top.dxf`, data: writeDxf(top) }, { name: `${name}-top.svg`, data: writeSvg(top, `${part.label}, top`) });
      if (under.length) files.push({ name: `${name}-underside.dxf`, data: writeDxf(under) }, { name: `${name}-underside.svg`, data: writeSvg(under, `${part.label}, underside, seen from below`) });
    }
    const track = spec.archetype !== "plug";
    const notes = text(
      header(design),
      ["ROUTER JOB", "1 drawing unit = 1 mm. X 0 is end A, Y 0 the middle of the track.",
        "OUTLINE (red): cut through the board, tool outside the line. Pegs and sockets are part of it.",
        ...(track ? [
          `GROOVE_POCKETS (blue): clear to a depth of ${mm(p["grooveDepth"]!)} mm, tool inside the line. They include the wider mouths at the ends.`,
          `GROOVE_CENTRES (green): use these instead with a straight cutter of ${mm(p["grooveWidth"]!)} mm, one pass along the line, ${mm(p["grooveDepth"]!)} mm deep. Then widen the mouths at the ends with a file.`,
        ] : []),
        ...(files.some((f) => f.name.includes("underside")) ? ["The underside is drawn as you see it after turning the board over about its length. Register it on two pins or a fence. Its grey outline is only for reference."] : []),
        `Inside corners take the radius of the tool. The narrowest place to pass is ${track ? `the slot of the socket, ${mm(p["slotWidth"]!)} mm` : "beside the neck"}, so use a cutter of 6 mm or less.`],
      ["PARTS", ...lines],
      ["AFTERWARDS", ...(track ? [`Bevel the long edges by ${mm(p["edgeBevel"]!)} mm and the edges of the grooves by ${mm(p["grooveBevel"]!)} mm, with a V cutter or sandpaper.`] : []), "Use hard, close-grained wood such as beech or maple. Let the grain run along the track: across it the pegs break off."],
      fits(design), safety(design),
    );
    return { data: zip([...files, { name: "README.txt", data: notes }]), warnings };
  },
};
