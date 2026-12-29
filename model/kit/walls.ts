/** Open boxes for loose loads: a rim around the top, and side frames of ribs. */
import type { Builder, Expr, Expr3, Span } from "../builder.ts";
import { roundedBox } from "./bodywork.ts";

/** Thickness of a rim, and of the lip under it that fits inside the walls. */
export const RIM = "2 mm";
const LIP = "1.2 mm";

/**
 * A frame that lies on the walls and lines itself up with a lip inside them. `opening` is the space between the walls;
 * the hole in the rim is smaller by the lip. `trimLip` can shape the lip to walls that are not upright. Returns the half sizes of that hole.
 */
export function rim(b: Builder, body: string, o: { opening: Span; side: string; top: Expr; corner: string; trimLip?: (lip: string) => void }): { x: Span; side: string } {
  const gap = `(${LIP} + printClearance)`;
  const hole = { x: [`(${o.opening[0]}) + ${gap}`, `(${o.opening[1]}) - ${gap}`] as Span, side: `(${o.side}) - ${gap}` };
  const low = `(${o.top}) - ${RIM}`;
  roundedBox(b, body, ["-bodyLength / 2", "bodyLength / 2"], ["-bodyWidth / 2", "bodyWidth / 2"], [low, o.top], "Z", "cornerRadius");
  const lip = `${body} lip`;
  roundedBox(b, lip, [`(${o.opening[0]}) + printClearance`, `(${o.opening[1]}) - printClearance`], [`-(${o.side}) + printClearance`, `(${o.side}) - printClearance`], [`${low} - 1 mm`, `${low} + 0.5 mm`], "Z", `max(0.6 mm, (${o.corner}) - printClearance)`);
  o.trimLip?.(lip);
  b.combine(`${lip} joined`, "join", body, [lip]);
  const tool = `${body} hole`;
  roundedBox(b, tool, hole.x, [`-(${hole.side})`, hole.side], [`${low} - 2 mm`, `(${o.top}) + 1 mm`], "Z", `max(0.6 mm, (${o.corner}) - ${gap})`);
  b.combine(`${tool} cut`, "cut", body, [tool]);
  b.round(`${body} edge`, body, "min(edgeRadius, 0.9 mm)", topEdges(b, o.top));
  return hole;
}

/** Vertical ribs under a rail, one flat part for each side, let into the wall. The outline can be trimmed by `trim` before it is copied. */
export function ribFrames(b: Builder, names: [string, string], walls: string, o: { x: Span; z: Span; rail: Expr; wall: Expr; count: number; trim?: (body: string, gap: string) => void }): void {
  const [left, right] = names;
  b.derive("ribSink", `min(0.6 mm, (${o.wall}) - 1.2 mm)`, "How deep the ribs are let into the walls");
  b.derive("ribPitch", `((${o.x[1]}) - (${o.x[0]})) / ${o.count}`, "Distance between the ribs");
  b.derive("ribWide", "min(2.6 mm, 0.42 * ribPitch)", "Width of a rib");
  const inner = "bodyWidth / 2 - ribDepth - ribSink";
  /** The recess runs out past the walls above and below. */
  const make = (body: string, gap: string, outer: string, past: string) => {
    const y: Span = [inner, outer];
    b.box(body, { body }, [`(${o.x[0]}) - ${gap}`, `(${o.x[1]}) + ${gap}`], y, [`(${o.z[1]}) - (${o.rail}) - ${gap}`, `(${o.z[1]}) + ${past}`]);
    b.box(`${body} rib`, { join: body }, [`(${o.x[0]}) + 0.5 * ribPitch - 0.5 * ribWide - ${gap}`, `(${o.x[0]}) + 0.5 * ribPitch + 0.5 * ribWide + ${gap}`], y, [`(${o.z[0]}) - ${past}`, `(${o.z[1]}) - 0.5 * (${o.rail})`]);
    if (o.count > 1) b.repeat(`${body} ribs`, [`${body} rib`], [1, 0, 0], o.count, "ribPitch");
    o.trim?.(body, gap);
  };
  const recess = "Rib recess";
  make(recess, "printClearance", "bodyWidth", "1 mm");
  b.mirror("Right rib recess", [recess], "XZ", [`${recess} right`]);
  b.combine("Rib recesses", "cut", walls, [recess, `${recess} right`]);
  make(left, "0 mm", "bodyWidth / 2", "0 mm");
  b.mirror("Right rib frame", [left], "XZ", [right]);
}

/**
 * A rail all around the top of the walls with ribs hanging from it on both sides, in one part that slides on from above.
 * It follows the body's rounded corners. The walls must stand `ribDepth` inside the body's outline.
 */
export function ribCage(b: Builder, body: string, walls: string, o: { z: Span; rail: Expr; wall: Expr; count: number }): void {
  b.derive("ribSink", `min(0.6 mm, (${o.wall}) - 1.2 mm)`, "How deep the rail and ribs are let into the walls");
  b.derive("ribEnd", "bodyLength / 2 - max(1 mm, cornerRadius) - 0.5 mm", "End of the row of ribs, from the middle");
  b.derive("ribPitch", `2 * ribEnd / ${o.count}`, "Distance between the ribs");
  b.derive("ribWide", "min(2.6 mm, 0.42 * ribPitch)", "Width of a rib");
  const [low, high] = o.z;
  const make = (name: string, gap: string, out: string, past: string, corner: string) => {
    const inside = `${name} inside`;
    const [x, y] = [`bodyLength / 2 + ${out}`, `bodyWidth / 2 + ${out}`];
    const [ix, iy] = [`bodyLength / 2 - ribDepth - ribSink - ${gap}`, `bodyWidth / 2 - ribDepth - ribSink - ${gap}`];
    roundedBox(b, name, [`-(${x})`, x], [`-(${y})`, y], [`(${high}) - (${o.rail}) - ${gap}`, `(${high}) + ${past}`], "Z", corner);
    roundedBox(b, inside, [`-(${ix})`, ix], [`-(${iy})`, iy], [`(${high}) - (${o.rail}) - 2 mm`, `(${high}) + 2 mm`], "Z", `max(0 mm, cornerRadius - ribDepth - ribSink - ${gap})`);
    b.combine(`${name} ring`, "cut", name, [inside]);
    const ribX: Span = [`0.5 * ribPitch - ribEnd - 0.5 * ribWide - ${gap}`, `0.5 * ribPitch - ribEnd + 0.5 * ribWide + ${gap}`];
    const ribZ: Span = [`(${low}) - ${past}`, `(${high}) - 0.5 * (${o.rail})`];
    b.box(`${name} rib left`, { join: name }, ribX, [iy, y], ribZ);
    b.box(`${name} rib right`, { join: name }, ribX, [`-(${y})`, `-(${iy})`], ribZ);
    if (o.count > 1) b.repeat(`${name} ribs`, [`${name} rib left`, `${name} rib right`], [1, 0, 0], o.count, "ribPitch");
  };
  make("Rib recess", "printClearance", "1 mm", "1 mm", "0 mm");
  b.combine("Rib recesses", "cut", walls, ["Rib recess"]);
  make(body, "0 mm", "0 mm", "0 mm", "cornerRadius");
  b.round(`${body} edge`, body, "min(edgeRadius, 0.45 * (ribDepth + ribSink), 0.4 * railHeight)", topEdges(b, high));
}

/** One pick for each smooth chain around the top of the body's outline. */
const topEdges = (b: Builder, z: Expr): Expr3[] =>
  b.v("cornerRadius") >= 0.1 ? [["bodyLength / 2", 0, z]] : [["bodyLength / 2", 0, z], ["-bodyLength / 2", 0, z], [0, "bodyWidth / 2", z], [0, "-bodyWidth / 2", z]];
