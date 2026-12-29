/** Where vehicles and track pieces go. Plan view in mm: x forward, y left, like the model. Pure. */
import { COMPAT, STRAIGHTS } from "../../../shared/compat.ts";
import { couplerRounding } from "../../../shared/catalog.ts";
import { measure } from "../../../shared/hints.ts";
import type { TrainSpec } from "../../../shared/spec.ts";

export type TrackShape = "straight" | "small" | "large";
export interface Pose {
  x: number;
  y: number;
  /** Heading, counter-clockwise from +x, in radians. */
  angle: number;
}

/**
 * The path runs backwards from the leading end: a curve to the left of up to four pieces, then straight track.
 * `at(s)` gives the point s mm behind the front of the curve, and the direction of travel there.
 */
export interface Path {
  radius: number;
  curveLength: number;
  at(s: number): Pose;
}

export function makePath(shape: TrackShape, pieces = 0): Path {
  if (shape === "straight") return { radius: Infinity, curveLength: 0, at: (s) => ({ x: -s, y: 0, angle: 0 }) };
  const R = COMPAT[shape === "small" ? "curveSmallRadius" : "curveLargeRadius"].nominal;
  const turn = (pieces * Math.PI) / 4;
  const curveLength = R * turn;
  return {
    radius: R,
    curveLength,
    // Centre at (0, R); the curve ends (train front) at angle `turn`, and starts at the origin, heading +x.
    at: (s) => {
      if (s > curveLength) return { x: curveLength - s, y: 0, angle: 0 };
      const a = turn - s / R;
      return { x: R * Math.sin(a), y: R * (1 - Math.cos(a)), angle: a };
    },
  };
}

const bisect = (low: number, high: number, tooFar: (v: number) => boolean): number => {
  for (let i = 0; i < 48; i++) {
    const middle = (low + high) / 2;
    if (tooFar(middle)) high = middle;
    else low = middle;
  }
  return (low + high) / 2;
};

/** The pose of a rigid vehicle with both axle middles on the path, front axle at s. */
export function poseOn(path: Path, wheelbase: number, s: number): Pose {
  const front = path.at(s);
  const rear = path.at(bisect(s, s + 2 * wheelbase, (t) => { const p = path.at(t); return Math.hypot(p.x - front.x, p.y - front.y) > wheelbase; }));
  return { x: (front.x + rear.x) / 2, y: (front.y + rear.y) / 2, angle: Math.atan2(front.y - rear.y, front.x - rear.x) };
}

const along = (pose: Pose, distance: number, side = 0) => ({ x: pose.x + Math.cos(pose.angle) * distance - Math.sin(pose.angle) * side, y: pose.y + Math.sin(pose.angle) * distance + Math.cos(pose.angle) * side });

/** Half the width of the flat end of a coupler, or of the body if it has none. */
export const endHalfWidth = (spec: TrainSpec): number => (spec.options.coupler === "none" ? spec.params.bodyWidth / 2 - spec.params.cornerRadius : measure(spec).couplerHousingDiameter / 2);

/** Rounding of that end's rim. */
export const endRounding = (spec: TrainSpec): number => (spec.options.coupler === "none" ? 0 : couplerRounding(spec.params.couplerWall));

export interface Placed {
  pose: Pose;
  /** Sideways distance between this vehicle's front magnet and the one it meets, 0 for the first vehicle. */
  offset: number;
}

/**
 * Couples the vehicles, first one in front. On straight track the magnet faces lie flat on each other. In a curve they
 * are at an angle: they touch at their inner edge, and neither reaches into the other.
 */
export function placeTrain(specs: TrainSpec[], path: Path, lead = 0): Placed[] {
  const placed: Placed[] = [];
  let s = lead;
  for (const [i, spec] of specs.entries()) {
    const half = measure(spec).totalLength / 2;
    const { wheelbase } = spec.params;
    const before = placed[i - 1];
    if (!before) {
      s = lead + half - wheelbase / 2;
      placed.push({ pose: poseOn(path, wheelbase, s), offset: 0 });
      continue;
    }
    const previous = specs[i - 1]!;
    const reach = -measure(previous).totalLength / 2;
    const [r0, r1] = [endRounding(previous), endRounding(spec)];
    const [w0, w1] = [endHalfWidth(previous) - r0, endHalfWidth(spec) - r1];
    /** How far the front end reaches past the rear end in front of it. */
    const overlap = (t: number) => {
      const pose = poseOn(path, wheelbase, t);
      const heading = (pose.angle + before.pose.angle) / 2;
      // Two straight-edged shapes are apart as soon as one direction separates them.
      const past = [before.pose.angle, heading, pose.angle].map((angle) => {
        const on = (p: { x: number; y: number }) => p.x * Math.cos(angle) + p.y * Math.sin(angle);
        return Math.max(on(along(pose, half - r1, w1)), on(along(pose, half - r1, -w1))) + r1 - Math.min(on(along(before.pose, reach + r0, w0)), on(along(before.pose, reach + r0, -w0))) + r0;
      });
      const across = (p: { x: number; y: number }) => p.y * Math.cos(heading) - p.x * Math.sin(heading);
      return { along: Math.min(...past), side: across(along(pose, half)) - across(along(before.pose, reach)) };
    };
    const rearAxle = s + previous.params.wheelbase;
    s = bisect(rearAxle, rearAxle + 3 * half + measure(previous).totalLength, (t) => overlap(t).along < 0);
    placed.push({ pose: poseOn(path, wheelbase, s), offset: Math.abs(overlap(s).side) });
  }
  return placed;
}

export interface TrackPiece {
  kind: "straight" | "curve";
  length: number;
  /** Rear end of the piece and its heading there. */
  start: Pose;
  radius: number;
  angle: number;
}

export interface Layout {
  vehicles: Placed[];
  track: TrackPiece[];
  /** Length of track the train covers, measured along its middle from the first face to the last. */
  length: number;
}

/** Everything on track, moved so that the middle of the train is at the origin. */
export function layOut(specs: TrainSpec[], shape: TrackShape): Layout {
  // While the first models are still being built.
  if (specs.length === 0) return { vehicles: [], track: [], length: 0 };
  const total = specs.reduce((sum, v) => sum + measure(v).totalLength, 0);
  const margin = 24;
  const R = shape === "straight" ? 0 : COMPAT[shape === "small" ? "curveSmallRadius" : "curveLargeRadius"].nominal;
  const pieces = R ? Math.max(1, Math.min(4, Math.ceil((total + 2 * margin) / ((R * Math.PI) / 4)))) : 0;
  const path = makePath(shape, pieces);
  const slack = path.curveLength > total ? (path.curveLength - total) / 2 : margin;
  const track: TrackPiece[] = [];
  for (let i = 0; i < pieces; i++) track.push({ kind: "curve", length: (R * Math.PI) / 4, start: path.at(path.curveLength - (i * R * Math.PI) / 4), radius: R, angle: Math.PI / 4 });

  let lead = slack;
  const straight = Math.max(0, total + slack + margin - path.curveLength);
  if (straight > 0) {
    // The fewest usual straights that hold the train: 216, 144 and 108 long.
    const lengths = fillStraights(straight);
    const sum = lengths.reduce((a, b) => a + b, 0);
    if (!R) lead = (sum - total) / 2;
    let s = path.curveLength;
    for (const length of lengths) {
      s += length;
      track.push({ kind: "straight", length, start: path.at(s), radius: 0, angle: 0 });
    }
  }
  const vehicles = placeTrain(specs, path, lead);
  const length = coveredLength(specs, vehicles, path);
  // Turned so that the train as a whole points forward.
  const turn = -Math.atan2(vehicles[0]!.pose.y - vehicles.at(-1)!.pose.y + Math.sin(vehicles[0]!.pose.angle), vehicles[0]!.pose.x - vehicles.at(-1)!.pose.x + Math.cos(vehicles[0]!.pose.angle));
  const turned = (p: Pose): Pose => ({ x: p.x * Math.cos(turn) - p.y * Math.sin(turn), y: p.x * Math.sin(turn) + p.y * Math.cos(turn), angle: p.angle + turn });
  const poses = vehicles.map((v) => turned(v.pose));
  const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  const [cx, cy] = [middle(poses.map((p) => p.x)), middle(poses.map((p) => p.y))];
  const shift = (p: Pose): Pose => ({ ...p, x: p.x - cx, y: p.y - cy });
  return { vehicles: vehicles.map((v, i) => ({ ...v, pose: shift(poses[i]!) })), track: track.map((t) => ({ ...t, start: shift(turned(t.start)) })), length };
}

/** From the first face to the last, along the middle of the track. */
function coveredLength(specs: TrainSpec[], vehicles: Placed[], path: Path): number {
  const first = along(vehicles[0]!.pose, measure(specs[0]!).totalLength / 2);
  const last = along(vehicles.at(-1)!.pose, -measure(specs.at(-1)!).totalLength / 2);
  /** Distance behind the front end of the path of the point beside p. */
  const beside = (p: { x: number; y: number }) => {
    if (path.curveLength === 0 || p.x < 0 && p.y < path.radius) return path.curveLength - p.x;
    const angle = Math.atan2(p.x, path.radius - p.y);
    return path.curveLength - path.radius * (angle < -1e-9 ? angle + 2 * Math.PI : angle);
  };
  return beside(last) - beside(first);
}

export function fillStraights(needed: number): number[] {
  const sizes = STRAIGHTS.common.filter((l) => l >= 108).sort((a, b) => a - b);
  const longest = sizes.at(-1)!;
  const out: number[] = [];
  let left = needed;
  while (left > longest) {
    out.push(longest);
    left -= longest;
  }
  out.push(sizes.find((l) => l >= left) ?? longest);
  return out;
}
