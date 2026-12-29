/**
 * Closed cabs and bodies with windows: a ring of walls, open above and below, around a dark core that shows as glass
 * in every window. The core stands on the deck and lines up the walls; the roof closes the top.
 */
import type { Axis, Builder, Expr, Expr3, Span } from "../builder.ts";
import { roofRibs, roundRect } from "./bodywork.ts";
import { dowelJoint } from "./hardware.ts";
import { CHASSIS } from "./names.ts";

/** Thickness of the walls around the core. */
export const CABIN_WALL = "cabinWall";

/** Top of the block behind the windows, just under the roof. */
export const CORE_TOP = "(eaves - max(printClearance, 0.1 mm))";

/** What two dowel sockets must keep from the ends of the block, in all: its walls and gaps, a socket, and 1.25 mm beside each. */
export const CORE_ENDS = `(2 * ${CABIN_WALL} + 2 * coreGap + dowelSocket + 2.5 mm)`;

/**
 * Where raked ends start to lean, as an expression: just under the windows if an upright foot of a clear 2 mm is left there
 * for the rounded corners to turn in, or else right at the deck. `corner` is the
 * rounding, `under` the distance below the windows.
 */
export const leanStart = (b: Builder, corner: Expr, under = "1 mm"): string =>
  b.v(`windowSill - ${under} - deckHeight - max(${corner}, ${CABIN_WALL} + printClearance) * rakeKink`) >= 2 ? `windowSill - ${under}` : "deckHeight";

export interface CabinShape {
  body: string;
  /** Ends at deck level. */
  x: Span;
  /** Half the width. */
  side: string;
  /** Rounding of the corners. */
  corner: string;
  /** Ends that lean back above `belt`, by the angle in the parameter `windscreenAngle`. */
  raked: "none" | "front" | "both";
  /** Where the upright lower part of a raked end stops. */
  belt: string;
  /** False when a raked end leans right from the deck, without an upright part. */
  foot?: boolean;
  /** A square rear end stands against a neighbour. */
  squareRear: boolean;
}

/** Defines the sizes of the windows and walls. Needs `eaves`, `windowHeight` and, for raked ends, `windscreenAngle`. */
export function cabinParams(b: Builder, raked: boolean): void {
  b.derive(CABIN_WALL, "2 mm", "Thickness of the walls around the windows");
  b.derive("windowTop", "eaves - max(1.2 mm, 0.3 * (eaves - deckHeight - windowHeight))", "Upper edge of the windows");
  b.derive("windowSill", "windowTop - windowHeight", "Lower edge of the windows");
  if (!raked) return;
  b.count("rakeRun", "cos(windscreenAngle) / sin(windscreenAngle)", "How far the windscreen leans back for each mm of height");
  b.count("rakeInset", "1 / sin(windscreenAngle)", "Horizontal width of a leaning wall of 1 mm");
  b.count("rakeKink", "tan(45 deg - windscreenAngle / 2)", "How much lower an inner wall starts to lean, for each mm of wall");
}

/** Position of a raked front at a height, `inset` behind its outer face. */
export const frontAt = (c: Pick<CabinShape, "x" | "belt">, z: Expr, inset: Expr = "0 mm"): string => `((${c.x[1]}) - ((${z}) - (${c.belt})) * rakeRun - (${inset}) * rakeInset)`;
const roofFront = (c: CabinShape): string => (c.raked === "none" ? `(${c.x[1]})` : frontAt(c, "eaves"));

/** Whether a raked end has an upright foot. */
const upright = (c: CabinShape): boolean => c.foot !== false;

function outline(c: CabinShape, inset: Expr, z: Span): [Expr, Expr][] {
  const [low, high] = z;
  const rear = `(${c.x[0]}) + (${inset})`;
  const front = `(${c.x[1]}) - (${inset})`;
  if (c.raked === "none") return [[rear, low], [front, low], [front, high], [rear, high]];
  const kink = `(${c.belt}) - (${inset}) * rakeKink`;
  const top = frontAt(c, high, inset);
  const ahead: [Expr, Expr][] = upright(c) ? [[front, low], [front, kink], [top, high]] : [[frontAt(c, low, inset), low], [top, high]];
  if (c.raked === "front") return [[rear, low], ...ahead, [rear, high]];
  return [...ahead, ...ahead.map(([x, zz]): [Expr, Expr] => [`-(${x})`, zz]).reverse()];
}

/** A block in the shape of the cabin, made `inset` smaller all round. */
function block(b: Builder, c: CabinShape, body: string, inset: Expr, z: Span, corner: string): void {
  const side = `(${c.side}) - (${inset})`;
  b.prism(body, { body }, { plane: "XZ", span: [`-(${side})`, side], points: outline(c, inset, z) });
  const [low, high] = z;
  const picks: Expr3[] = [];
  const pick = (x: string, from: Expr, to: Expr) => picks.push(...["", "-1 * "].map((sign): Expr3 => [x, `${sign}(${side})`, `((${from}) + (${to})) / 2`]));
  const front = `(${c.x[1]}) - (${inset})`;
  if (c.raked === "none") pick(front, low, high);
  else
    for (const sign of c.raked === "both" ? ["", "-1 * "] : [""]) {
      const kink = `(${c.belt}) - (${inset}) * rakeKink`;
      if (upright(c)) pick(`${sign}(${front})`, low, kink);
      pick(`${sign}(${upright(c) ? `(${front})` : frontAt(c, low, inset)} + ${frontAt(c, high, inset)}) / 2`, upright(c) ? kink : low, high);
    }
  if (c.raked !== "both" && !c.squareRear) pick(`(${c.x[0]}) + (${inset})`, low, high);
  b.round(`${body} corners`, body, corner, picks);
}

/** The walls, still solid. Add to them, then call `hollowCabin`. */
export function cabinWalls(b: Builder, c: CabinShape): void {
  block(b, c, c.body, "0 mm", ["deckHeight", "eaves"], c.corner);
}

/** Height of the upright edge at the foot of a slope that would end in a sharp one. */
const BLUNT = "1.2 mm";

/**
 * Makes the foot of a sloping front upright, also around its rounded corners, where it would be a sharp edge. `lean` is how
 * far the front goes back for each mm of height.
 */
export function bluntFoot(b: Builder, body: string, o: { front: Expr; lean: string; side: string; corner: string; ends: "front" | "both" }): void {
  // 60 degrees and steeper are fine
  if (b.v(o.lean) < 0.6) return;
  const x = `(${o.front}) - ${BLUNT} * ${o.lean}`;
  const z: Span = ["deckHeight - 1 mm", `deckHeight + ${BLUNT}`];
  const [tool, stay] = [`${body} foot`, `${body} foot, kept`];
  b.box(tool, { body: tool }, ["-bodyLength", "bodyLength"], ["-bodyWidth", "bodyWidth"], z);
  // What stays reaches past the sides, so that only the ends and corners are touched
  b.box(stay, { body: stay }, [o.ends === "both" ? `-(${x})` : "-2 * bodyLength", x], [`-(${o.side}) - 0.02 mm`, `(${o.side}) + 0.02 mm`], ["deckHeight - 3 mm", "deckHeight + 5 mm"]);
  const at = (end: string) => ["", "-"].map((sign): Expr3 => [end, `${sign}((${o.side}) + 0.02 mm)`, "deckHeight + 4 mm"]);
  b.round(`${stay} corners`, stay, o.corner, o.ends === "both" ? [...at(x), ...at(`-(${x})`)] : at(x));
  b.combine(`${tool} left over`, "cut", tool, [stay]);
  b.combine(`${body} foot upright`, "cut", body, [tool]);
}

/** Hollows the walls and makes the core. */
export function hollowCabin(b: Builder, c: CabinShape, core: string): void {
  if (c.raked === "both" && !upright(c)) bluntFoot(b, c.body, { front: c.x[1], lean: "rakeRun", side: c.side, corner: c.corner, ends: "both" });
  const tool = `${c.body} space`;
  block(b, c, tool, CABIN_WALL, ["deckHeight - 1 mm", "eaves + 1 mm"], `max(0.6 mm, (${c.corner}) - ${CABIN_WALL})`);
  b.combine(`${c.body} hollow`, "cut", c.body, [tool]);
  // Never quite touching: equal round shapes on top of each other cannot be told apart reliably.
  b.derive("coreGap", "max(printClearance, 0.05 mm)", "Gap between the walls and the block behind the windows");
  block(b, c, core, `${CABIN_WALL} + coreGap`, ["deckHeight", CORE_TOP], `max(0.6 mm, (${c.corner}) - ${CABIN_WALL} - coreGap)`);
}

/** Straight windows in both sides, evenly spread over a length. */
export function sideWindows(b: Builder, name: string, body: string, x: Span, count: number, z: Span = ["windowSill", "windowTop"]): void {
  if (count < 1) return;
  const room = `((${x[1]}) - (${x[0]}))`;
  const post = `min(2.6 mm, 0.3 * ${room} / ${count})`;
  const width = `(${room} - ${count - 1} * ${post}) / ${count}`;
  const key = name.replace(/\W+(\w)?/g, (_, c: string | undefined) => (c ?? "").toUpperCase()).replace(/^\w/, (c) => c.toLowerCase());
  b.derive(`${key}Width`, width, `Width of each of the ${name.toLowerCase()}`);
  b.prism(name, { cut: body }, { plane: "XZ", span: ["-bodyWidth", "bodyWidth"], ...roundRect([x[0], `(${x[0]}) + ${key}Width`], z, `min(1.6 mm, 0.3 * min(${key}Width, (${z[1]}) - (${z[0]})))`) });
  if (count > 1) b.repeat(`${name} repeated`, [name], [1, 0, 0], count, `${key}Width + ${post}`);
}

/** A side window whose front edge follows the windscreen, from `rear` to `margin` behind the front. Returns false when there is no room. */
export function cabWindow(b: Builder, name: string, c: CabinShape, rear: Expr, margin: Expr): boolean {
  const at = (z: Expr) => (c.raked === "none" ? `(${c.x[1]}) - (${margin})` : `min(${c.x[1]}, ${frontAt(c, z)}) - (${margin})`);
  const top = `(${at("windowTop")}) - (${rear})`;
  if (b.v(top) < 1.8) return false;
  for (const sign of c.raked === "both" ? ["", "-1 * "] : [""]) {
    const tool = sign ? `${name} rear` : name;
    const points: [Expr, Expr][] = [[rear, "windowSill"], [at("windowSill"), "windowSill"], [at("windowTop"), "windowTop"], [rear, "windowTop"]];
    b.prism(tool, { body: tool }, { plane: "XZ", span: ["-bodyWidth", "bodyWidth"], points: points.map(([x, z]) => [`${sign}(${x})`, z]) });
    b.round(`${tool} corners`, tool, `min(1.6 mm, 0.25 * windowHeight, 0.25 * (${top}))`, points.map(([x, z]) => [`${sign}(${x})`, 0, z]));
    b.combine(`${tool} opening`, "cut", c.body, [tool]);
  }
  return true;
}

/** Windscreens in the front, the rear or both ends: one pane, or two with a post between them. */
export function windscreens(b: Builder, name: string, c: CabinShape, o: { panes: 1 | 2; ends: "front" | "rear" | "both"; sill?: Expr; top?: Expr }): void {
  const sill = o.sill ?? "windowSill";
  const outer = `(${c.side}) - max(${CABIN_WALL} + 1.2 mm + 0.35 * (${c.corner}), 0.75 * (${c.corner}))`;
  const top = o.top ?? "windowTop";
  const z: Span = [sill, top];
  if (b.v(`(${top}) - (${sill})`) < 2) return;
  // Deep enough to pass the rounded corners inside as well, but short of the other end
  const depth = `${CABIN_WALL} + 0.6 mm + max(0 mm, (${c.corner}) - ${CABIN_WALL})`;
  const from = `max((${c.x[0]}) + ${CABIN_WALL} + 0.3 mm, ${c.raked === "none" ? `(${c.x[1]}) - (${depth})` : `${frontAt(c, top, CABIN_WALL)} - 0.6 mm - max(0 mm, (${c.corner}) - ${CABIN_WALL})`})`;
  const span: Span = o.ends === "rear" ? ["-bodyLength", `min((${c.x[1]}) - ${CABIN_WALL} - 0.3 mm, (${c.x[0]}) + ${depth})`] : [o.ends === "both" ? "-bodyLength" : from, "bodyLength"];
  const inner = o.panes === 2 ? "1.1 mm" : `-1 * (${outer})`;
  const radius = `min(1.6 mm, 0.3 * min((${outer}) - (${inner}), (${top}) - (${sill})))`;
  if (c.raked !== "none" && b.v("rakeRun") > 0.578) return squareScreens(b, name, c, { inner, outer, sill, top, radius, panes: o.panes });
  b.prism(name, { cut: c.body }, { plane: "YZ", span, ...roundRect([inner, outer], z, radius) });
  if (o.panes === 2) b.prism(`${name} right`, { cut: c.body }, { plane: "YZ", span, ...roundRect([`-1 * (${outer})`, `-1 * (${inner})`], z, radius) });
}

/** Openings cut square to a flat windscreen: cut level, their upper edges would be sharp. */
function squareScreens(b: Builder, name: string, c: CabinShape, o: { inner: string; outer: string; sill: Expr; top: Expr; radius: string; panes: 1 | 2 }): void {
  const z = `(((${o.sill}) + (${o.top})) / 2)`;
  const x = frontAt(c, z);
  const half = `(((${o.top}) - (${o.sill})) / 2 * rakeInset)`;
  const tools: string[] = [];
  for (const [side, y] of o.panes === 2 ? ([["", [o.inner, o.outer]], [" right", [`-1 * (${o.outer})`, `-1 * (${o.inner})`]]] as [string, Span][]) : ([["", [o.inner, o.outer]]] as [string, Span][])) {
    const tool = `${name}${side} tool`;
    b.prism(tool, { body: tool }, { plane: "YZ", span: [`${x} - ${CABIN_WALL} - 0.6 mm - max(0 mm, (${c.corner}) - ${CABIN_WALL})`, `${x} + 6 mm`], ...roundRect(y, [`${z} - ${half}`, `${z} + ${half}`], o.radius) });
    b.turn(`${tool} turned`, tool, [x, 0, z], [0, 1, 0], "windscreenAngle - 90 deg");
    tools.push(tool);
  }
  if (c.raked === "both") {
    const rear = tools.map((t) => `${t} rear`);
    b.mirror(`${name} tools rear`, [...tools], "YZ", rear);
    tools.push(...rear);
  }
  b.combine(name, "cut", c.body, tools);
}

/** Ribs under a roof along the straight part of the side walls. */
export function cabinRibs(b: Builder, c: CabinShape, roofBody: string): void {
  const front = `${roofFront(c)} - (${c.corner}) * ${c.raked === "none" ? "1" : "rakeInset"} - 1.5 mm`;
  const rear = c.raked === "both" ? `-(${front})` : `(${c.x[0]}) + ${c.squareRear ? "1.5 mm" : `(${c.corner}) + 1.5 mm`}`;
  if (b.v(front) - b.v(rear) < 2) return;
  roofRibs(b, c.body, roofBody, [rear, front], { outside: c.side, wall: CABIN_WALL });
}

/** Two dowels under a core. */
export function coreDowels(b: Builder, name: string, core: string, middle: Expr, apart: Expr): void {
  dowelJoint(b, `${name} front`, CHASSIS, core, [`(${middle}) + (${apart}) / 2`, 0, "deckHeight"]);
  dowelJoint(b, `${name} rear`, CHASSIS, core, [`(${middle}) - (${apart}) / 2`, 0, "deckHeight"]);
}

/** Round lamps let into a front, one on each side of the middle (or one in the middle). `back` and `tip` are positions along X. */
export function lamps(b: Builder, names: string[], target: string, o: { y: Expr; z: Expr; r: Expr; back: Expr; tip: Expr }): void {
  names.forEach((name, i) => {
    const y = names.length === 1 ? "0 mm" : `${i === 0 ? "" : "-1 * "}(${o.y})`;
    b.cylinder(`${name} socket`, { cut: target }, { base: [o.back, y, o.z], axis: "X", r: `(${o.r}) + printClearance`, h: "bodyLength" });
    b.cylinder(name, { body: name }, { base: [o.back, y, o.z], axis: "X", r: o.r, h: `(${o.tip}) - (${o.back})` });
    b.round(`${name} edge`, name, `min(0.5 mm, 0.3 * (${o.r}))`, [[o.tip, y, `(${o.z}) + (${o.r})`]]);
  });
}

/** Raised stripes on both sides, let into the walls. */
export function stripes(b: Builder, names: [string, string], target: string, o: { side: string; x: Span; z: Span }): void {
  const [left, right] = names;
  const [low, high] = o.z;
  const radius = `min(1 mm, 0.4 * ((${high}) - (${low})))`;
  const gap = "printClearance";
  for (const [name, sign] of [[left, 1], [right, -1]] as const) {
    const y = (from: string, to: string): Span => (sign === 1 ? [from, to] : [`-(${to})`, `-(${from})`]);
    b.prism(`${name} groove`, { cut: target }, { plane: "XZ", span: y(`(${o.side}) - 0.6 mm`, "bodyWidth"), ...roundRect([`(${o.x[0]}) - ${gap}`, `(${o.x[1]}) + ${gap}`], [`(${low}) - ${gap}`, `(${high}) + ${gap}`], `${radius} + ${gap}`) });
    b.prism(name, { body: name }, { plane: "XZ", span: y(`(${o.side}) - 0.6 mm`, `(${o.side}) + 0.5 mm`), ...roundRect(o.x, o.z, radius) });
  }
}
export const stripePrint = (o: { side: string; x: Span; z: Span }): { at: Expr3; down: Axis; note: string } => ({
  at: [`((${o.x[0]}) + (${o.x[1]})) / 2`, `(${o.side}) - 0.6 mm`, `((${o.z[0]}) + (${o.z[1]})) / 2`], down: "-Y", note: "Lies on its back, no supports. Glue it into the groove.",
});

/** Half the height of a stripe that leaves enough wall above and below it. */
export const STRIPE_HALF = "min(1.4 mm, 0.5 * (windowSill - deckHeight) - 0.8 mm - printClearance)";
/** Narrower stripes are left out. */
export const LEAST_STRIPE_HALF = 0.5;
/** A stripe between the deck and the windows. Needs the parameter `stripeHalf`. */
export const STRIPE_Z: Span = ["(deckHeight + windowSill) / 2 - stripeHalf", "(deckHeight + windowSill) / 2 + stripeHalf"];

/** Two lamps on the upright lower part of each end. Left out where that is too low for them. */
export function endLamps(b: Builder, c: CabinShape): string[] {
  b.derive("lampRadius", `min(2 mm, 0.5 * ((${c.belt}) - deckHeight) - 0.8 mm - printClearance)`, "Radius of the headlamps");
  b.derive("lampZ", `(deckHeight + ${c.belt}) / 2`, "Height of the headlamps");
  b.derive("lampY", `min(0.62 * (${c.side}), (${c.side}) - (${c.corner}) - lampRadius - 0.6 mm)`, "Distance of the headlamps from the middle");
  if (b.v("lampRadius") < 1.1 || b.v("lampY - lampRadius") < 1) return [];
  const front = ["Headlamp front left", "Headlamp front right"];
  const rear = ["Headlamp rear left", "Headlamp rear right"];
  for (const [i, name] of rear.entries())
    b.cylinder(`${name} socket`, { cut: c.body }, { base: [`-1 * (${c.x[1]}) - 2 mm`, `${i === 0 ? "" : "-1 * "}lampY`, "lampZ"], axis: "X", r: "lampRadius + printClearance", h: "2.8 mm" });
  lamps(b, front, c.body, { y: "lampY", z: "lampZ", r: "lampRadius", back: `(${c.x[1]}) - 0.8 mm`, tip: `(${c.x[1]}) + 0.8 mm` });
  b.mirror("Rear headlamps", front, "YZ", rear);
  return [...front, ...rear];
}
