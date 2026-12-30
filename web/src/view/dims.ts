/** Which dimensions to draw, and where. Model space: mm, x forward, y left, z up. Pure. */
import type { Vec3 } from "../../../model/types.ts";
import { COMPAT } from "../../../shared/compat.ts";
import { measure } from "../../../shared/hints.ts";
import type { PieceSpec } from "../../../shared/spec.ts";
import type { ViewName } from "./rig.ts";
import { TRACK_BOTTOM } from "./track.ts";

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

/** The clearance lines stick out this far past the couplers, in mm. */
export const CLEARANCE_ENDS = 6;

export function pieceDims(spec: PieceSpec, view: ViewName | null, azimuth: number, track: boolean): Dim[] {
  const p = spec.params;
  const m = measure(spec);
  const [L, B, W, H, wb] = [m.totalLength / 2, p.bodyLength / 2, p.bodyWidth / 2, m.overallHeight, p.wheelbase / 2];
  const widest = Math.max(W, m.axleLength / 2);
  const coupled = spec.options.coupler !== "none";
  const under = track ? -TRACK_BOTTOM : 0;
  const dim = (id: string, param: string | null, caption: string, value: number, a: Vec3, b: Vec3, out: Vec3, base: number, row: number): Dim => ({ id, param, caption, value, a, b, out, base, row });
  const down: Vec3 = [0, 0, -1];
  const r = p.wheelDiameter / 2;

  if (view === "side") {
    // Past the ends of the clearance lines.
    const side = track ? L + CLEARANCE_ENDS : L;
    return [
      dim("wheelbase", "wheelbase", "wheelbase", p.wheelbase, [-wb, 0, r], [wb, 0, r], down, under, 0),
      ...(coupled ? [dim("body", "bodyLength", "body", p.bodyLength, [-B, 0, p.deckHeight], [B, 0, p.deckHeight], down, under, 1)] : []),
      dim("length", "bodyLength", coupled ? "over couplers" : "length", m.totalLength, [-L, 0, coupled ? p.couplerHeight : p.deckHeight], [L, 0, coupled ? p.couplerHeight : p.deckHeight], down, under, coupled ? 2 : 1),
      dim("wheel", "wheelDiameter", "wheel", p.wheelDiameter, [-wb, 0, 0], [-wb, 0, p.wheelDiameter], [-1, 0, 0], side, 0),
      dim("height", m.highestParam, "overall height", H, [-wb, 0, 0], [0, 0, H], [-1, 0, 0], side, 1),
      ...(coupled ? [dim("coupler", "couplerHeight", "magnet centre", p.couplerHeight, [L, 0, 0], [L, 0, p.couplerHeight], [1, 0, 0], side, 0)] : []),
      dim("deck", "deckHeight", "deck", p.deckHeight, [B, 0, 0], [B, 0, p.deckHeight], [1, 0, 0], side, 1),
    ];
  }
  if (view === "front") {
    const side = track ? Math.max(widest, COMPAT.trackWidth.nominal / 2) : widest;
    const wall = track ? Math.max(side, COMPAT.tunnelArchRadius.nominal) : side;
    return [
      dim("gauge", "gauge", "gauge", p.gauge, [0, -p.gauge / 2, 0], [0, p.gauge / 2, 0], down, under, 0),
      dim("width", "bodyWidth", "width", p.bodyWidth, [0, -W, p.deckHeight], [0, W, p.deckHeight], down, under, 1),
      dim("wheel", "wheelDiameter", "wheel", p.wheelDiameter, [0, -p.gauge / 2, 0], [0, -p.gauge / 2, p.wheelDiameter], [0, -1, 0], wall, 0),
      dim("height", m.highestParam, "overall height", H, [0, -p.gauge / 2, 0], [0, 0, H], [0, -1, 0], wall, 1),
      ...(coupled ? [dim("coupler", "couplerHeight", "magnet centre", p.couplerHeight, [L, p.gauge / 2, 0], [L, 0, p.couplerHeight], [0, 1, 0], side, 0)] : []),
      dim("tread", "wheelWidth", "tread", p.wheelWidth, [0, (p.gauge - p.wheelWidth) / 2, p.wheelDiameter / 2], [0, (p.gauge + p.wheelWidth) / 2, p.wheelDiameter / 2], [0, 0, 1], H, 0),
    ];
  }
  if (view === "top") {
    const side = track ? Math.max(widest, COMPAT.trackWidth.nominal / 2) : widest;
    return [
      dim("wheelbase", "wheelbase", "wheelbase", p.wheelbase, [-wb, 0, r], [wb, 0, r], [0, -1, 0], side, 0),
      dim("length", "bodyLength", coupled ? "over couplers" : "length", m.totalLength, [-L, 0, 0], [L, 0, 0], [0, -1, 0], side, 1),
      dim("width", "bodyWidth", "width", p.bodyWidth, [-B, -W, 0], [-B, W, 0], [-1, 0, 0], L, 0),
      dim("gauge", "gauge", "gauge", p.gauge, [wb, -p.gauge / 2, 0], [wb, p.gauge / 2, 0], [1, 0, 0], L, 0),
    ];
  }
  // Any other direction: the three overall sizes, on the sides that face the viewer.
  const a = (azimuth * Math.PI) / 180;
  const sx = Math.sin(a) >= 0 ? 1 : -1;
  const sy = Math.cos(a) >= 0 ? -1 : 1;
  const z = track ? TRACK_BOTTOM : 0;
  const side = track ? Math.max(widest, COMPAT.trackWidth.nominal / 2) : widest;
  return [
    dim("length", "bodyLength", coupled ? "over couplers" : "length", m.totalLength, [-L, sy * W, z], [L, sy * W, z], [0, sy, 0], side, 0),
    dim("width", "bodyWidth", "width", p.bodyWidth, [sx * L, -W, z], [sx * L, W, z], [sx, 0, 0], L, 0),
    dim("height", m.highestParam, "overall height", H, [-sx * L, sy * W, 0], [-sx * L, sy * W, H], [-sx, 0, 0], L, 0),
  ];
}

/** Overall length of a straight layout, in the frame of the whole layout. */
export function layoutDims(specs: PieceSpec[], view: ViewName | null): Dim[] {
  if (view !== "side" && view !== "top") return [];
  const total = specs.reduce((sum, s) => sum + measure(s).totalLength, 0);
  const first = measure(specs[0]!).totalLength / 2;
  const last = measure(specs.at(-1)!).totalLength / 2;
  // The layout centres the middles of the first and last piece.
  const span = total - first - last;
  const [front, rear] = [span / 2 + first, -span / 2 - last];
  const side = view === "side";
  return [{ id: "layout", param: null, caption: "whole layout", value: total, a: [rear, 0, 13], b: [front, 0, 13], out: side ? [0, 0, -1] : [0, -1, 0], base: side ? -TRACK_BOTTOM : COMPAT.trackWidth.nominal / 2, row: 0 }];
}
