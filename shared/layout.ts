/** Where the pieces of a layout go, which ends stay open, which loops close, and what lies over what. Pure. */
import { COMPAT } from "./compat.ts";
import { jointFit, type JointFit, type Peg, type Socket } from "./joint.ts";
import { carry, compose, pointOn, reverse, routeLength, routesOf, type End, type EndId, type Lines, type Pose } from "./routes.ts";
import { endIds, type LayoutItem, type LayoutSpec, type PieceSpec } from "./spec.ts";

export interface EndRef {
  piece: number;
  end: EndId;
}
export interface PlacedEnd extends EndRef {
  /** On the table; the heading points out of the piece. */
  pose: Pose;
  join: End["join"];
}
/** Two ends that meet. */
export interface Meeting {
  a: PlacedEnd;
  b: PlacedEnd;
  /** The peg in the socket. Null when two pegs or two sockets meet, or an end is plain. */
  fit: JointFit | null;
}
export interface Loop extends Meeting {
  /** How many joints the loop has, this one included. */
  joints: number;
  /** How far the two ends miss each other, in mm, and by which angle in degrees. */
  miss: number;
  bend: number;
  /** What the weakest joint of the loop can give. */
  play: number;
  give: number;
}
export interface Placed {
  /** Where the origin of each piece goes. */
  poses: Pose[];
  joints: Meeting[];
  loops: Loop[];
  /** Ends without a neighbour. */
  open: PlacedEnd[];
}

const lines = new WeakMap<PieceSpec, Lines>();
/** Remembered, because a layout asks for it again and again. */
export function linesOf(spec: PieceSpec): Lines {
  let found = lines.get(spec);
  if (!found) lines.set(spec, (found = routesOf(spec)));
  return found;
}

export const pegOf = ({ params: p }: PieceSpec): Peg => ({ diameter: p["pegDiameter"]!, neck: p["pegNeck"]!, reach: p["pegReach"]! });
export const socketOf = ({ params: p }: PieceSpec): Socket => ({ diameter: p["socketDiameter"]!, slot: p["slotWidth"]!, reach: p["socketReach"]! });

/** Degrees between two directions, 0 to 180. */
const between = (a: number, b: number): number => {
  const d = Math.abs((((a - b) * 180) / Math.PI) % 360);
  return d > 180 ? 360 - d : d;
};

function meet(layout: LayoutSpec, a: PlacedEnd, b: PlacedEnd): Meeting {
  const [peg, socket] = a.join === "peg" ? [a, b] : [b, a];
  const spec = (e: PlacedEnd) => layout.pieces[e.piece]!.spec;
  const fit = peg.join === "peg" && socket.join === "socket" ? jointFit(pegOf(spec(peg)), socketOf(spec(socket)), Math.min(spec(peg).params["trackWidth"]!, spec(socket).params["trackWidth"]!)) : null;
  return { a, b, fit };
}

/** Largest gap and angle at which two open ends are taken for a loop that is meant to close. */
const NEAR = { distance: 30, angle: 20, height: 15 };

export const isUnder = (at: LayoutItem["at"]): at is { under: EndRef } => at !== null && "under" in at;

/** Outer limits seen from above. */
export function footprint(poses: Pose[], pieces: LayoutItem[]): { min: [number, number]; max: [number, number] } {
  const [min, max]: [[number, number], [number, number]] = [[Infinity, Infinity], [-Infinity, -Infinity]];
  for (const [i, { spec }] of pieces.entries()) {
    const half = (spec.params["trackWidth"] ?? 40) / 2;
    for (const q of middleLine(spec, poses[i]!)) {
      min[0] = Math.min(min[0], q.x - half); max[0] = Math.max(max[0], q.x + half);
      min[1] = Math.min(min[1], q.y - half); max[1] = Math.max(max[1], q.y + half);
    }
  }
  return { min, max };
}

/** Points on the centre lines of a piece, on the table. A piece without track has one, its middle. */
export function middleLine(spec: PieceSpec, pose: Pose, spacing = 6): Pose[] {
  const { routes } = linesOf(spec);
  if (routes.length === 0) return [pose];
  return routes.flatMap((r) => {
    const count = Math.max(1, Math.ceil(routeLength(r) / spacing));
    return Array.from({ length: count + 1 }, (_, i) => compose(pose, pointOn(r, (i * routeLength(r)) / count)));
  });
}

/** Room between groups of pieces that are not joined. */
const APART = 30;

export function placeLayout(layout: LayoutSpec): Placed {
  const { pieces } = layout;
  const poses: Pose[] = [];
  const root: number[] = [];
  const endAt = (piece: number, end: EndId): PlacedEnd => {
    const found = linesOf(pieces[piece]!.spec).ends.find((e) => e.id === end)!;
    return { piece, end, join: found.join, pose: compose(poses[piece]!, found.pose) };
  };
  pieces.forEach(({ spec, at }, i) => {
    if (at === null) {
      poses.push({ x: 0, y: 0, z: 0, angle: 0 });
      root.push(i);
    } else if (isUnder(at)) {
      poses.push({ ...endAt(at.under.piece, at.under.end).pose });
      root.push(root[at.under.piece]!);
    } else {
      const own = linesOf(spec).ends.find((e) => e.id === at.own)!;
      poses.push(carry(own.pose, reverse(endAt(at.piece, at.end).pose)));
      root.push(root[at.piece]!);
    }
  });
  // Every group stands on the table with its lowest track, and beside the groups before it.
  let edge: number | null = null;
  for (const r of new Set(root)) {
    const members = pieces.flatMap((_, i) => (root[i] === r ? [i] : []));
    const track = members.filter((i) => !isUnder(pieces[i]!.at));
    const lowest = Math.min(...track.flatMap((i) => (linesOf(pieces[i]!.spec).ends.length ? linesOf(pieces[i]!.spec).ends.map((e) => poses[i]!.z + e.pose.z) : [poses[i]!.z])));
    const box = footprint(members.map((i) => poses[i]!), members.map((i) => pieces[i]!));
    const down: number = edge === null ? 0 : edge - APART - box.max[1];
    for (const i of members) poses[i] = { ...poses[i]!, y: poses[i]!.y + down, z: isUnder(pieces[i]!.at) ? 0 : poses[i]!.z - lowest };
    edge = box.min[1] + down;
  }

  const joints: Meeting[] = [];
  const taken = new Set<string>();
  const parent = pieces.map(({ at }) => (at && !isUnder(at) ? at.piece : null));
  pieces.forEach(({ at }, i) => {
    if (!at || isUnder(at)) return;
    joints.push(meet(layout, endAt(at.piece, at.end), endAt(i, at.own)));
    taken.add(`${at.piece}${at.end}`).add(`${i}${at.own}`);
  });
  let open = pieces.flatMap(({ spec }, i) => endIds(spec).filter((id) => !taken.has(`${i}${id}`)).map((id) => endAt(i, id)));

  // The best matches first: each end can close one loop only.
  const pairs = open.flatMap((a, i) => open.slice(i + 1).flatMap((b) => {
    const miss = Math.hypot(a.pose.x - b.pose.x, a.pose.y - b.pose.y, a.pose.z - b.pose.z);
    const bend = between(a.pose.angle, b.pose.angle + Math.PI);
    return a.piece !== b.piece && miss < NEAR.distance && bend < NEAR.angle && Math.abs(a.pose.z - b.pose.z) < NEAR.height ? [{ a, b, miss, bend }] : [];
  })).sort((x, y) => x.miss + x.bend - y.miss - y.bend);
  const loops: Loop[] = [];
  for (const { a, b, miss, bend } of pairs) {
    if (!open.includes(a) || !open.includes(b)) continue;
    open = open.filter((e) => e !== a && e !== b);
    const meeting = meet(layout, a, b);
    const way = pathBetween(parent, a.piece, b.piece);
    const fits = [meeting.fit, ...way.map((i) => joints.find((j) => j.b.piece === i)!.fit)].filter((f) => f !== null);
    loops.push({ ...meeting, miss, bend, joints: way.length + 1, play: fits.length ? Math.min(...fits.map((f) => Math.max(0, f.play))) : 0, give: fits.length ? Math.min(...fits.map((f) => f.bend)) : 0 });
  }
  return { poses, joints, loops, open };
}

/** The pieces whose joint to their parent lies on the way between two pieces of one group. */
function pathBetween(parent: (number | null)[], a: number, b: number): number[] {
  const up = (i: number): number[] => {
    const list = [i];
    for (let at = parent[i]!; at !== null; at = parent[at]!) list.push(at);
    return list;
  };
  const [x, y] = [up(a), up(b)];
  const shared = new Set(x.filter((i) => y.includes(i)));
  return [...x, ...y].filter((i) => !shared.has(i));
}

export interface Over {
  upper: number;
  lower: number;
  /** From the top of the lower track to the underside of the upper piece. Negative: they are in each other. */
  room: number;
  at: Pose;
}

/** Pieces that lie on, in or over each other without being joined. */
export function overlaps(layout: LayoutSpec, placed: Placed): Over[] {
  const { pieces } = layout;
  const met = new Set([...placed.joints, ...placed.loops].map(({ a, b }) => `${Math.min(a.piece, b.piece)},${Math.max(a.piece, b.piece)}`));
  const tracks = pieces.flatMap(({ spec }, i) => (linesOf(spec).routes.length ? [{ i, spec, points: middleLine(spec, placed.poses[i]!) }] : []));
  const out: Over[] = [];
  for (const [k, one] of tracks.entries())
    for (const two of tracks.slice(k + 1)) {
      if (met.has(`${one.i},${two.i}`)) continue;
      // A little less than the width: two lanes of a double track stand 6 mm apart.
      const reach = (one.spec.params["trackWidth"]! + two.spec.params["trackWidth"]!) / 2 - 2;
      let worst: Over | null = null;
      for (const a of one.points)
        for (const b of two.points) {
          if (Math.abs(a.x - b.x) > reach || Math.abs(a.y - b.y) > reach || Math.hypot(a.x - b.x, a.y - b.y) > reach) continue;
          const [upper, lower] = a.z >= b.z ? [{ ...one, at: a }, { ...two, at: b }] : [{ ...two, at: b }, { ...one, at: a }];
          // A solid ramp reaches down to the table.
          const under = upper.spec.archetype === "ramp" && upper.spec.options["base"] === "solid" ? 0 : upper.at.z;
          const room = under - lower.at.z - lower.spec.params["trackHeight"]!;
          if (!worst || room < worst.room) worst = { upper: upper.i, lower: lower.i, room, at: lower.at };
        }
      if (worst) out.push(worst);
    }
  return out;
}

/** A joint counts as raised from here on, in mm. */
const RAISED = 5;
export interface Raised {
  a: EndRef;
  b: EndRef | null;
  height: number;
  /** Index of the support that stands there. */
  support: number | null;
  /** A solid ramp whose socket holds the peg of its neighbour carries the joint itself. */
  carried: boolean;
}
/** Every joint and open end that is not on the table. */
export function raisedJoints(layout: LayoutSpec, placed: Placed): Raised[] {
  const { pieces } = layout;
  const standing = (refs: EndRef[]) => {
    const i = pieces.findIndex(({ at }) => isUnder(at) && refs.some((r) => r.piece === at.under.piece && r.end === at.under.end));
    return i < 0 ? null : i;
  };
  const solid = (e: PlacedEnd) => pieces[e.piece]!.spec.archetype === "ramp" && pieces[e.piece]!.spec.options["base"] === "solid" && e.join === "socket";
  return [
    ...[...placed.joints, ...placed.loops].map(({ a, b }) => ({ a, b, height: a.pose.z, support: standing([a, b]), carried: solid(a) || solid(b) })),
    ...placed.open.map((a) => ({ a, b: null, height: a.pose.z, support: standing([a]), carried: pieces[a.piece]!.spec.archetype === "ramp" && pieces[a.piece]!.spec.options["base"] === "solid" })),
  ].filter((r) => r.height > RAISED);
}

/** The end of a new piece that suits an open one: a peg for a socket, and the other way round. */
export function suitableEnd(spec: PieceSpec, to: End["join"]): EndId | null {
  const ids = endIds(spec);
  const { ends } = linesOf(spec);
  const wanted = to === "peg" ? "socket" : "peg";
  return ids.find((id) => ends.find((e) => e.id === id)!.join === wanted) ?? ids[0] ?? null;
}

/** Trains need this much between the top of a track and what is above it. */
export const TRAIN_ROOM = COMPAT.topAboveGrooveFloor.nominal - COMPAT.grooveDepth.nominal;
