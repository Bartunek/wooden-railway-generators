/** The section of the track, and how it is pushed along straight lines, curves and ramps. */
import type { Shape } from "../../shared/routes.ts";
import type { Builder, Expr, Expr3, Target } from "../builder.ts";
import type { Vec3 } from "../types.ts";

export type Points = [Expr, Expr][];
/** Middles of the tracks in one section, as expressions, from right to left. */
export type Lanes = string[];
const ONE: Lanes = ["0"];

export const bothSides = (spec: Shape): boolean => spec.options["both"] === true;

/** Corners of one groove in the top, from left to right or back. `y` is the middle of the groove. */
const grooveTop = (y: string): Points => [
  [`${y} + grooveWidth/2 + grooveBevel`, "trackHeight"], [`${y} + grooveWidth/2`, "trackHeight - grooveBevel"], [`${y} + grooveWidth/2`, "trackHeight - grooveDepth"],
  [`${y} - grooveWidth/2`, "trackHeight - grooveDepth"], [`${y} - grooveWidth/2`, "trackHeight - grooveBevel"], [`${y} - grooveWidth/2 - grooveBevel`, "trackHeight"],
];
const grooveUnder = (y: string): Points => [
  [`${y} - grooveWidth/2 - grooveBevel`, "0"], [`${y} - grooveWidth/2`, "grooveBevel"], [`${y} - grooveWidth/2`, "grooveDepth"],
  [`${y} + grooveWidth/2`, "grooveDepth"], [`${y} + grooveWidth/2`, "grooveBevel"], [`${y} + grooveWidth/2 + grooveBevel`, "0"],
];
/** Middles of the two grooves of a lane, right one first. */
const middles = (lane: string): string[] => [`${lane} - grooveSpacing/2`, `${lane} + grooveSpacing/2`];

/** The whole section as one outline of points [y, z], with its grooves or without them. */
export function section(o: { lanes?: Lanes; grooves: boolean; under: boolean }): Points {
  const { lanes = ONE } = o;
  const [right, left] = [`${lanes[0]!} - trackWidth/2`, `${lanes.at(-1)!} + trackWidth/2`];
  const grooves = lanes.flatMap(middles);
  return [
    [`${right} + edgeBevel`, "0"], ...(o.grooves && o.under ? grooves.flatMap(grooveUnder) : []), [`${left} - edgeBevel`, "0"],
    [left, "edgeBevel"], [left, "trackHeight - edgeBevel"],
    [`${left} - edgeBevel`, "trackHeight"], ...(o.grooves ? grooves.toReversed().flatMap(grooveTop) : []), [`${right} + edgeBevel`, "trackHeight"],
    [right, "trackHeight - edgeBevel"], [right, "edgeBevel"],
  ];
}

/** Outlines that cut single grooves. They reach a little out of the track, along the slope of the bevel. */
export function grooveCuts(under: boolean, lane = "0"): { name: string; points: Points }[] {
  const out = 0.5;
  return middles(lane).flatMap((y, i) => {
    const side = i === 0 ? "right" : "left";
    const [top, low] = [grooveTop(y), grooveUnder(y)];
    top[0] = [`${y} + grooveWidth/2 + grooveBevel + ${out}`, `trackHeight + ${out}`];
    top[5] = [`${y} - grooveWidth/2 - grooveBevel - ${out}`, `trackHeight + ${out}`];
    low[0] = [`${y} - grooveWidth/2 - grooveBevel - ${out}`, `-${out}`];
    low[5] = [`${y} + grooveWidth/2 + grooveBevel + ${out}`, `-${out}`];
    return [{ name: `${side} groove`, points: top }, ...(under ? [{ name: `${side} groove below`, points: low }] : [])];
  });
}

/** Pushes an outline from X `from` to `to`. */
export const bar = (b: Builder, name: string, target: Target, points: Points, from: Expr, to: Expr): void => b.prism(name, target, { plane: "YZ", span: [from, to], points });

export interface Turn {
  origin: Expr3;
  axis: Vec3;
  angle: Expr;
}
/** Turning about this brings the start of a curve to its end. `side` is 1 for a curve to the left. */
export const curveTurn = (side: 1 | -1, radius: Expr, angle: Expr): Turn => ({ origin: ["0", side === 1 ? String(radius) : `-(${radius})`, "0"], axis: [0, 0, side], angle });

/** Pushes an outline that stands at X 0 along a curve. */
export const curve = (b: Builder, name: string, target: Target, points: Points, turn: Turn): void => b.bend(name, target, { at: "0", points, centre: turn.origin, dir: turn.axis, angle: turn.angle });

/** Moves the points of an outline sideways. */
export const aside = (points: Points, y: Expr): Points => points.map(([u, v]) => [`${u} + ${y}`, v]);
/** Moves the points of an outline up. */
export const above = (points: Points, z: Expr): Points => points.map(([u, v]) => [u, `${v} + ${z}`]);
