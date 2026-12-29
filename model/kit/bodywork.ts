/** Arched roofs, walled bodies and round seats, shared by several vehicles. */
import type { Axis, Builder, Expr, Expr3, Span } from "../builder.ts";

/** Straight edge of a roof below its arch. */
export const ROOF_EDGE = 2;

/** Defines the height of the roof's underside, where walls end. Needs the `roofRadius` parameter. */
export function roofParams(b: Builder): void {
  b.derive("roofRise", "roofRadius - sqrt(roofRadius^2 - (bodyWidth / 2)^2)", "How much higher the middle of the roof is than its edges");
  b.derive("eaves", `height - roofRise - ${ROOF_EDGE} mm`, "Underside of the roof, where the walls end");
}

/** An arched roof with a flat underside. `corners` rounds the vertical corners at the chosen ends. */
export function roof(b: Builder, body: string, x: Span, o: { corner: Expr; ends: "both" | "rear" }): void {
  const side = "bodyWidth / 2";
  // A round cannot follow a corner that is tighter than itself.
  b.derive("roofRound", `min(edgeRadius, 1.4 mm, if(lt(${o.corner}, 0.1 mm), 1.4 mm, 0.8 * (${o.corner})))`, "Rounding of the roof's top edges");
  b.box(body, { body }, x, [`-${side}`, side], ["eaves", "height + 1 mm"]);
  const xs = o.ends === "both" ? x : [x[0]];
  b.round(`${body} corners`, body, o.corner, xs.flatMap((at): Expr3[] => [[at, side, "eaves + 1 mm"], [at, `-${side}`, "eaves + 1 mm"]]));
  b.cylinder(`${body} arch`, { intersect: body }, { base: [`(${x[0]}) - 1 mm`, 0, "height - roofRadius"], axis: "X", r: "roofRadius", h: `(${x[1]}) - (${x[0]}) + 2 mm` });
  const middle = `((${x[0]}) + (${x[1]})) / 2`;
  const sides: Expr3[] = [[middle, side, "height - roofRise"], [middle, `-${side}`, "height - roofRise"]];
  // A rounded corner makes the end and side edges one smooth chain.
  const chained = b.v(o.corner) >= 0.1;
  // Edges that meet at sharp corners are rounded one after the other: together they fail on steep arches.
  if (!chained) b.round(`${body} side edges`, body, "roofRound", sides);
  b.round(`${body} rear edge`, body, "roofRound", [[x[0], 0, "height"]]);
  if (!chained || o.ends === "rear") b.round(`${body} front edge`, body, "roofRound", [[x[1], 0, "height"]]);
}

/** Ribs on top of the side walls that drop into grooves in the roof, so that it sits straight when glued. */
export function roofRibs(b: Builder, walls: string, roofBody: string, x: Span, o: { outside: Expr; wall: Expr }): void {
  b.derive("ribWidth", `min(1.2 mm, (${o.wall}) - 0.4 mm)`, "Width of the ribs that locate the roof");
  for (const [side, sign] of [["left", "1"], ["right", "-1"]] as const) {
    const y = `${sign} * ((${o.outside}) - (${o.wall}) / 2)`;
    b.box(`Roof rib ${side}`, { join: walls }, x, [`${y} - ribWidth / 2`, `${y} + ribWidth / 2`], ["eaves - 0.5 mm", "eaves + 1 mm"]);
    b.box(`Roof groove ${side}`, { cut: roofBody }, [`(${x[0]}) - printClearance - 0.1 mm`, `(${x[1]}) + printClearance + 0.1 mm`], [`${y} - ribWidth / 2 - printClearance`, `${y} + ribWidth / 2 + printClearance`], ["eaves - 1 mm", "eaves + 1.2 mm"]);
  }
}

/** A box with rounded edges along one axis, as a new body to combine with others. */
export function roundedBox(b: Builder, body: string, x: Span, y: Span, z: Span, along: "X" | "Y" | "Z", radius: Expr): void {
  b.box(body, { body }, x, y, z);
  const mid = ([from, to]: Span) => `((${from}) + (${to})) / 2`;
  const picks: Expr3[] = [];
  for (const i of [0, 1] as const)
    for (const j of [0, 1] as const) picks.push(along === "X" ? [mid(x), y[i], z[j]] : along === "Y" ? [x[i], mid(y), z[j]] : [x[i], y[j], mid(z)]);
  b.round(`${body} rounding`, body, radius, picks);
}

/** How far the top of a lying cylinder drops at a distance from its middle. */
export const drop = (radius: Expr, offset: Expr): string => `((${radius}) - sqrt((${radius})^2 - (${offset})^2))`;

/** A flat round seat cut into a lying cylinder, so that a flat-bottomed dome or chimney stands on it without a gap. */
export function seat(b: Builder, name: string, targets: string[], at: Expr3, radius: Expr): void {
  b.cylinder(`${name} seat`, { cut: targets }, { base: at, axis: "Z" as Axis, r: `(${radius}) + printClearance`, h: "40 mm" });
}

/** A low round dome with a flat underside, from `z` up to `top`. */
export function dome(b: Builder, body: string, at: Expr3, radius: Expr, top: Expr, visible: Expr): void {
  b.cylinder(body, { body }, { base: at, axis: "Z", r: radius, h: `(${top}) - (${at[2]})` });
  b.round(`${body} crown`, body, `min(0.8 * (${radius}), 0.85 * (${visible}))`, [[`(${at[0]}) + (${radius})`, at[1], top]]);
}
