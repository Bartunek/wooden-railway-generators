import { describe, expect, it } from "vitest";
import { ALL_PRESETS, ARCHETYPE_IDS, CATALOG } from "../../shared/catalog.ts";
import { slopeRoom } from "../../shared/geometry.ts";
import { evaluate, jointFor, measure, paramTicks, snap, type Known } from "../../shared/hints.ts";
import { createSpec, specFromPreset, validateSpec, type PieceSpec } from "../../shared/spec.ts";

const change = (spec: PieceSpec, params: Record<string, number>): PieceSpec => ({ ...spec, params: { ...spec.params, ...params } });
const find = (spec: PieceSpec, id: string, known: Known = {}) => evaluate(spec, known).find((h) => h.id === id);

describe("presets", () => {
  it.each(ALL_PRESETS.map((p) => p.preset.id))("%s has no problem, and nothing to check except the small plug", (id) => {
    const loud = evaluate(specFromPreset(id)).filter((h) => h.severity === "warn" || h.severity === "bad");
    expect(loud.map((h) => h.id)).toEqual(id === "plug-standard" ? ["small-parts"] : []);
  });
});

describe("usual values", () => {
  it.each([["straight", "length", 216], ["straight", "length", 54], ["curve", "radius", 202], ["curve", "radius", 110], ["curve", "radius", 248], ["switch", "angle", 45], ["splitter", "spacing", 46], ["ramp", "rise", 64], ["support", "height", 62]] as const)("%s: %s %d is on a mark, and the slider catches on it", (kind, key, value) => {
    expect(paramTicks(kind, key).some((t) => t.value === value && t.snap)).toBe(true);
    expect(snap(kind, key, value + 0.4).value).toBe(value);
    expect(snap(kind, key, value + 0.4, { disabled: true }).value).toBe(value + 0.4);
  });
  it("offers a step to a near value, and never one that cannot be built", () => {
    const near = find(change(createSpec("straight"), { length: 142 }), "usual:length")!;
    expect(near).toMatchObject({ severity: "near", fix: { param: "length", value: 144 } });
    for (const kind of ARCHETYPE_IDS) for (const d of CATALOG[kind].params) for (const v of [d.min, d.max]) {
      const spec = change(createSpec(kind), { [d.key]: v });
      if (!validateSpec(spec).ok) continue;
      for (const h of evaluate(spec)) if (h.fix) expect(validateSpec(change(spec, { [h.fix.param]: h.fix.value })).ok, `${kind} ${d.key} ${v}: ${h.id}`).toBe(true);
    }
  });
});

describe("trains", () => {
  it("warn about curves tighter than any bought one, and about narrow grooves", () => {
    expect(find(change(createSpec("curve"), { radius: 80 }), "curve-trains")?.severity).toBe("warn");
    expect(find(createSpec("curve"), "curve-trains")?.severity).toBe("ok");
    expect(find(change(createSpec("curve"), { grooveWidth: 5 }), "curve-trains")?.severity).toBe("warn");
  });
  it("says that trains may touch at the foot of a ramp like the bought one, and clear the gentle one", () => {
    expect(find(specFromPreset("ramp-standard"), "ramp-dip")).toMatchObject({ severity: "ok", badge: "Trains may touch" });
    expect(find(specFromPreset("ramp-gentle"), "ramp-dip")).toMatchObject({ severity: "match" });
  });
  // The train generator found 0.62 for its wagons and 198 mm.
  it("agrees with the train generator about a coupler at the foot of a ramp", () => {
    const r = 0.9;
    const points = Array.from({ length: 7 }, (_, i): [number, number] => { const a = (i / 6) * (Math.PI / 2); return [45 - r + r * Math.sin(a), 6.6 + r - r * Math.cos(a)]; });
    expect(slopeRoom(points, { wheelbase: 34, wheelDiameter: 20.4 }, 198, 3).dip).toBeCloseTo(-0.62, 1);
  });
});

describe("a measured joint", () => {
  const known: Known = { peg: { diameter: 11.4, neck: 6.4, reach: 11.9 }, socket: { diameter: 15.2, slot: 8, reach: 12.1 } };
  it("beats the published ones, and the sizes made from it suit it", () => {
    const fitted = change(createSpec("straight"), jointFor(known));
    expect(validateSpec(fitted).ok).toBe(true);
    expect(find(fitted, "joint-measured:peg", known)).toMatchObject({ severity: "match", kind: "measured" });
    expect(find(fitted, "joint-measured:socket", known)).toMatchObject({ severity: "match", kind: "measured" });
    expect(find(fitted, "joint:peg", known)).toBeUndefined();
  });
  it.each<[Known]>([[{ peg: known.peg! }], [{ socket: known.socket! }]])("works with one half measured, and our own pieces still join each other (%#)", (half) => {
    const fitted = change(createSpec("straight"), jointFor(half));
    expect(find(fitted, "joint-own", half)?.severity).toBe("ok");
    expect(find(fitted, half.peg ? "joint-measured:socket" : "joint-measured:peg", half)?.severity).toBe("match");
  });
  it("says when a piece does not suit it", () => {
    expect(find(change(createSpec("straight"), { pegDiameter: 14 }), "joint-measured:peg", { socket: { diameter: 13, slot: 7, reach: 11.6 } })?.severity).toBe("bad");
  });
  it.each([[11, 5.5, 11, 12.4, 6.4, 11], [12.7, 7.1, 12, 17, 9, 12.5], [10.5, 6, 10.5, 13, 7, 12]])("always gives a joint that goes together (%d, %d, %d in %d, %d, %d)", (d, n, r, D, S, R) => {
    const k: Known = { peg: { diameter: d, neck: n, reach: r }, socket: { diameter: D, slot: S, reach: R } };
    const fitted = change(createSpec("straight"), jointFor(k));
    for (const side of ["joint-own", "joint-measured:peg", "joint-measured:socket"]) expect(["match", "ok", "warn"], side).toContain(find(fitted, side, k)?.severity);
  });
});

it("measures the outer size with pegs", () => {
  expect(measure(specFromPreset("straight-long")).size[0]).toBeCloseTo(216 + 11.6 + 5.75, 6);
  expect(measure(specFromPreset("support-sketch")).size).toEqual([29, 55, 67]);
});
