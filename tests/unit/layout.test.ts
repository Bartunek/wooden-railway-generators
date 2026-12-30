import { describe, expect, it } from "vitest";
import { evaluateLayout } from "../../shared/hints.ts";
import { overlaps, placeLayout, raisedJoints } from "../../shared/layout.ts";
import { rampHeight, rampShape, routesOf, shiftRadius } from "../../shared/routes.ts";
import { specFromPreset, validateLayout, type LayoutItem, type LayoutSpec } from "../../shared/spec.ts";

const item = (preset: string, at: LayoutItem["at"] = null, options: Record<string, string | boolean> = {}, params: Record<string, number> = {}): LayoutItem => {
  const s = specFromPreset(preset);
  return { spec: { ...s, options: { ...s.options, ...options }, params: { ...s.params, ...params } }, at };
};
const layout = (pieces: LayoutItem[]): LayoutSpec => {
  const l: LayoutSpec = { version: 1, name: "Test", pieces };
  const checked = validateLayout(l);
  if (!checked.ok) throw new Error(checked.errors[0]!.message);
  return l;
};
/** Pieces one behind the other, each with its socket on the peg before. */
const chain = (...presets: string[]): LayoutItem[] => presets.map((p, i) => item(p, i ? { piece: i - 1, end: "B", own: "A" } : null));
const curves = (n: number, preset = "curve-large"): string[] => Array.from({ length: n }, () => preset);

describe("loops", () => {
  it.each([["curve-large", 8], ["curve-small", 8], ["curve-half", 16], ["curve-quarter", 4]])("a circle of %s closes with %d pieces", (preset, n) => {
    const l = layout(chain(...curves(n, preset)));
    const { loops, open } = placeLayout(l);
    expect(loops).toHaveLength(1);
    expect(loops[0]!.miss).toBeLessThan(1e-6);
    expect(loops[0]!.joints).toBe(n);
    expect(open).toEqual([]);
    expect(evaluateLayout(l).hints.find((h) => h.id.startsWith("loop"))?.severity).toBe("match");
  });
  it("an oval closes, and one that is 6 mm too long on one side closes only with the play of its joints", () => {
    const oval = (extra: number) => layout(chain(...curves(4), "straight-medium", ...curves(4), "straight-medium").map((p, i) => (i === 4 ? { ...p, spec: { ...p.spec, params: { ...p.spec.params, length: 144 + extra } } } : p)));
    expect(placeLayout(oval(0)).loops[0]!.miss).toBeLessThan(1e-6);
    const near = evaluateLayout(oval(6)).hints.find((h) => h.id.startsWith("loop"))!;
    expect(near.value).toBeCloseTo(6, 6);
    expect(near.severity).toBe("ok");
    expect(evaluateLayout(oval(24)).hints.find((h) => h.id.startsWith("loop"))!.severity).toBe("bad");
  });
  it("seven curves are no loop", () => {
    expect(placeLayout(layout(chain(...curves(7)))).loops).toEqual([]);
  });
});

describe("places", () => {
  it("joins ends face to face, whichever end is used", () => {
    const l = layout([item("switch-large"), item("straight-short", { piece: 0, end: "C", own: "A" }), item("curve-small", { piece: 0, end: "A", own: "B" })]);
    const { joints } = placeLayout(l);
    for (const { a, b, fit } of joints) {
      expect(Math.hypot(a.pose.x - b.pose.x, a.pose.y - b.pose.y)).toBeLessThan(1e-9);
      expect(Math.cos(a.pose.angle - b.pose.angle)).toBeCloseTo(-1, 9);
      expect(fit?.fits).toBe(true);
    }
  });
  it("lifts tracks over a ramp, puts a descending group on the table, and counts supports", () => {
    const up = layout([...chain("ramp-standard", "straight-long", "straight-long")]);
    expect(placeLayout(up).poses.map((p) => Math.round(p.z))).toEqual([0, 64, 64]);
    const bare = raisedJoints(up, placeLayout(up)).filter((r) => !r.support && !r.carried);
    expect(bare).toHaveLength(3);
    const down = layout([item("straight-long"), item("ramp-standard", { piece: 0, end: "A", own: "B" })]);
    expect(placeLayout(down).poses[0]!.z).toBeCloseTo(64, 6);
    const held = layout([...up.pieces, item("support-level", { under: { piece: 0, end: "B" } })]);
    expect(raisedJoints(held, placeLayout(held)).filter((r) => r.support === 3)).toHaveLength(1);
    expect(evaluateLayout(layout([...up.pieces, item("support-sketch", { under: { piece: 0, end: "B" } })])).hints.find((h) => h.id === "support:3")?.severity).toBe("warn");
  });
  it("tells a collision from a bridge", () => {
    const flat = layout([item("straight-long"), item("curve-quarter", { piece: 0, end: "B", own: "A" }), item("curve-quarter", { piece: 1, end: "B", own: "A" }), item("curve-quarter", { piece: 2, end: "B", own: "A" }), item("straight-long", { piece: 3, end: "B", own: "A" })]);
    expect(overlaps(flat, placeLayout(flat)).some((o) => o.room < 0)).toBe(true);
    // The same loop one level up at its end.
    const over = layout([
      item("straight-long"), item("ramp-slim", { piece: 0, end: "B", own: "A" }), item("curve-quarter", { piece: 1, end: "B", own: "A" }), item("curve-quarter", { piece: 2, end: "B", own: "A" }),
      item("straight-long", { piece: 3, end: "B", own: "A" }), item("curve-quarter", { piece: 4, end: "B", own: "A" }), item("straight-long", { piece: 5, end: "B", own: "A" }),
    ]);
    const found = overlaps(over, placeLayout(over));
    expect(found.length).toBeGreaterThan(0);
    for (const o of found) expect(o.room).toBeGreaterThan(20);
    expect(found.some((o) => Math.abs(o.room - 52) < 1e-6)).toBe(true);
  });
  it("names two pegs that meet", () => {
    const l = layout([item("straight-long"), item("straight-long", { piece: 0, end: "B", own: "B" })]);
    expect(evaluateLayout(l).hints.find((h) => h.id.startsWith("join"))).toMatchObject({ severity: "bad" });
  });
});

describe("shapes of single pieces", () => {
  it("a splitter and a lane shift end one lane over, in the same direction", () => {
    for (const preset of ["splitter-out", "sbend-lane"]) {
      const end = routesOf(specFromPreset(preset)).ends.at(-1)!.pose;
      expect(end.y).toBeCloseTo(46, 6);
      expect(Math.sin(end.angle)).toBeCloseTo(0, 9);
    }
    expect(routesOf(specFromPreset("splitter-out")).ends.at(-1)!.pose.x).toBeCloseTo(144, 6);
    expect(shiftRadius(144, 46)).toBeCloseTo(124.2, 1);
  });
  it("a ramp is level at both ends, smooth, and as high as it should be", () => {
    const r = { length: 216, rise: 64, easing: 190 };
    expect(rampHeight(r, 0)).toBe(0);
    expect(rampHeight(r, 216)).toBeCloseTo(64, 9);
    expect(rampHeight(r, 108)).toBeCloseTo(32, 9);
    let steepest = 0;
    let last = 0;
    for (let x = 0.5; x <= 216; x += 0.5) {
      const slope = (rampHeight(r, x) - rampHeight(r, x - 0.5)) / 0.5;
      expect(Math.abs(slope - last)).toBeLessThan(0.006);
      steepest = Math.max(steepest, slope);
      last = slope;
    }
    expect(Math.atan(steepest)).toBeCloseTo(rampShape(r).slope, 2);
    expect(rampShape(r).largest).toBeCloseTo(198.25, 2);
  });
});
