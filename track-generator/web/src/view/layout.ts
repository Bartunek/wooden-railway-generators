/** Where pieces and scenery go in the picture. Plan in mm: x forward, y left, z up from the table, like the model. Pure. */
import { linesOf, placeLayout, type EndRef } from "../../../shared/layout.ts";
import { compose, pointOn, reverse, routeLength, step, type JoinKind, type Pose, type Route } from "../../../shared/routes.ts";
import type { LayoutSpec, PieceSpec } from "../../../shared/spec.ts";

export type { Pose };
export const ORIGIN: Pose = { x: 0, y: 0, z: 0, angle: 0 };

/** A straight of bought track at an open end, for the picture only. */
export interface Neighbour {
  /** Its end face, heading away from the piece. */
  start: Pose;
  length: number;
  /** What the bought piece has at this end. */
  join: JoinKind;
}
export interface Ring extends EndRef {
  pose: Pose;
  join: JoinKind;
}
export interface Placement {
  /** One for each shown piece. */
  poses: Pose[];
  neighbours: Neighbour[];
  /** Open ends that can be clicked. */
  rings: Ring[];
}

const NEIGHBOUR = 108;
const other = (join: JoinKind): JoinKind => (join === "peg" ? "socket" : join === "socket" ? "peg" : "plain");
const neighbourAt = (pose: Pose, join: JoinKind): Neighbour => ({ start: pose, length: NEIGHBOUR, join: other(join) });

/** One piece where it was drawn. */
export function placeOne(spec: PieceSpec | undefined, neighbours: boolean): Placement {
  if (!spec) return { poses: [], neighbours: [], rings: [] };
  const ends = linesOf(spec).ends.filter((e) => !(spec.archetype === "buffer" && e.id === "B"));
  return { poses: [ORIGIN], neighbours: neighbours ? ends.map((e) => neighbourAt(e.pose, e.join)) : [], rings: [] };
}

/** The whole layout, moved so that its middle is above the origin. */
export function placeAll(layout: LayoutSpec, neighbours: boolean): Placement {
  const placed = placeLayout(layout);
  const points = layout.pieces.flatMap(({ spec }, i) => {
    const { routes } = linesOf(spec);
    return routes.length ? routes.flatMap((r) => [0, 0.5, 1].map((t) => compose(placed.poses[i]!, pointOn(r, t * routeLength(r))))) : [placed.poses[i]!];
  });
  const middle = (pick: (p: Pose) => number) => (Math.min(...points.map(pick)) + Math.max(...points.map(pick))) / 2;
  const [cx, cy] = [middle((p) => p.x), middle((p) => p.y)];
  const shift = (p: Pose): Pose => ({ ...p, x: p.x - cx, y: p.y - cy });
  return {
    poses: placed.poses.map(shift),
    neighbours: neighbours ? placed.open.map((e) => neighbourAt(shift(e.pose), e.join)) : [],
    rings: placed.open.map((e) => ({ piece: e.piece, end: e.end, pose: shift(e.pose), join: e.join })),
  };
}

/** A point of a route that may lie beyond its ends, where the track is taken to go straight on. */
function beyond(route: Route, s: number): Pose {
  const total = routeLength(route);
  if (s < 0) return step(route.start, s);
  return s > total ? step(pointOn(route, total), s - total) : pointOn(route, s);
}

/** Both axles of a vehicle stand on the middle of the track. `pitch` in radians, up at the front. */
export interface Vehicle {
  pose: Pose;
  pitch: number;
  kind: "loco" | "wagon";
}
/** A toy train on the first track of a piece: a locomotive, and a wagon behind it if there is room. */
export function trainOn(spec: PieceSpec, pose: Pose): Vehicle[] {
  const route = linesOf(spec).routes[0];
  if (!route) return [];
  const total = routeLength(route);
  const long = total > 150;
  const front = Math.min(total - 14, total / 2 + (long ? 66 : 22));
  const set = (kind: Vehicle["kind"], axle: number, base: number): Vehicle => {
    const [a, b] = [beyond(route, axle), beyond(route, axle - base)];
    return { kind, pose: compose(pose, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, angle: Math.atan2(a.y - b.y, a.x - b.x) }), pitch: Math.atan2(a.z - b.z, Math.hypot(a.x - b.x, a.y - b.y)) };
  };
  return [set("loco", front, 40), ...(long ? [set("wagon", front - 40 - 50, 34)] : [])];
}
export const facing = reverse;
