/** Pure track and running-gear maths. Formulas: docs/research/brio-dimensions.md, sections 8 and 9. */
import { COMPAT, FACTS } from "./compat.ts";

export interface CurveFit {
  /** Curve centreline radius. */
  radius: number;
  grooveSpacing: number;
  grooveWidth: number;
  grooveDepth: number;
  treadWidth: number;
  wheelDiameter: number;
  /** Rounding of the tread edges. */
  edgeRadius: number;
  /** Distance between the middles of the two treads. */
  gauge: number;
  /** Angle in radians by which an axle can turn in its bore: play divided by the length of the bore. */
  slop: number;
}

/** Outline of one wheel at the height of the track top, where it is longest: points as [along the track, across]. */
function wheelOutline(f: CurveFit): [number, number][] {
  const r = f.wheelDiameter / 2;
  const e = Math.min(f.edgeRadius, f.treadWidth / 2);
  const above = Math.max(0, r - f.grooveDepth);
  const points: [number, number][] = [[0, f.treadWidth / 2]];
  const steps = e > 0 ? 8 : 0;
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : ((i / steps) * Math.PI) / 2;
    const rho = r - e + e * Math.sin(t);
    // Without rounding the corner itself is the only point.
    const radius = steps === 0 ? r : rho;
    if (radius > above) points.push([Math.sqrt(radius ** 2 - above ** 2), f.treadWidth / 2 - e + e * Math.cos(t)]);
  }
  return points.flatMap(([x, y]): [number, number][] => [[x, y], [-x, y], [x, -y], [-x, -y]]);
}

/**
 * Room between the wheels of a two-axle vehicle and the groove walls in a curve; negative means that they do not fit.
 * Both wheels are fixed on their straight axle, so they share one place across the track. The axle may turn a little in
 * its bore, and the vehicle may move sideways to where it has most room.
 */
export function curveClearance(f: CurveFit, wheelbase: number): number {
  const outline = wheelOutline(f);
  const y = Math.sqrt(Math.max(0, f.radius ** 2 - (wheelbase / 2) ** 2));
  let best = -Infinity;
  for (const yaw of f.slop > 0 ? [f.slop, -f.slop] : [0]) {
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    let shift = 0;
    let room = 0;
    // Sideways movement changes the two sides against each other, so the best place is in the middle.
    for (let round = 0; round < 3; round++) {
      let [inside, outside] = [Infinity, Infinity];
      for (const side of [1, -1]) {
        const middle = f.radius - (side * f.grooveSpacing) / 2;
        for (const [px, py] of outline) {
          const across = py + (side * f.gauge) / 2;
          const reach = Math.hypot(wheelbase / 2 + cos * px - sin * across, y + shift - (sin * px + cos * across));
          inside = Math.min(inside, reach - (middle - f.grooveWidth / 2));
          outside = Math.min(outside, middle + f.grooveWidth / 2 - reach);
        }
      }
      room = (inside + outside) / 2;
      shift += (outside - inside) / 2;
    }
    best = Math.max(best, room);
  }
  return best;
}

const LONGEST = 400;
/** Longest rigid two-axle wheelbase with fixed wheels that fits a curve. Infinity if nothing limits it. */
export function maxWheelbase(f: CurveFit): number {
  let [low, high] = [1, LONGEST];
  if (curveClearance(f, low) < 0) return 0;
  if (curveClearance(f, Math.min(high, 1.9 * f.radius)) >= 0) return Infinity;
  high = Math.min(high, 1.9 * f.radius);
  for (let i = 0; i < 30; i++) {
    const middle = (low + high) / 2;
    if (curveClearance(f, middle) >= 0) low = middle;
    else high = middle;
  }
  return low;
}

/** Distance from the curve centre to the vehicle's centreline at mid length. */
const chordDistance = (radius: number, wheelbase: number): number => Math.sqrt(Math.max(0, radius ** 2 - (wheelbase / 2) ** 2));

export interface Sweep {
  /** How far the body side reaches inwards from the track centreline. */
  inner: number;
  /** How far a body corner reaches outwards from the track centreline. */
  outer: number;
  /** How far the coupler face sits outside the track centreline. */
  couplerShift: number;
}

export function curveSweep(v: { radius: number; wheelbase: number; bodyLength: number; totalLength: number; width: number }): Sweep {
  const y = chordDistance(v.radius, v.wheelbase);
  return {
    inner: v.radius - (y - v.width / 2),
    outer: Math.hypot(y + v.width / 2, v.bodyLength / 2) - v.radius,
    couplerShift: Math.hypot(y, v.totalLength / 2) - v.radius,
  };
}

/** A round corner seen from above: the middle of its circle, along and beside the middle of the vehicle, and the radius. */
export interface Corner {
  x: number;
  y: number;
  r: number;
}
export interface JointInput {
  radius: number;
  wheelbase: number;
  bodyLength: number;
  protrusion: number;
  /** Round corners of everything but the couplers. */
  corners: Corner[];
  /** Half the width of the flat coupler end, and the rounding of its rim. */
  endHalfWidth: number;
  endRounding: number;
  /** How far the magnet lies behind the end face. */
  magnetDepth: number;
}
export interface HalfJoint {
  /** Angle between the vehicle and the line where the two couplers meet, in radians. */
  angle: number;
  /** From the body's inner corner to that line. The gap between two bodies is the sum of both; negative means they collide. */
  bodyGap: number;
  /** From the middle of the magnet's face to that line. The magnets are the sum of both apart. */
  magnetGap: number;
}

/**
 * One side of a coupling in a curve. The flat coupler ends meet at an angle there, so they touch at their inner edge, on a
 * line through the middle of the curve.
 */
export function halfJoint(v: JointInput): HalfJoint {
  const y = chordDistance(v.radius, v.wheelbase);
  const half = v.bodyLength / 2 + v.protrusion;
  // Seen from the middle of the curve: x along the vehicle, y across it. The rounded rim touches the line.
  const [x, across] = [half - v.endRounding, y - (v.endHalfWidth - v.endRounding)];
  const angle = Math.atan2(x, across) + Math.asin(v.endRounding / Math.hypot(x, across));
  const behind = (px: number, py: number): number => py * Math.sin(angle) - px * Math.cos(angle);
  return { angle, bodyGap: Math.min(...v.corners.map((c) => behind(c.x, y - c.y) - c.r)), magnetGap: behind(half - v.magnetDepth, y) };
}

export interface SlopeRoom {
  /** Least height over the track top on the crest of a ramp, and in the dip at its foot. Negative: it touches. */
  crest: number;
  dip: number;
}

/**
 * Room under points of a vehicle, given as [along from the middle, above the groove floor], where a ramp begins and ends.
 * Both are arcs of the same radius, measured at the track top. The wheels stand on the groove floor.
 */
export function slopeRoom(points: [number, number][], v: { wheelbase: number; wheelDiameter: number }): SlopeRoom {
  const R = COMPAT.rampCrestRadius.nominal;
  const depth = COMPAT.grooveDepth.nominal;
  const r = v.wheelDiameter / 2;
  const below = r - Math.sqrt((R - depth + r) ** 2 - (v.wheelbase / 2) ** 2);
  const over = r + Math.sqrt((R + depth - r) ** 2 - (v.wheelbase / 2) ** 2);
  return {
    crest: Math.min(...points.map(([x, z]) => Math.hypot(x, z - below) - R)),
    dip: Math.min(...points.map(([x, z]) => R - Math.hypot(x, z - over))),
  };
}

/** Side clearance of a wheel in its groove on straight track; negative means it does not fit. */
export const grooveClearance = (f: { gauge: number; treadWidth: number; grooveWidth: number; grooveSpacing: number }): number =>
  (f.grooveWidth - f.treadWidth) / 2 - Math.abs(f.gauge - f.grooveSpacing) / 2;

/** Estimated flux index of an N35 disc magnet in kG^2 mm^2. On-axis field only, so a test result would be higher. */
export function fluxIndex(diameter: number, thickness: number): number {
  const r = diameter / 2;
  const field = ((FACTS.n35ResidualKG / 2) * thickness) / Math.hypot(thickness, r);
  return field ** 2 * Math.PI * r * r;
}
