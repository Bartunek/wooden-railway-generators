/** Which dimensions to draw, and where. Model space: mm, x forward, y left, z up. Pure. */
import type { Vec3 } from "../../../model/types.ts";
import { measure } from "../../../shared/hints.ts";
import { linesOf } from "../../../shared/layout.ts";
import { pointOn, routeLength, shiftArcs, step } from "../../../shared/routes.ts";
import type { PieceSpec } from "../../../shared/spec.ts";
import type { ViewName } from "./rig.ts";

export interface Dim {
  id: string;
  /** The parameter this dimension belongs to. */
  param: string | null;
  caption: string;
  value: number;
  a: Vec3;
  b: Vec3;
  /** Direction from the part to the dimension line: one of the main axes. */
  out: Vec3;
  /** Where the drawing ends in that direction, in mm along `out`. */
  base: number;
  /** 0 is the row closest to the drawing. */
  row: number;
}
/** A text with a line to the thing it names, for radii and angles. */
export interface Callout {
  id: string;
  param: string | null;
  text: string;
  at: Vec3;
  /** Where the text goes from there, in mm. */
  toward: Vec3;
}
export interface Drawing {
  dims: Dim[];
  callouts: Callout[];
}

const num = (v: number): string => String(Number(v.toFixed(1)));
const [DOWN, UP, FRONT, BACK, LEFT, RIGHT]: [Vec3, Vec3, Vec3, Vec3, Vec3, Vec3] = [[0, 0, -1], [0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];

export function pieceDims(spec: PieceSpec, view: ViewName | null, azimuth: number): Drawing {
  const p = spec.params;
  const { min, max, size } = measure(spec);
  const dim = (id: string, param: string | null, caption: string, value: number, a: Vec3, b: Vec3, out: Vec3, row: number): Dim =>
    ({ id, param, caption, value, a, b, out, base: out[0] ? (out[0] > 0 ? max[0] : -min[0]) : out[1] ? (out[1] > 0 ? max[1] : -min[1]) : out[2] > 0 ? max[2] : 0, row });
  const has = (key: string) => key in p;
  const track = linesOf(spec).routes.length > 0;
  const H = p["trackHeight"] ?? 0;
  const W = (p["trackWidth"] ?? 0) / 2;
  const callouts: Callout[] = [];
  const type = spec.archetype;
  const { ends } = linesOf(spec);

  if (view === "side") {
    if (type === "support") return { dims: [
      dim("height", "height", "seat", p["height"]!, [0, 0, 0], [0, 0, p["height"]!], BACK, 0), dim("overall", null, "overall", size[2], [0, 0, 0], [0, 0, max[2]], BACK, 1),
      dim("baseDepth", "baseDepth", "foot", p["baseDepth"]!, [-p["baseDepth"]! / 2, 0, 0], [p["baseDepth"]! / 2, 0, 0], DOWN, 0), dim("topDepth", "topDepth", "top", p["topDepth"]!, [-p["topDepth"]! / 2, 0, max[2]], [p["topDepth"]! / 2, 0, max[2]], UP, 0),
    ], callouts };
    const long = type === "plug" ? null : has("length") && type !== "wye" ? p["length"]! : null;
    const dims = [
      ...(long !== null ? [dim("length", "length", "length", long, [0, 0, 0], [long, 0, 0], DOWN, 0)] : []),
      ...(long === null || Math.abs(long - size[0]) > 0.05 ? [dim("overall", null, "over all", size[0], [min[0], 0, 0], [max[0], 0, 0], DOWN, long === null ? 0 : 1)] : []),
      ...(track ? [dim("trackHeight", "trackHeight", "track", H, [min[0], 0, 0], [min[0], 0, H], BACK, 0)] : [dim("height", "height", "height", size[2], [min[0], 0, 0], [min[0], 0, max[2]], BACK, 0)]),
    ];
    if (type === "ramp") {
      dims.push(dim("rise", "rise", "rise", p["rise"]!, [p["length"]!, 0, 0], [p["length"]!, 0, p["rise"]!], FRONT, 0), dim("top", null, "over all", max[2], [p["length"]!, 0, 0], [p["length"]!, 0, max[2]], FRONT, 1));
      const at = pointOn(linesOf(spec).routes[0]!, 0.12 * p["length"]!);
      callouts.push({ id: "easing", param: "easing", text: `R ${num(p["easing"]!)} bends`, at: [at.x, 0, at.z + H], toward: [10, 0, 26] });
    }
    if (type === "buffer") dims.push(dim("stopHeight", "stopHeight", "stop", p["stopHeight"]!, [p["length"]! - 2, 0, H], [p["length"]! - 2, 0, H + p["stopHeight"]!], FRONT, 0));
    return { dims, callouts };
  }
  if (view === "front") {
    if (type === "support") {
      const top = p["trackWidth"]! + 2 * p["seatPlay"]!;
      return { dims: [
        dim("baseWidth", "baseWidth", "foot", p["baseWidth"]!, [0, min[1], 0], [0, max[1], 0], DOWN, 0), dim("height", "height", "seat", p["height"]!, [0, min[1], 0], [0, -top / 2, p["height"]!], RIGHT, 0),
        dim("overall", null, "overall", size[2], [0, min[1], 0], [0, -top / 2, max[2]], RIGHT, 1), dim("seat", "seatPlay", "between the cheeks", top, [0, -top / 2, max[2]], [0, top / 2, max[2]], UP, 0),
        dim("cheek", "cheekHeight", "cheek", p["cheekHeight"]!, [0, top / 2, p["height"]!], [0, top / 2, max[2]], LEFT, 0),
      ], callouts };
    }
    if (!track) return { dims: [dim("width", "pegDiameter", "head", size[1], [0, min[1], 0], [0, max[1], 0], DOWN, 0), dim("height", "height", "height", size[2], [0, min[1], 0], [0, min[1], max[2]], RIGHT, 0)], callouts };
    const [s, g, d] = [p["grooveSpacing"]!, p["grooveWidth"]!, p["grooveDepth"]!];
    const end = type === "ramp" ? p["rise"]! : 0;
    return { dims: [
      dim("trackWidth", "trackWidth", "track width", 2 * W, [0, -W, end], [0, W, end], DOWN, 0),
      ...(size[1] > 2 * W + 0.05 ? [dim("overall", null, "over all", size[1], [0, min[1], 0], [0, max[1], 0], DOWN, 1)] : []),
      ...(type === "buffer" ? [] : [dim("grooveSpacing", "grooveSpacing", "groove spacing", s, [0, -s / 2, end + H - d], [0, s / 2, end + H - d], UP, 1), dim("grooveWidth", "grooveWidth", "groove", g, [0, (s - g) / 2, end + H - d], [0, (s + g) / 2, end + H - d], UP, 0)]),
      dim("trackHeight", "trackHeight", "height", H, [0, -W, end], [0, -W, end + H], RIGHT, 0),
      ...(type === "buffer" ? [dim("stopHeight", "stopHeight", "stop", p["stopHeight"]!, [0, W, H], [0, W, H + p["stopHeight"]!], LEFT, 0)] : [dim("grooveDepth", "grooveDepth", "groove depth", d, [0, W, end + H - d], [0, W, end + H], LEFT, 0)]),
    ], callouts };
  }

  const z = view === "top" ? max[2] : 0;
  // From above everything is at one level; elsewhere the overall sizes stand on the sides that face the viewer.
  if (view === "top") {
    const dims: Dim[] = [];
    if (type === "support") return { dims: [dim("baseWidth", "baseWidth", "foot", p["baseWidth"]!, [0, min[1], z], [0, max[1], z], BACK, 0), dim("baseDepth", "baseDepth", "foot", p["baseDepth"]!, [min[0], 0, z], [max[0], 0, z], RIGHT, 0)], callouts };
    if (has("length") && type !== "wye") dims.push(dim("length", "length", "length", p["length"]!, [0, 0, z], [p["length"]!, 0, z], RIGHT, 0));
    else if (type === "wye" && spec.options["middle"] === true) dims.push(dim("length", "length", "middle track", p["length"]!, [0, 0, z], [p["length"]!, 0, z], RIGHT, 0));
    dims.push(dim("overall-x", null, "over all", size[0], [min[0], 0, z], [max[0], 0, z], RIGHT, dims.length));
    if (track) dims.push(dim("trackWidth", "trackWidth", "width", 2 * W, [0, -W, z], [0, W, z], BACK, 0));
    if (size[1] > 2 * W + 0.05) dims.push(dim("overall-y", null, "over all", size[1], [min[0], min[1], z], [min[0], max[1], z], BACK, track ? 1 : 0));
    const last = ends.at(-1);
    if (has("spacing") && last) dims.push(dim("spacing", "spacing", "spacing", p["spacing"]!, [last.pose.x, 0, z], [last.pose.x, last.pose.y, z], FRONT, 0));
    const curve = linesOf(spec).routes.find((r) => r.parts.some((q) => q.kind === "arc"));
    if (curve) {
      const first = curve.parts[0]!;
      const mid = pointOn(curve, first.length * 0.62);
      const inward = first.kind === "arc" ? Math.sign(first.turn) : 1;
      const to = step(mid, 0, -inward * (W + 26));
      const radius = has("radius") ? p["radius"]! : shiftArcs(spec).radius;
      callouts.push({ id: "radius", param: has("radius") ? "radius" : null, text: `R ${num(radius)} to the middle`, at: [mid.x, mid.y, z], toward: [to.x - mid.x, to.y - mid.y, 0] });
      if (has("angle")) {
        const e = pointOn(curve, routeLength(curve));
        const out = step(e, 30);
        callouts.push({ id: "angle", param: "angle", text: `${num(p["angle"]!)}°`, at: [e.x, e.y, z], toward: [out.x - e.x, out.y - e.y, 0] });
      }
    } else if (type === "crossing") {
      const e = ends.find((x) => x.id === "D")!.pose;
      const out = step(e, 30);
      callouts.push({ id: "angle", param: "angle", text: `${num(p["angle"]!)}°`, at: [e.x, e.y, z], toward: [out.x - e.x, out.y - e.y, 0] });
    }
    if (type === "roadcrossing") dims.push(dim("roadWidth", "roadWidth", "road", p["roadWidth"]!, [(p["length"]! - p["roadWidth"]!) / 2, max[1], z], [(p["length"]! + p["roadWidth"]!) / 2, max[1], z], LEFT, 0));
    return { dims, callouts };
  }
  const a = (azimuth * Math.PI) / 180;
  const front = Math.sin(a) >= 0;
  const right = Math.cos(a) >= 0;
  const [x, y, back] = [front ? max[0] : min[0], right ? min[1] : max[1], front ? min[0] : max[0]];
  return { dims: [
    dim("overall-x", null, "over all", size[0], [min[0], y, 0], [max[0], y, 0], right ? RIGHT : LEFT, 0),
    dim("overall-y", null, "over all", size[1], [x, min[1], 0], [x, max[1], 0], front ? FRONT : BACK, 0),
    dim("overall-z", null, "height", size[2], [back, y, 0], [back, y, max[2]], front ? BACK : FRONT, 0),
  ], callouts };
}

/** Overall size of a layout, given its limits on the table. */
export function layoutDims(box: { min: [number, number]; max: [number, number] }, view: ViewName | null): Dim[] {
  if (view !== "top") return [];
  const { min, max } = box;
  return [
    { id: "layout-x", param: null, caption: "over all", value: max[0] - min[0], a: [min[0], min[1], 0], b: [max[0], min[1], 0], out: RIGHT, base: -min[1], row: 0 },
    { id: "layout-y", param: null, caption: "over all", value: max[1] - min[1], a: [min[0], min[1], 0], b: [min[0], max[1], 0], out: BACK, base: -min[0], row: 0 },
  ];
}
