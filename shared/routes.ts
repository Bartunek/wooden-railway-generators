/** The centre lines and ends of a piece, worked out from its sizes alone. The same maths as the model, but independent of it. Pure. */
import type { ArchetypeId, OptionValue } from "./catalog.ts";

/** What these functions need of a piece. */
export interface Shape {
  archetype: ArchetypeId;
  params: Record<string, number>;
  options: Record<string, OptionValue>;
}

export interface Pose {
  x: number;
  y: number;
  /** Height of the underside of the track above the table. */
  z: number;
  /** Heading, counter-clockwise from +x, in radians. */
  angle: number;
}
export type EndId = "A" | "B" | "C" | "D";
export type JoinKind = "socket" | "peg" | "plain";

export interface End {
  id: EndId;
  /** The heading points out of the piece. */
  pose: Pose;
  join: JoinKind;
}

/** One stretch of a centre line. `length` is measured along it, seen from above. */
export type Part =
  | { kind: "line"; length: number }
  /** `turn` in radians, positive to the left. */
  | { kind: "arc"; length: number; radius: number; turn: number }
  | { kind: "ramp"; length: number; rise: number; easing: number };

export interface Route {
  from: EndId;
  to: EndId;
  start: Pose;
  parts: Part[];
}
export interface Lines {
  routes: Route[];
  /** In the order A, B, C, D. Kinds without track have none. */
  ends: End[];
}

const rad = (degrees: number): number => (degrees * Math.PI) / 180;

/** Slope angle and length of the straight middle of a ramp: two arcs of radius `R` joined by a tangent. */
export function rampShape(p: { length: number; rise: number; easing: number }): { slope: number; middle: number; largest: number } {
  const { length: L, rise: h, easing: R } = p;
  const slope = Math.atan2(L, 2 * R - h) - Math.acos(Math.min(1, (2 * R) / Math.hypot(L, 2 * R - h)));
  return { slope, middle: L * Math.cos(slope) + h * Math.sin(slope) - 2 * R * Math.sin(slope), largest: (L ** 2 + h ** 2) / (4 * h) };
}

/** Radius of the two equal arcs that move a track sideways by `spacing` over `length`. */
export const shiftRadius = (length: number, spacing: number): number => (length ** 2 + spacing ** 2) / (4 * spacing);

/** Moves by [along, to the left] in the frame of a pose. */
export const step = (p: Pose, along: number, left = 0): Pose =>
  ({ ...p, x: p.x + along * Math.cos(p.angle) - left * Math.sin(p.angle), y: p.y + along * Math.sin(p.angle) + left * Math.cos(p.angle) });

/** `inner` is given in the frame of `outer`. */
export const compose = (outer: Pose, inner: Pose): Pose => ({ ...step(outer, inner.x, inner.y), z: outer.z + inner.z, angle: outer.angle + inner.angle });

/** The pose that brings the frame `own` onto `target`. */
export function carry(own: Pose, target: Pose): Pose {
  const angle = target.angle - own.angle;
  const at = step({ x: 0, y: 0, z: 0, angle }, own.x, own.y);
  return { x: target.x - at.x, y: target.y - at.y, z: target.z - own.z, angle };
}
export const reverse = (p: Pose): Pose => ({ ...p, angle: p.angle + Math.PI });

/** Height of a ramp at a distance from its foot. */
export function rampHeight(r: { length: number; rise: number; easing: number }, x: number): number {
  const { slope } = rampShape(r);
  const R = r.easing;
  const bend = R * Math.sin(slope);
  const low = (d: number) => R - Math.sqrt(R * R - d * d);
  if (x <= bend) return low(Math.max(0, x));
  if (x >= r.length - bend) return r.rise - low(Math.max(0, r.length - x));
  return low(bend) + (x - bend) * Math.tan(slope);
}

/** The point `s` mm along a part. */
function along(start: Pose, part: Part, s: number): Pose {
  if (part.kind === "line") return step(start, s);
  if (part.kind === "ramp") return { ...step(start, s), z: start.z + rampHeight(part, s) };
  const side = Math.sign(part.turn);
  const a = s / part.radius;
  return { ...step(start, part.radius * Math.sin(a), side * part.radius * (1 - Math.cos(a))), angle: start.angle + side * a };
}

export const routeLength = (r: Route): number => r.parts.reduce((sum, p) => sum + p.length, 0);

/** The point `s` mm from the start of a route. */
export function pointOn(route: Route, s: number): Pose {
  let at = route.start;
  let left = Math.max(0, s);
  for (const [i, part] of route.parts.entries()) {
    if (left <= part.length || i === route.parts.length - 1) return along(at, part, Math.min(left, part.length));
    left -= part.length;
    at = along(at, part, part.length);
  }
  return at;
}

const line = (length: number): Part => ({ kind: "line", length });
const arc = (radius: number, turn: number): Part => ({ kind: "arc", radius, turn, length: radius * Math.abs(turn) });
const ORIGIN: Pose = { x: 0, y: 0, z: 0, angle: 0 };

/** Radius and angle of the two arcs of an S-bend or a splitter. */
export function shiftArcs(spec: Shape): { radius: number; turn: number; length: number } {
  const { params: p } = spec;
  const spacing = p["spacing"]!;
  const radius = spec.archetype === "splitter" ? shiftRadius(p["length"]!, spacing) : p["radius"]!;
  const turn = Math.acos(1 - spacing / (2 * radius));
  return { radius, turn, length: 2 * radius * Math.sin(turn) };
}

function plan(spec: Shape): Route[] {
  const { params: p, options: o } = spec;
  const side = o["hand"] === "right" ? -1 : 1;
  const from = (to: EndId, ...parts: Part[]): Route => ({ from: "A", to, start: ORIGIN, parts });
  const branch = (to: EndId, s: number) => from(to, arc(p["radius"]!, s * rad(p["angle"]!)));
  const shift = (to: EndId) => {
    const { radius, turn } = shiftArcs(spec);
    return from(to, arc(radius, side * turn), arc(radius, -side * turn));
  };
  switch (spec.archetype) {
    case "straight": case "gauge": case "roadcrossing": return [from("B", line(p["length"]!))];
    case "buffer": return [from("B", line(p["length"]!))];
    case "curve": return [branch("B", side)];
    case "sbend": return [shift("B")];
    case "switch": return [from("B", line(p["length"]!)), branch("C", side)];
    case "wye": return [branch("B", 1), branch("C", -1), ...(o["middle"] === true ? [from("D", line(p["length"]!))] : [])];
    case "splitter": return [from("B", line(p["length"]!)), shift("C")];
    case "double": return [from("B", line(p["length"]!)), { from: "C", to: "D", start: { ...ORIGIN, y: p["spacing"]! }, parts: [line(p["length"]!)] }];
    case "crossing": {
      const middle = { ...ORIGIN, x: p["length"]! / 2, angle: rad(p["angle"]!) };
      return [from("B", line(p["length"]!)), { from: "C", to: "D", start: step(middle, -p["across"]! / 2), parts: [line(p["across"]!)] }];
    }
    case "ramp": return [from("B", { kind: "ramp", length: p["length"]!, rise: p["rise"]!, easing: p["easing"]! })];
    case "support": case "plug": return [];
  }
}

export function routesOf(spec: Shape): Lines {
  const routes = plan(spec);
  const ends = new Map<EndId, End>();
  for (const r of routes)
    for (const [id, pose] of [[r.from, reverse(r.start)], [r.to, pointOn(r, routeLength(r))]] as const)
      if (!ends.has(id)) ends.set(id, { id, pose, join: (spec.options[`end${id}`] as JoinKind | undefined) ?? "plain" });
  return { routes, ends: [...ends.values()].sort((a, b) => a.id.localeCompare(b.id)) };
}
