import { describe, expect, it } from "vitest";
import { COMPAT } from "../../shared/compat.ts";
import { createSpec, lowestPoints, TRACK_CLEARANCE, undersideProfile, validateSpec, type TrainSpec } from "../../shared/spec.ts";

const invalid = (spec: TrainSpec): string[] => {
  const result = validateSpec(spec);
  return result.ok ? [] : result.errors.map((e) => e.path);
};
const top = COMPAT.grooveDepth.nominal;

describe("the lowest point", () => {
  it("must stay clear of the track", () => {
    expect(invalid(createSpec("flat", undefined, { params: { couplerHeight: 9, underbodyHeight: 4 } }))).toContain("params.couplerHeight");
    expect(invalid(createSpec("steam", undefined, { params: { couplerHeight: 9.1, underbodyHeight: 4.1, magnetClearance: 0.25 } }))).toContain("params.couplerHeight");
    expect(invalid(createSpec("flat", undefined, { params: { wheelDiameter: 20, hubDiameter: 14, hubWidth: 7, gauge: 26, chassisWidth: 18.8 } }))).toContain("params.hubDiameter");
    expect(lowestPoints(createSpec("flat")).lowest.z).toBeGreaterThanOrEqual(top + TRACK_CLEARANCE);
  });
  it("names the parameter that moves it", () => {
    expect(lowestPoints(createSpec("flat"))).toMatchObject({ undercarriage: 5.5, lowest: { z: 5.5, param: "underbodyHeight" } });
    expect(lowestPoints(createSpec("flat", undefined, { params: { couplerHeight: 11 } })).lowest.param).toBe("couplerHeight");
    expect(lowestPoints(createSpec("flat", undefined, { options: { coupler: "none" } })).coupler).toBeNull();
  });
});

describe("the underside profile", () => {
  /** Clearance at the foot of a ramp whose hollow has the research's radius: the formula of the geometry audit. */
  const foot = (spec: TrainSpec): number => {
    const [R, r] = [COMPAT.rampCrestRadius.nominal, spec.params.wheelDiameter / 2];
    const centre = r + Math.sqrt((R + top - r) ** 2 - (spec.params.wheelbase / 2) ** 2);
    return Math.min(...undersideProfile(spec).map((q) => R - Math.hypot(q.x, q.z - centre)));
  };
  it("gives the known shortfall at the foot of a ramp, and follows a measured magnet height", () => {
    expect(foot(createSpec("flat"))).toBeCloseTo(-0.6, 1);
    expect(foot(createSpec("flat", undefined, { params: { couplerHeight: 14 } }))).toBeGreaterThan(0.2);
    expect(foot(createSpec("flat", undefined, { params: { wheelbase: 46, couplerHeight: 13.5 } }))).toBeGreaterThan(0.2);
  });
});
