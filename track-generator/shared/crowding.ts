/** Whether the pieces joined to a junction would lie on it or on each other. Pure. */
import { pointOn, routeLength, routesOf, step, type End, type EndId, type Pose, type Shape } from "./routes.ts";

/** The corner of a neighbouring track may reach this far into a piece. That much is cut away for it. */
export const MOST_RELIEF = 2.6;
/** Room left around such a corner. */
export const RELIEF_ROOM = 0.5;
/** Length of the neighbours that is looked at. */
const REACH = 60;
const STEP = 1.5;

export interface Crowding {
  /** Deepest place where a neighbour's corner would lie in the piece, in mm, and at which end. */
  relief: number;
  end: EndId | null;
  /** Ends where something must be cut away. */
  relieved: EndId[];
  /** The space for a neighbour would reach a groove. */
  onGroove: boolean;
  /** How deep two neighbours would lie in each other. */
  neighbours: number;
  between: [EndId, EndId] | null;
  /** An end whose socket would cut into the grooves of another route. */
  socket: EndId | null;
}

/** [ahead of the end, sideways from its middle], in the frame of an end. */
function seenFrom(end: Pose, p: { x: number; y: number }): [number, number] {
  const [dx, dy] = [p.x - end.x, p.y - end.y];
  return [dx * Math.cos(end.angle) + dy * Math.sin(end.angle), dy * Math.cos(end.angle) - dx * Math.sin(end.angle)];
}
/** How deep a point lies in the neighbour that would be joined here. 0 or less: outside. */
const depth = (end: End, p: { x: number; y: number }, half: number): number => {
  const [ahead, side] = seenFrom(end.pose, p);
  return ahead > REACH ? 0 : Math.min(ahead, half - Math.abs(side));
};

const known = new Map<string, Crowding>();
/** Remembered, because the checks, the model and the hints all ask for the same piece. */
export function crowding(spec: Shape): Crowding {
  const key = JSON.stringify([spec.archetype, spec.options, spec.params]);
  let found = known.get(key);
  if (!found) {
    if (known.size > 300) known.clear();
    known.set(key, (found = look(spec)));
  }
  return found;
}

function look(spec: Shape): Crowding {
  const { params: p } = spec;
  const { routes, ends } = routesOf(spec);
  const out: Crowding = { relief: 0, end: null, relieved: [], onGroove: false, neighbours: 0, between: null, socket: null };
  if (ends.length < 3) return out;
  const half = p["trackWidth"]! / 2;
  const groove = (p["grooveSpacing"]! + p["grooveWidth"]!) / 2 + p["grooveBevel"]!;
  const inner = (p["grooveSpacing"]! - p["grooveWidth"]!) / 2 - p["grooveBevel"]!;
  const lines = routes.map((route) => {
    const count = Math.ceil(routeLength(route) / STEP);
    return { route, points: Array.from({ length: count + 1 }, (_, i) => pointOn(route, (i * routeLength(route)) / count)) };
  });
  const sides = Array.from({ length: 11 }, (_, i) => half * (i / 5 - 1));

  for (const end of ends) {
    let deepest = 0;
    for (const { route, points } of lines) {
      if (route.from === end.id || route.to === end.id) continue;
      for (const at of points) {
        for (const side of sides) deepest = Math.max(deepest, depth(end, step(at, 0, side), half));
        // The cut around the neighbour is a little larger than the neighbour.
        for (const side of [groove, -groove]) if (depth(end, step(at, 0, side), half + RELIEF_ROOM) > 0.05) out.onGroove = true;
        if (end.join === "socket") {
          const hole = step(end.pose, -p["socketReach"]!);
          const [, off] = seenFrom(at, hole);
          const [ahead] = seenFrom(at, hole);
          const r = p["socketDiameter"]! / 2 + 0.6;
          if (Math.abs(ahead) <= STEP && Math.abs(off) + r > inner && Math.abs(off) - r < groove) out.socket = end.id;
        }
      }
    }
    // Other routes that begin at the same end share its face, so they only matter where they have left it.
    for (const { route, points } of lines) {
      if (route.from !== end.id && route.to !== end.id) continue;
      for (const other of ends) {
        if (other.id === end.id || other.id === route.from || other.id === route.to) continue;
        for (const at of points) for (const side of [groove, -groove]) if (depth(other, step(at, 0, side), half + RELIEF_ROOM) > 0.05) out.onGroove = true;
      }
    }
    if (deepest > 0.05) {
      out.relieved.push(end.id);
      if (deepest > out.relief) [out.relief, out.end] = [deepest, end.id];
    }
  }
  for (const [i, a] of ends.entries())
    for (const b of ends.slice(i + 1))
      for (let ahead = 0; ahead <= REACH; ahead += 2)
        for (const side of sides) {
          const d = Math.max(depth(b, step(a.pose, ahead, side), half), depth(a, step(b.pose, ahead, side), half));
          if (d > out.neighbours) [out.neighbours, out.between] = [d, [a.id, b.id]];
        }
  return out;
}
