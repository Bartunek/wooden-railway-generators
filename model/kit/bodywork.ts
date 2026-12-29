/** Arched roofs, walled bodies and round seats, shared by several vehicles. */
import type { Arc, Axis, Builder, Expr, Expr3, Span } from "../builder.ts";

/** Straight edge of a roof below its arch. */
export const ROOF_EDGE = 2;

/** Defines the height of the roof's underside, where walls end. Needs the `roofRadius` parameter. */
export function roofParams(b: Builder): void {
  b.derive("roofRise", "roofRadius - sqrt(roofRadius^2 - (bodyWidth / 2)^2)", "How much higher the middle of the roof is than its edges");
  b.derive("eaves", `height - roofRise - ${ROOF_EDGE} mm`, "Underside of the roof, where the walls end");
}

export interface RoofShape {
  corner: Expr;
  /** The ends whose corners are rounded. The other end stays square, against a neighbour. */
  ends: "both" | "rear" | "front" | "none";
  /** For a roof narrower than the vehicle: half its width, the drop of its arch and its underside. */
  narrow?: { side: string; rise: string; underside: string };
  /** Name of the parameter that holds the rounding of the top edges. */
  round?: string;
}

/** An arched roof with a flat underside. */
export function roof(b: Builder, body: string, x: Span, o: RoofShape): void {
  const { side, rise, underside } = o.narrow ?? { side: "bodyWidth / 2", rise: "roofRise", underside: "eaves" };
  const round = o.round ?? "roofRound";
  // A round cannot follow a corner that is tighter than itself.
  b.derive(round, `min(edgeRadius, 1.4 mm, if(lt(${o.corner}, 0.1 mm), 1.4 mm, 0.8 * (${o.corner})))`, "Rounding of the roof's top edges");
  b.box(body, { body }, x, [`-${side}`, side], [underside, "height + 1 mm"]);
  const xs = o.ends === "both" ? x : o.ends === "rear" ? [x[0]] : o.ends === "front" ? [x[1]] : [];
  if (xs.length) b.round(`${body} corners`, body, o.corner, xs.flatMap((at): Expr3[] => [[at, side, `${underside} + 1 mm`], [at, `-${side}`, `${underside} + 1 mm`]]));
  b.cylinder(`${body} arch`, { intersect: body }, { base: [`(${x[0]}) - 1 mm`, 0, "height - roofRadius"], axis: "X", r: "roofRadius", h: `(${x[1]}) - (${x[0]}) + 2 mm` });
  const middle = `((${x[0]}) + (${x[1]})) / 2`;
  const sides: Expr3[] = [[middle, side, `height - ${rise}`], [middle, `-${side}`, `height - ${rise}`]];
  // A rounded corner makes the end and side edges one smooth chain.
  const chained = b.v(o.corner) >= 0.1 && o.ends !== "none";
  // Edges that meet at sharp corners are rounded one after the other: together they fail on steep arches.
  if (!chained) b.round(`${body} side edges`, body, round, sides);
  // The first pick takes the side edges with it when the corners are round.
  const edges = { rear: () => b.round(`${body} rear edge`, body, round, [[x[0], 0, "height"]]), front: () => b.round(`${body} front edge`, body, round, [[x[1], 0, "height"]]) };
  if (o.ends === "front") {
    edges.front();
    edges.rear();
  } else {
    edges.rear();
    if (!chained || o.ends !== "both") edges.front();
  }
}

/** A raised middle part along a roof, joined to it. */
export function raisedRoof(b: Builder, roofBody: string, x: Span, top: Expr, rise: Expr): void {
  b.derive("raisedSide", "0.25 * bodyWidth", "Half the width of the raised part of the roof");
  const body = "Raised roof";
  roundedBox(b, body, x, ["-raisedSide", "raisedSide"], [`height - ${drop("roofRadius", "raisedSide")} - 0.6 mm`, top], "Z", "min(3 mm, 0.4 * raisedSide)");
  b.round("Raised roof edge", body, `min(edgeRadius, 1.2 mm, 0.45 * (${rise}))`, [[x[1], 0, top]]);
  b.combine("Raised roof joined", "join", roofBody, [body]);
}

/**
 * Ribs on top of the side walls that drop into grooves in the roof, so that it sits straight when glued. `top` is where the walls end, if not at the
 * eaves, and `over` how far the roof stands out from them.
 */
export function roofRibs(b: Builder, walls: string, roofBody: string, x: Span, o: { outside: Expr; wall: Expr; top?: Expr; over?: Expr }): void {
  b.derive("ribWidth", `min(1.2 mm, (${o.wall}) - 0.4 mm)`, "Width of the ribs that locate the roof");
  const shorter = "max(0 mm, printClearance - 0.2 mm)";
  const rib: Span = [`(${x[0]}) + ${shorter}`, `(${x[1]}) - ${shorter}`];
  for (const [side, sign] of [["left", "1"], ["right", "-1"]] as const) {
    // Far enough in to leave 1.2 mm of roof beside the groove
    const y = `${sign} * ((${o.outside}) - (${o.wall}) / 2 - max(0 mm, 1.2 mm + printClearance + ribWidth / 2 - (${o.over ?? "1 mm"}) - (${o.wall}) / 2))`;
    b.box(`Roof rib ${side}`, { join: walls }, rib, [`${y} - ribWidth / 2`, `${y} + ribWidth / 2`], [`(${o.top ?? "eaves"}) - 0.5 mm`, "eaves + 1 mm"]);
    b.box(`Roof groove ${side}`, { cut: roofBody }, [`${rib[0]} - printClearance - 0.1 mm`, `${rib[1]} + printClearance + 0.1 mm`], [`${y} - ribWidth / 2 - printClearance`, `${y} + ribWidth / 2 + printClearance`], ["eaves - 1 mm", "eaves + 1.2 mm"]);
  }
}

/** The outline of a rectangle with round corners, for `Builder.prism`. */
export function roundRect([u0, u1]: Span, [v0, v1]: Span, radius: Expr): { points: [Expr, Expr][]; arcs: Arc[] } {
  const r = `(${radius})`;
  const [lu, hu, lv, hv] = [u0, u1, v0, v1].map((e) => `(${e})`) as [string, string, string, string];
  const cut = "0.2928932";
  return {
    points: [[`${lu} + ${r}`, lv], [`${hu} - ${r}`, lv], [hu, `${lv} + ${r}`], [hu, `${hv} - ${r}`], [`${hu} - ${r}`, hv], [`${lu} + ${r}`, hv], [lu, `${hv} - ${r}`], [lu, `${lv} + ${r}`]],
    arcs: [
      { from: 1, through: [`${hu} - ${cut} * ${r}`, `${lv} + ${cut} * ${r}`] }, { from: 3, through: [`${hu} - ${cut} * ${r}`, `${hv} - ${cut} * ${r}`] },
      { from: 5, through: [`${lu} + ${cut} * ${r}`, `${hv} - ${cut} * ${r}`] }, { from: 7, through: [`${lu} + ${cut} * ${r}`, `${lv} + ${cut} * ${r}`] },
    ],
  };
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

/**
 * A flat seat cut into a lying cylinder (`on`), so that a flat-bottomed dome or chimney stands on it without a gap. It is
 * round, or goes right across where a wide dome would leave thin slivers of the cylinder standing beside it. `reach` carries
 * it on along the cylinder, forwards and to the rear, where only a thin wall would be left before the next cut or end.
 */
export function seat(b: Builder, name: string, targets: string[], at: Expr3, radius: Expr, on: { axis: Expr; radius: Expr }, reach: { front?: Expr; rear?: Expr } = {}): void {
  const r = `(${radius}) + printClearance`;
  const beside = `sqrt((${on.radius})^2 - ((${at[2]}) - (${on.axis}))^2) - (${r})`;
  if (!reach.front && !reach.rear && b.v(beside) >= 1) b.cylinder(`${name} seat`, { cut: targets }, { base: at, axis: "Z" as Axis, r, h: "40 mm" });
  else b.box(`${name} seat`, { cut: targets }, [`(${at[0]}) - (${r}) - (${reach.rear ?? "0 mm"})`, `(${at[0]}) + (${r}) + (${reach.front ?? "0 mm"})`], ["-bodyWidth", "bodyWidth"], [at[2], `(${at[2]}) + 40 mm`]);
}

/** A low round dome with a flat underside, from `z` up to `top`. */
export function dome(b: Builder, body: string, at: Expr3, radius: Expr, top: Expr, visible: Expr): void {
  b.cylinder(body, { body }, { base: at, axis: "Z", r: radius, h: `(${top}) - (${at[2]})` });
  b.round(`${body} crown`, body, `min(0.8 * (${radius}), 0.85 * (${visible}))`, [[`(${at[0]}) + (${radius})`, at[1], top]]);
}
