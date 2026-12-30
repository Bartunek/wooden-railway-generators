import { describe, expect, it } from "vitest";
import { CATALOG } from "../../shared/catalog.ts";
import { MAX_PIECES, serializeLayout, specFromPreset, validateLayout, validateSpec, type LayoutItem, type LayoutSpec, type PieceSpec } from "../../shared/spec.ts";
import { bringIntoRange, outOfRange, parseDraft } from "../src/state/draft.ts";
import { check, nearestValid } from "../src/state/fit.ts";
import { whyUnused } from "../src/state/unused.ts";

const curve = specFromPreset("curve-large");
const bad: PieceSpec = { ...curve, params: { ...curve.params, socketDiameter: 17, grooveSpacing: 23 } };
const loose = (spec: unknown): LayoutItem => ({ spec: spec as PieceSpec, at: null });
const layout = (...specs: unknown[]): LayoutSpec => ({ version: 1, name: "T", pieces: specs.map(loose) });
const message = (input: unknown) => { const r = parseDraft(JSON.stringify(input)); return r.ok ? "accepted" : r.errors.map((e) => e.message).join(" "); };

describe("drafts", () => {
  it("keep impossible values and empty names, which the strict reader refuses", () => {
    const draft = { ...layout(bad, { ...curve, name: "" }), name: "" };
    expect(validateLayout(draft).ok).toBe(false);
    expect(parseDraft(serializeLayout(draft))).toEqual({ ok: true, value: draft, changes: [] });
    expect(draft.pieces.map((p) => check(p.spec).verdict)).toEqual(["impossible", "fits"]);
  });
  it("read a file of one piece", () => expect(parseDraft(JSON.stringify(curve))).toMatchObject({ ok: true, value: { pieces: [{ spec: curve, at: null }] } }));
  it("refuse everything that is broken or hostile", () => {
    expect(message(layout({ ...curve, archetype: "constructor" }))).toMatch(/Unknown/);
    expect(message(layout({ ...curve, params: [] }))).toMatch(/must be an object/);
    expect(message(layout({ ...curve, params: { ...curve.params, radius: "34" } }))).toMatch(/stored as text/);
    expect(message(layout(...Array.from({ length: MAX_PIECES + 1 }, () => curve)))).toMatch(/1 to 40/);
    expect(message(layout())).toMatch(/1 to 40/);
    expect(message({ ...layout(curve), version: 2 })).toMatch(/version/);
    expect(message({ version: 1, name: "T", pieces: [3] })).toMatch(/object/);
    expect(message(null)).toMatch(/object/);
    expect(parseDraft(`${JSON.stringify(layout(curve)).slice(0, -1)},"__proto__":{}}`).ok).toBe(false);
    expect(parseDraft("{nope").ok).toBe(false);
  });
  it("let a piece lie loose when its place makes no sense, and say so", () => {
    for (const at of [{ piece: 5, end: "A", own: "A" }, { piece: 0, end: "Q", own: "A" }, "x", undefined, { under: { piece: 0, end: "A" } }, { piece: 0, end: "A" }, { piece: 1, end: "B", own: "A" }]) {
      const read = parseDraft(JSON.stringify({ version: 1, name: "T", pieces: [loose(curve), { spec: curve, at }] }));
      expect(read.ok && read.value.pieces[1]!.at, JSON.stringify(at)).toBeNull();
      expect(read.ok && read.changes.join()).toMatch(/lies loose/);
      expect(read.ok && validateLayout(read.value).ok).toBe(true);
    }
    const twice = { version: 1, name: "T", pieces: [loose(curve), { spec: curve, at: { piece: 0, end: "B", own: "A" } }, { spec: curve, at: { piece: 0, end: "B", own: "A" } }] };
    const read = parseDraft(JSON.stringify(twice));
    expect(read.ok && read.value.pieces.map((p) => p.at !== null)).toEqual([false, true, false]);
  });
  it("cope with every single key missing, for every kind", () => {
    for (const type of Object.values(CATALOG)) {
      const spec = specFromPreset(type.presets[0]!.id);
      for (const group of ["params", "options", "colors"] as const) for (const key of Object.keys(spec[group])) {
        const less = structuredClone(spec);
        delete (less[group] as Record<string, unknown>)[key];
        const read = parseDraft(JSON.stringify(layout(less)));
        expect(read.ok && read.changes.length, `${type.id} ${group}.${key}`).toBe(1);
      }
    }
  });
  it("can bring old values back into range", () => {
    const old = { ...curve, params: { ...curve.params, radius: 900 } };
    expect(outOfRange(old).map((o) => [o.path, o.value, o.to])).toEqual([["params.radius", 900, 500]]);
    expect(validateSpec(bringIntoRange(old)).ok).toBe(true);
    expect(nearestValid(bad, "params.socketDiameter")).toMatchObject({ path: "params.socketDiameter" });
  });
});

it("says why a setting does nothing", () => {
  const two = specFromPreset("adapter-sockets");
  expect(whyUnused(two, "pegNeck")).toMatch(/no peg/);
  expect(whyUnused(two, "slotWidth")).toBeNull();
  expect(whyUnused(specFromPreset("wye-small"), "length")).toMatch(/no middle/);
});
