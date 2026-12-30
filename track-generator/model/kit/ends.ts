/** Pegs, sockets, wider grooves at the ends, and the room for the corners of neighbours. */
import { MOUTH } from "../../shared/catalog.ts";
import { RELIEF_ROOM } from "../../shared/crowding.ts";
import type { EndId, JoinKind } from "../../shared/routes.ts";
import type { Arc, Builder, Expr, Span, Target } from "../builder.ts";
import type { Points, Turn } from "./track.ts";

/** Where an end is. The end face stands across the X axis there, before `turn` brings it into its real place. */
export interface Frame {
  id: EndId;
  join: JoinKind;
  /** Which way is out, along X. */
  out: 1 | -1;
  x: Expr;
  y?: Expr;
  /** Height of the underside. */
  z?: Expr;
  turn?: Turn;
  /** The corner of a neighbour needs room here. */
  relieved?: boolean;
  /** What a socket is cut through. Default: all of the track. */
  through?: Span;
}

export function endParams(b: Builder, joins: JoinKind[]): void {
  if (joins.includes("peg")) b.derive("pegShoulder", "sqrt(pegDiameter^2 - pegNeck^2) / 2", "From the middle of the peg's head to where its neck begins.");
  if (joins.includes("socket")) b.derive("socketShoulder", "sqrt(socketDiameter^2 - slotWidth^2) / 2", "From the middle of the socket's hole to where its slot begins.");
}

/** The outline of a peg or socket, out along X. */
const outline = (at: (out: string) => string, y: Expr, points: [string, string][], through: [string, string]): { points: Points; arcs: Arc[] } => ({
  points: points.map(([u, v]) => [at(u), `${y} + ${v}`]),
  arcs: [{ from: points.length / 2 - 1, through: [at(through[0]), `${y} + ${through[1]}`] }],
});

/** Bevel on the rims of the pegs. */
const PEG_BEVEL = 0.5;

function peg(b: Builder, body: string, f: Frame): void {
  const { id, x, y = "0", z = "0" } = f;
  const at = (u: string) => (f.out === 1 ? `${x} + (${u})` : `${x} - (${u})`);
  // Half a millimetre of the neck lies in the track, so that they become one body.
  const o = outline(at, y, [["-0.5", "-pegNeck/2"], ["pegReach - pegShoulder", "-pegNeck/2"], ["pegReach - pegShoulder", "pegNeck/2"], ["-0.5", "pegNeck/2"]], ["pegReach + pegDiameter/2", "0"]);
  const name = `Peg ${id}`;
  b.prism(name, { body: name }, { plane: "XY", span: [z, `${z} + trackHeight`], ...o });
  const rim = (height: string): [Expr, Expr, Expr][] => [
    [at("pegReach + pegDiameter/2"), y, height], [at("(pegReach - pegShoulder)/2"), `${y} + pegNeck/2`, height], [at("(pegReach - pegShoulder)/2"), `${y} - pegNeck/2`, height],
  ];
  b.chamfer(`${name} rims`, name, PEG_BEVEL, [...rim(String(z)), ...rim(`${z} + trackHeight`)]);
  if (f.turn) b.turn(`${name} into place`, [name], f.turn.origin, f.turn.axis, f.turn.angle);
  b.combine(`${name} joined`, "join", body, [name]);
}

/** Everything that is cut at the ends, then the pegs. */
export function makeEnds(b: Builder, body: string, frames: Frame[], o: { under: boolean }): void {
  for (const f of frames) {
    const { id, x, y = "0", z = "0" } = f;
    const at = (u: string) => (f.out === 1 ? `${x} + (${u})` : `${x} - (${u})`);
    const tools: string[] = [];
    /** Cuts at once, or makes a tool that is turned into place first. */
    const target = (name: string): Target => {
      if (!f.turn) return { cut: body };
      tools.push(name);
      return { body: name };
    };
    if (f.relieved) {
      const name = `Room for a neighbour at ${id}`;
      const half = `(trackWidth/2 + ${RELIEF_ROOM})`;
      b.box(name, target(name), f.out === 1 ? [x, at("60")] : [at("60"), x], [`${y} - ${half}`, `${y} + ${half}`], [`${z} - 1`, `${z} + trackHeight + 1`]);
    }
    if (f.join === "socket") {
      const name = `Socket ${id}`;
      const [mouth, slot] = [`slotWidth/2 + ${MOUTH}`, "slotWidth/2"];
      const deep = "-(socketReach - socketShoulder)";
      b.prism(name, target(name), {
        plane: "XY", span: f.through ?? [`${z} - 1`, `${z} + trackHeight + 1`],
        ...outline(at, y, [["0.5", `-(${mouth})`], ["0", `-(${mouth})`], [`-${MOUTH}`, `-${slot}`], [deep, `-${slot}`], [deep, slot], [`-${MOUTH}`, slot], ["0", mouth], ["0.5", mouth]], ["-(socketReach + socketDiameter/2)", "0"]),
      });
      b.zone(body, "socket", [at("-socketReach"), y, `${z} + trackHeight/2`], "Z", "socketDiameter", "trackHeight", f.turn);
    }
    const flare = (side: "-" | "+", span: Span, name: string) => {
      const middle = `${y} ${side} grooveSpacing/2`;
      const [wide, narrow] = ["(grooveWidth/2 + grooveFlare)", "grooveWidth/2"];
      b.prism(name, target(name), { plane: "XY", span, points: [[at("0.5"), `${middle} - ${wide}`], [at("0"), `${middle} - ${wide}`], [at("-4"), `${middle} - ${narrow}`], [at("-4"), `${middle} + ${narrow}`], [at("0"), `${middle} + ${wide}`], [at("0.5"), `${middle} + ${wide}`]] });
    };
    for (const side of ["-", "+"] as const) {
      const where = side === "-" ? "right" : "left";
      flare(side, [`${z} + trackHeight - grooveDepth`, `${z} + trackHeight + 1`], `Wider ${where} groove ${id}`);
      if (o.under) flare(side, ["-1", "grooveDepth"], `Wider ${where} groove below ${id}`);
    }
    if (f.turn && tools.length > 0) {
      b.turn(`Cuts ${id} into place`, tools, f.turn.origin, f.turn.axis, f.turn.angle);
      b.combine(`Cuts ${id}`, "cut", body, tools);
    }
  }
  for (const f of frames.filter((x) => x.join === "peg")) {
    peg(b, body, f);
    const { x, y = "0", z = "0" } = f;
    b.zone(body, "peg", [f.out === 1 ? `${x} + pegReach` : `${x} - pegReach`, y, `${z} + trackHeight/2`], "Z", "pegDiameter", "trackHeight", f.turn);
  }
}
