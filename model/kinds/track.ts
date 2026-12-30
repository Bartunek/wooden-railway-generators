/** Kinds made of one body of track: straights, curves and junctions. */
import { crowding } from "../../shared/crowding.ts";
import { pointOn, routeLength, routesOf, step, type EndId, type JoinKind } from "../../shared/routes.ts";
import type { PieceSpec } from "../../shared/spec.ts";
import type { Builder, Expr3 } from "../builder.ts";
import { endParams, makeEnds, type Frame } from "../kit/ends.ts";
import { aside, bar, bothSides, curve, curveTurn, grooveCuts, section, type Turn } from "../kit/track.ts";

export const TRACK = "Track";

/** The end called `id`, with its peg or socket. */
function frames(spec: PieceSpec, list: (Omit<Frame, "join" | "relieved">)[]): Frame[] {
  const { ends } = routesOf(spec);
  const { relieved } = crowding(spec);
  return list.map((f) => ({ ...f, join: ends.find((e) => e.id === f.id)!.join, relieved: relieved.includes(f.id) }));
}
export const joinOf = (spec: PieceSpec, id: EndId): JoinKind => (spec.options[`end${id}`] as JoinKind | undefined) ?? "plain";

/**
 * A point on the underside with the most room around it: on a track, but clear of every groove, socket and bevel. A junction has
 * so many grooves that no formula fits all of them.
 */
function restPoint(spec: PieceSpec): Expr3 {
  const { params: p } = spec;
  const { routes, ends } = routesOf(spec);
  const lines = routes.map((r) => Array.from({ length: Math.ceil(routeLength(r) / 2) + 1 }, (_, i) => pointOn(r, i * 2)));
  const holes = ends.filter((e) => e.join === "socket").map((e) => e.pose);
  let best = { room: -Infinity, x: 0, y: 0 };
  for (const line of lines)
    for (const at of line)
      for (let side = -p["trackWidth"]! / 2; side <= p["trackWidth"]! / 2; side += 1) {
        const q = step(at, 0, side);
        let room = p["trackWidth"]! / 2 - p["edgeBevel"]! - Math.abs(side);
        for (const other of lines)
          for (const o of other) {
            const [dx, dy] = [q.x - o.x, q.y - o.y];
            if (Math.abs(dx * Math.cos(o.angle) + dy * Math.sin(o.angle)) > 1.6) continue;
            const off = Math.abs(dy * Math.cos(o.angle) - dx * Math.sin(o.angle));
            if (off < p["trackWidth"]!) room = Math.min(room, Math.abs(off - p["grooveSpacing"]! / 2) - p["grooveWidth"]! / 2 - p["grooveFlare"]!);
          }
        for (const e of holes) {
          const back = -((q.x - e.x) * Math.cos(e.angle) + (q.y - e.y) * Math.sin(e.angle));
          room = Math.min(room, back - p["socketReach"]! - p["socketDiameter"]! / 2);
        }
        if (room > best.room) best = { room, x: q.x, y: q.y };
      }
  return [best.x, best.y, 0];
}

/** Finishes a flat piece: ends, name, colour and the way it lies on the bed. */
function finish(b: Builder, spec: PieceSpec, list: Frame[]): void {
  makeEnds(b, TRACK, list, { under: bothSides(spec) });
  const at: Expr3 = b.trial ? [0, 0, 0] : restPoint(spec);
  b.part(TRACK, { slot: "track", role: "track", print: { at, down: "-Z", note: bothSides(spec) ? "Lies flat. The grooves underneath are bridged without supports." : "Lies flat on its underside." } });
}

const side = (spec: PieceSpec): 1 | -1 => (spec.options["hand"] === "right" ? -1 : 1);

export function straight(b: Builder, spec: PieceSpec): void {
  const list = frames(spec, [{ id: "A", out: -1, x: "0" }, { id: "B", out: 1, x: "length" }]);
  endParams(b, list.map((f) => f.join));
  bar(b, "Track body", { body: TRACK }, section({ grooves: true, under: bothSides(spec) }), "0", "length");
  finish(b, spec, list);
}

export function curved(b: Builder, spec: PieceSpec): void {
  const turn = curveTurn(side(spec), "radius", "angle");
  const list = frames(spec, [{ id: "A", out: -1, x: "0" }, { id: "B", out: 1, x: "0", turn }]);
  endParams(b, list.map((f) => f.join));
  curve(b, "Track body", { body: TRACK }, section({ grooves: true, under: bothSides(spec) }), turn);
  finish(b, spec, list);
}

/** Radius, angle and end of the two arcs that move a track sideways. */
function shift(b: Builder, spec: PieceSpec): { first: Turn; second: Turn; end: string; y: string } {
  const s = side(spec);
  const splitter = spec.archetype === "splitter";
  if (splitter) b.derive("shiftRadius", "(length^2 + spacing^2) / (4 * spacing)", "Radius of the two curves that lead to the second track.");
  const radius = splitter ? "shiftRadius" : "radius";
  b.deriveAngle("shiftAngle", `acos(1 - spacing / (2 * ${radius}))`, "How far each of the two curves turns.");
  if (!splitter) b.derive("length", "2 * radius * sin(shiftAngle)", "Length of the piece without its peg.");
  const y = `${s} * spacing`;
  return {
    first: curveTurn(s, radius, "shiftAngle"),
    // The second curve is made backwards from its end.
    second: { origin: ["length", `${s} * (spacing - ${radius})`, "0"], axis: [0, 0, s], angle: "shiftAngle" },
    end: "length", y,
  };
}

export function sbend(b: Builder, spec: PieceSpec): void {
  const { first, second, end, y } = shift(b, spec);
  const list = frames(spec, [{ id: "A", out: -1, x: "0" }, { id: "B", out: 1, x: end, y }]);
  endParams(b, list.map((f) => f.join));
  const points = section({ grooves: true, under: bothSides(spec) });
  curve(b, "First curve", { body: TRACK }, points, first);
  b.bend("Second curve", { join: TRACK }, { at: end, points: aside(points, y), centre: second.origin, dir: second.axis, angle: second.angle, back: true });
  finish(b, spec, list);
}

/** A junction whose tracks all begin at end A. Bodies first, then every groove through all of them. */
function junction(b: Builder, spec: PieceSpec, o: { straight: boolean; curves: { name: string; turn: Turn }[] }): void {
  const [body, cuts] = [section({ grooves: false, under: false }), grooveCuts(bothSides(spec))];
  let first = true;
  const target = () => (first ? ((first = false), { body: TRACK }) : { join: TRACK });
  if (o.straight) bar(b, "Straight track", target(), body, "0", "length");
  for (const c of o.curves) curve(b, `${c.name} track`, target(), body, c.turn);
  for (const { name, points } of cuts) {
    if (o.straight) bar(b, `Straight track, ${name}`, { cut: TRACK }, points, "0", "length");
    for (const c of o.curves) curve(b, `${c.name} track, ${name}`, { cut: TRACK }, points, c.turn);
  }
}

export function switched(b: Builder, spec: PieceSpec): void {
  const turn = curveTurn(side(spec), "radius", "angle");
  const list = frames(spec, [{ id: "A", out: -1, x: "0" }, { id: "B", out: 1, x: "length" }, { id: "C", out: 1, x: "0", turn }]);
  endParams(b, list.map((f) => f.join));
  junction(b, spec, { straight: true, curves: [{ name: "Branch", turn }] });
  finish(b, spec, list);
}

export function wye(b: Builder, spec: PieceSpec): void {
  const [left, right] = [curveTurn(1, "radius", "angle"), curveTurn(-1, "radius", "angle")];
  const middle = spec.options["middle"] === true;
  const list = frames(spec, [{ id: "A", out: -1, x: "0" }, { id: "B", out: 1, x: "0", turn: left }, { id: "C", out: 1, x: "0", turn: right }, ...(middle ? [{ id: "D" as const, out: 1 as const, x: "length" }] : [])]);
  endParams(b, list.map((f) => f.join));
  junction(b, spec, { straight: middle, curves: [{ name: "Left", turn: left }, { name: "Right", turn: right }] });
  finish(b, spec, list);
}

export function splitter(b: Builder, spec: PieceSpec): void {
  const { first, second, end, y } = shift(b, spec);
  const list = frames(spec, [{ id: "A", out: -1, x: "0" }, { id: "B", out: 1, x: "length" }, { id: "C", out: 1, x: end, y }]);
  endParams(b, list.map((f) => f.join));
  const [body, cuts] = [section({ grooves: false, under: false }), grooveCuts(bothSides(spec))];
  const back = (points: typeof body) => ({ at: end, points: aside(points, y), centre: second.origin, dir: second.axis, angle: second.angle, back: true });
  bar(b, "Straight track", { body: TRACK }, body, "0", "length");
  curve(b, "Leaving curve", { join: TRACK }, body, first);
  b.bend("Joining curve", { join: TRACK }, back(body));
  for (const { name, points } of cuts) {
    bar(b, `Straight track, ${name}`, { cut: TRACK }, points, "0", "length");
    curve(b, `Leaving curve, ${name}`, { cut: TRACK }, points, first);
    b.bend(`Joining curve, ${name}`, { cut: TRACK }, back(points));
  }
  finish(b, spec, list);
}

export function double(b: Builder, spec: PieceSpec): void {
  const list = frames(spec, [{ id: "A", out: -1, x: "0" }, { id: "B", out: 1, x: "length" }, { id: "C", out: -1, x: "0", y: "spacing" }, { id: "D", out: 1, x: "length", y: "spacing" }]);
  endParams(b, list.map((f) => f.join));
  bar(b, "Track body", { body: TRACK }, section({ lanes: ["0", "spacing"], grooves: true, under: bothSides(spec) }), "0", "length");
  finish(b, spec, list);
}

export function crossing(b: Builder, spec: PieceSpec): void {
  const turn: Turn = { origin: ["length/2", "0", "0"], axis: [0, 0, 1], angle: "angle" };
  const [rear, front] = ["length/2 - across/2", "length/2 + across/2"];
  const list = frames(spec, [{ id: "A", out: -1, x: "0" }, { id: "B", out: 1, x: "length" }, { id: "C", out: -1, x: rear, turn }, { id: "D", out: 1, x: front, turn }]);
  endParams(b, list.map((f) => f.join));
  const [body, cuts] = [section({ grooves: false, under: false }), grooveCuts(bothSides(spec))];
  bar(b, "First track", { body: TRACK }, body, "0", "length");
  bar(b, "Second track", { body: "Second track" }, body, rear, front);
  b.turn("Second track into place", ["Second track"], turn.origin, turn.axis, turn.angle);
  b.combine("Both tracks", "join", TRACK, ["Second track"]);
  const tools = cuts.map(({ name, points }) => {
    bar(b, `First track, ${name}`, { cut: TRACK }, points, "0", "length");
    bar(b, `Second track, ${name}`, { body: `Second ${name}` }, points, `${rear} - 1`, `${front} + 1`);
    return `Second ${name}`;
  });
  b.turn("Second grooves into place", tools, turn.origin, turn.axis, turn.angle);
  b.combine("Second grooves", "cut", TRACK, tools);
  finish(b, spec, list);
}
