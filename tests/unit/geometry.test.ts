import { describe, expect, it } from "vitest";
import { coupledHalfGap, curveSweep, fluxIndex, grooveClearance, maxWheelbase, rampClearance } from "../../shared/geometry.ts";

const track = { grooveWidth: 6, grooveDepth: 3, wheelDiameter: 20.4 };

describe("strict wheelbase on a curve", () => {
  it("reproduces the research example (33.6 small, 65 large) to within its small-angle approximation", () => {
    const small = maxWheelbase({ ...track, radius: 110, grooveSpacing: 26, treadWidth: 3.5 });
    const large = maxWheelbase({ ...track, radius: 202, grooveSpacing: 26, treadWidth: 3.5 });
    expect(small).toBeGreaterThan(33.6);
    expect(small).toBeLessThan(35);
    expect(large).toBeGreaterThan(65);
    expect(large).toBeLessThan(68);
  });
  it("satisfies the fit equation at the limit", () => {
    const L = maxWheelbase({ ...track, radius: 110, grooveSpacing: 25.5, treadWidth: 3 });
    const theta = Math.asin(L / (2 * (110 - 25.5 / 2)));
    const c = Math.sqrt(10.2 ** 2 - 7.2 ** 2);
    expect(3 * Math.cos(theta) + 2 * c * Math.sin(theta)).toBeCloseTo(6, 9);
  });
  it("is zero when the tread fills the groove and unlimited for a tiny contact patch", () => {
    expect(maxWheelbase({ ...track, radius: 110, grooveSpacing: 26, treadWidth: 6 })).toBe(0);
    expect(maxWheelbase({ grooveWidth: 6, grooveDepth: 0.01, wheelDiameter: 20, radius: 110, grooveSpacing: 26, treadWidth: 3 })).toBe(Infinity);
  });
  it("shrinks with a wider tread and grows with radius", () => {
    const f = (radius: number, treadWidth: number) => maxWheelbase({ ...track, radius, grooveSpacing: 25.5, treadWidth });
    expect(f(110, 3)).toBeGreaterThan(f(110, 3.5));
    expect(f(202, 3.5)).toBeGreaterThan(f(110, 3.5));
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

describe("gap between coupled bodies", () => {
  /** Independent check: place two bodies around the curve and measure the corner distance to the shared radial line. */
  it("matches a direct construction", () => {
    const [R, L, B, p, W] = [110, 34, 70, 10, 34];
    const y = Math.sqrt(R * R - (L / 2) ** 2);
    const alpha = Math.atan2(B / 2 + p, y);
    const corner = { x: B / 2, y: y - W / 2 };
    const angleToLine = alpha - Math.atan2(corner.x, corner.y);
    const direct = Math.hypot(corner.x, corner.y) * Math.sin(angleToLine);
    expect(coupledHalfGap({ radius: R, wheelbase: L, bodyLength: B, protrusion: p, width: W, cornerRadius: 0 })).toBeCloseTo(direct, 9);
  });
  it("equals the protrusion on a straight, and rounding corners helps", () => {
    const v = { radius: 110, wheelbase: 34, bodyLength: 70, protrusion: 8, width: 34, cornerRadius: 0 };
    expect(coupledHalfGap({ ...v, radius: 1e9 })).toBeCloseTo(8, 5);
    expect(coupledHalfGap({ ...v, cornerRadius: 5 })).toBeGreaterThan(coupledHalfGap(v));
  });
});

describe("small helpers", () => {
  it("reproduces the ramp crest figures", () => {
    expect(Math.abs(rampClearance(45) - 1.3)).toBeLessThan(0.1);
    expect(Math.abs(rampClearance(51) - 1.7)).toBeLessThan(0.1);
    expect(Math.abs(rampClearance(80) - 4.1)).toBeLessThan(0.1);
  });
  it.each([[3, 3, 204], [6, 2, 313], [8, 3, 651], [10, 3, 748]])("flux index of %d x %d is about %d", (d, t, index) => {
    expect(Math.abs(fluxIndex(d, t) - index)).toBeLessThan(1.5);
  });
  it("gives the groove clearance on each side", () => {
    expect(grooveClearance({ gauge: 25.5, treadWidth: 3.5, grooveWidth: 5.5, grooveSpacing: 24.5 })).toBeCloseTo(0.5);
    expect(grooveClearance({ gauge: 25.5, treadWidth: 3.5, grooveWidth: 6, grooveSpacing: 26 })).toBeCloseTo(1);
  });
});
