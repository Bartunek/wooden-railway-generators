import { describe, expect, it } from "vitest";
import { curveClearance, curveSweep, fluxIndex, grooveClearance, halfJoint, maxWheelbase, slopeRoom } from "../../shared/geometry.ts";

/** The default wheel: rounded edges, a 3 mm pin in a 3.4 mm bore that is 20 mm long. */
const wheel = { radius: 110, grooveDepth: 3, treadWidth: 3.5, wheelDiameter: 20.4, edgeRadius: 0.8, gauge: 25.5, slop: 0.4 / 20 };
const on = (grooveWidth: number, grooveSpacing: number, more: object = {}) => ({ ...wheel, grooveWidth, grooveSpacing, ...more });

describe("wheelbase on a curve, with wheels fixed on their axle", () => {
  it.each([[6, 25.5, 41.5], [6, 26, 34.8], [5.5, 24.5, 24.7], [5.23, 25.53, 30.5]])("agrees with the independent audit: groove %d, spacing %d: %d mm", (width, spacing, expected) => {
    expect(Math.abs(maxWheelbase(on(width, spacing)) - expected)).toBeLessThan(0.5);
  });
  // The "rigid" ends of the table in section 8 of the research: sharp wheels, no play in the bore.
  it.each([[6, 26, 3, 33, 62], [6, 26, 3.5, 27, 50], [6, 26, 4, 20, 39], [5.23, 25.53, 3, 29, 55], [5.23, 25.53, 3.5, 23, 43], [5.5, 24.5, 3.5, 17, 31]])("reproduces the research table: %d / %d, tread %d", (width, spacing, treadWidth, small, large) => {
    const sharp = { treadWidth, edgeRadius: 0, slop: 0 };
    expect(Math.abs(maxWheelbase(on(width, spacing, sharp)) - small)).toBeLessThan(1);
    expect(Math.abs(maxWheelbase(on(width, spacing, { ...sharp, radius: 202 })) - large)).toBeLessThan(1);
  });
  it("sees a wrong gauge, which wheels that slide on their axle would hide", () => {
    expect(maxWheelbase(on(6, 25.5, { gauge: 24.5 }))).toBeLessThan(34);
    expect(curveClearance(on(6, 25.5, { gauge: 24.5, slop: 0.4 / 19 }), 34)).toBeLessThan(0);
  });
  it("has no room exactly at the limit, and is zero when the tread fills the groove", () => {
    expect(curveClearance(on(6, 25.5), maxWheelbase(on(6, 25.5)))).toBeCloseTo(0, 5);
    expect(maxWheelbase(on(6, 26, { treadWidth: 6 }))).toBe(0);
  });
  it("shrinks with a wider tread and grows with radius, rounder edges and play", () => {
    const base = maxWheelbase(on(6, 25.5));
    expect(maxWheelbase(on(6, 25.5, { treadWidth: 4 }))).toBeLessThan(base);
    expect(maxWheelbase(on(6, 25.5, { radius: 202 }))).toBeGreaterThan(base);
    expect(maxWheelbase(on(6, 25.5, { edgeRadius: 0 }))).toBeLessThan(base);
    expect(maxWheelbase(on(6, 25.5, { slop: 0 }))).toBeLessThan(base);
  });
});

describe("overhang", () => {
  // wheelbase, length, width, radius -> inner, outer, shift: the table in section 8 of the research (printed to one decimal)
  it.each([
    [40, 90, 36, 110, 19.8, 24.0, 7.2],
    [51, 91, 36, 110, 21.0, 23.0, 6.2],
    [60, 120, 34, 110, 21.2, 26.7, 11.7],
    [60, 120, 34, 202, 19.2, 22.9, 6.6],
  ])("L=%d T=%d W=%d R=%d", (wheelbase, T, width, radius, inner, outer, shift) => {
    const s = curveSweep({ wheelbase, bodyLength: T, totalLength: T, width, radius });
    expect(Math.abs(s.inner - inner)).toBeLessThan(0.1);
    expect(Math.abs(s.outer - outer)).toBeLessThan(0.1);
    expect(Math.abs(s.couplerShift - shift)).toBeLessThan(0.1);
  });
});

describe("a coupling in a curve", () => {
  // With the rim as the audited model had it.
  const loco = { radius: 110, wheelbase: 34, bodyLength: 71, protrusion: 10, corners: [{ x: 32.5, y: 15, r: 3 }], endHalfWidth: 6.4, endRounding: 0.54, magnetDepth: 0 };
  it("agrees with the independent audit of two default locomotives", () => {
    const small = halfJoint(loco);
    expect((2 * small.angle * 180) / Math.PI).toBeCloseTo(47.8, 1);
    expect(Math.abs(2 * small.magnetGap - 4.9)).toBeLessThan(0.1);
    expect(Math.abs(2 * halfJoint({ ...loco, radius: 202 }).magnetGap - 2.6)).toBeLessThan(0.1);
  });
  it("keeps everything on its own side of the line where the couplers meet", () => {
    const { angle } = halfJoint({ ...loco, endRounding: 0 });
    const y = Math.sqrt(110 ** 2 - 17 ** 2);
    const corner = [45.5, y - 6.4] as const;
    expect(corner[1] * Math.sin(angle) - corner[0] * Math.cos(angle)).toBeCloseTo(0, 9);
  });
  it("closes on straight track, except for a magnet behind a closed front", () => {
    const straight = { ...loco, radius: 1e8 };
    expect(halfJoint(straight).magnetGap).toBeCloseTo(0, 4);
    expect(halfJoint(straight).bodyGap).toBeCloseTo(10, 4);
    expect(halfJoint({ ...straight, magnetDepth: 1.2 }).magnetGap).toBeCloseTo(1.2, 4);
  });
  it("gives more room with rounder body corners", () => expect(halfJoint({ ...loco, corners: [{ x: 27.5, y: 10, r: 8 }] }).bodyGap).toBeGreaterThan(halfJoint(loco).bodyGap));
});

describe("ramps", () => {
  // The research puts the axles on the crest itself; here they ride a wheel's radius higher, which needs a little less.
  // Section 8 of the research: 45 needs 1.3 mm of underbody clearance at the crest, 51 needs 1.7, 80 needs 4.1.
  it.each([[45, 1.3], [51, 1.7], [80, 4.1]])("a wheelbase of %d needs %d mm at the crest", (wheelbase, needed) => {
    expect(Math.abs(slopeRoom([[0, 3 + needed]], { wheelbase, wheelDiameter: 20.4 }).crest)).toBeLessThan(0.2);
  });
  it("lets the ends dive at the foot, and the middle rise", () => {
    const v = { wheelbase: 34, wheelDiameter: 20.4 };
    expect(slopeRoom([[45.5, 6.6]], v).dip).toBeLessThan(0);
    expect(slopeRoom([[0, 6.6]], v).dip).toBeGreaterThan(3.6);
    expect(slopeRoom([[45.5, 6.6]], { ...v, wheelbase: 60 }).dip).toBeGreaterThan(slopeRoom([[45.5, 6.6]], v).dip);
  });
});

describe("small helpers", () => {
  it.each([[3, 3, 204], [6, 2, 313], [8, 3, 651], [10, 3, 748]])("flux index of %d x %d is about %d", (d, t, index) => {
    expect(Math.abs(fluxIndex(d, t) - index)).toBeLessThan(1.5);
  });
  it("gives the groove clearance on each side", () => {
    expect(grooveClearance({ gauge: 25.5, treadWidth: 3.5, grooveWidth: 5.5, grooveSpacing: 24.5 })).toBeCloseTo(0.5);
    expect(grooveClearance({ gauge: 25.5, treadWidth: 3.5, grooveWidth: 6, grooveSpacing: 26 })).toBeCloseTo(1);
  });
});
