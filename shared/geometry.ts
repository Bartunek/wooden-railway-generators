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
}

/**
 * Longest rigid two-axle wheelbase whose wheels still fit the tighter (inner) groove of a curve.
 * Solves w cos(t) + 2c sin(t) = G, with t the yaw of an axle and c the half chord of the wheel at track-top level.
 * This is the optimistic end of the strict model: each wheel may find its own place across the groove.
 */
export function maxWheelbase(f: CurveFit): number {
  if (f.treadWidth >= f.grooveWidth) return 0;
  const r = f.wheelDiameter / 2;
  const chord = 2 * Math.sqrt(Math.max(0, r * r - Math.max(0, r - f.grooveDepth) ** 2));
  const reach = Math.hypot(f.treadWidth, chord);
  if (reach <= f.grooveWidth) return Infinity;
  const yaw = Math.asin(f.grooveWidth / reach) - Math.atan2(f.treadWidth, chord);
  return 2 * (f.radius - f.grooveSpacing / 2) * Math.sin(yaw);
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

/**
 * Distance from a body's inner corner to the radial line through its coupler face, on a curve. The gap between two
 * coupled bodies is the sum of their half gaps; negative means the bodies collide.
 */
export function coupledHalfGap(v: { radius: number; wheelbase: number; bodyLength: number; protrusion: number; width: number; cornerRadius: number }): number {
  const alpha = Math.atan2(v.bodyLength / 2 + v.protrusion, chordDistance(v.radius, v.wheelbase));
  const c = v.cornerRadius;
  return (v.protrusion + c) * Math.cos(alpha) - (v.width / 2 - c) * Math.sin(alpha) - c;
}

/** Underbody clearance above the track top that a wheelbase needs on the crest of a ramp. */
export const rampClearance = (wheelbase: number): number => {
  const R = COMPAT.rampCrestRadius.nominal;
  return R - Math.sqrt(Math.max(0, R ** 2 - (wheelbase / 2) ** 2));
};

/** Side clearance of a wheel in its groove on straight track; negative means it does not fit. */
export const grooveClearance = (f: { gauge: number; treadWidth: number; grooveWidth: number; grooveSpacing: number }): number =>
  (f.grooveWidth - f.treadWidth) / 2 - Math.abs(f.gauge - f.grooveSpacing) / 2;

/** Estimated flux index of an N35 disc magnet in kG^2 mm^2. On-axis field only, so a test result would be higher. */
export function fluxIndex(diameter: number, thickness: number): number {
  const r = diameter / 2;
  const field = ((FACTS.n35ResidualKG / 2) * thickness) / Math.hypot(thickness, r);
  return field ** 2 * Math.PI * r * r;
}
