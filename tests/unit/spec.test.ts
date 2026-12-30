import { describe, expect, it } from "vitest";
import { createSpec, endIds, MAX_PIECES, parseLayout, parseSpec, safeFileName, serializeLayout, serializeSpec, specFromPreset, validateLayout, validateSpec, type LayoutSpec, type Result, type SpecIssue } from "../../shared/spec.ts";

const errors = (r: Result<unknown>): SpecIssue[] => (r.ok ? [] : r.errors);
const copy = (): any => JSON.parse(serializeSpec(createSpec("switch")));

describe("strict structure", () => {
  it.each([null, undefined, 3, "x", [], () => 1, new Date(), new Map()])("rejects %s as a document", (input) => {
    expect(errors(validateSpec(input))[0]?.code).toBe("type");
  });
  it.each([
    ["an unknown field", (s: any) => (s.extra = 1), "extra", "unknown"],
    ["an unknown parameter", (s: any) => (s.params.wings = 1), "params.wings", "unknown"],
    ["a parameter of another kind", (s: any) => (s.params.rise = 20), "params.rise", "unknown"],
    ["a missing parameter", (s: any) => delete s.params.radius, "params.radius", "missing"],
    ["NaN", (s: any) => (s.params.length = NaN), "params.length", "type"],
    ["a number as text", (s: any) => (s.params.length = "70"), "params.length", "type"],
    ["a number out of range", (s: any) => (s.params.length = 1000), "params.length", "range"],
    ["a bad choice", (s: any) => (s.options.endA = "glue"), "options.endA", "enum"],
    ["an inherited name as a choice", (s: any) => (s.options.endA = "toString"), "options.endA", "enum"],
    ["a short colour", (s: any) => (s.colors.track = "#fff"), "colors.track", "color"],
    ["an unknown kind", (s: any) => (s.archetype = "constructor"), "archetype", "enum"],
    ["another version", (s: any) => (s.version = 2), "version", "version"],
    ["an empty name", (s: any) => (s.name = "  "), "name", "name"],
    ["control characters in the name", (s: any) => (s.name = "a\u0000b"), "name", "name"],
  ])("rejects %s", (_what, change, path, code) => {
    const spec = copy();
    change(spec);
    expect(errors(validateSpec(spec)).find((e) => e.path === path)?.code).toBe(code);
  });
  it.each(["__proto__", "constructor", "prototype"])("rejects the key %s and pollutes nothing", (key) => {
    const text = serializeSpec(createSpec("switch")).replace('"params": {', `"params": {"${key}": {"polluted": 1},`);
    expect(errors(parseSpec(text)).some((e) => e.code === "forbidden")).toBe(true);
    expect(({} as any).polluted).toBeUndefined();
  });
});

describe("shapes that cannot be built", () => {
  const bad = (kind: Parameters<typeof createSpec>[0], params: Record<string, number>, options: Record<string, any> = {}) => errors(validateSpec(createSpec(kind, undefined, { params, options }))).map((e) => e.path);
  it.each([
    ["two sockets that meet inside", () => bad("straight", { length: 34 }, { endB: "socket" }), "params.length"],
    ["grooves that leave no edge", () => bad("straight", { grooveSpacing: 28, grooveWidth: 8 }), "params.trackWidth"],
    ["grooves that meet in the middle of the height", () => bad("straight", { trackHeight: 8, grooveDepth: 4 }), "params.trackHeight"],
    ["a hole that cuts into the grooves", () => bad("straight", { socketDiameter: 17, grooveSpacing: 23, grooveWidth: 6 }), "params.socketDiameter"],
    ["a peg without shoulders", () => bad("straight", { pegDiameter: 9, pegNeck: 9 }), "params.pegDiameter"],
    ["branches that end on each other", () => bad("switch", { angle: 25, radius: 110 }), "params.angle"],
    ["a ramp whose bends do not fit", () => bad("ramp", { easing: 300 }), "params.easing"],
    ["a support narrower at its foot", () => bad("support", { baseWidth: 48 }), "params.baseWidth"],
    ["a stop with no room for the socket", () => bad("buffer", { length: 40, stopThickness: 20 }), "params.length"],
  ])("rejects %s", (_what, make, path) => expect(make()).toContain(path));
});

describe("layouts", () => {
  const two = (at: unknown): unknown => ({ version: 1, name: "L", pieces: [{ spec: specFromPreset("switch-large"), at: null }, { spec: specFromPreset("straight-long"), at }] });
  it("accepts a joint and refuses places that make no sense", () => {
    expect(validateLayout(two({ piece: 0, end: "C", own: "A" })).ok).toBe(true);
    expect(validateLayout(two(null)).ok).toBe(true);
    for (const at of [{ piece: 1, end: "A", own: "A" }, { piece: -1, end: "A", own: "A" }, { piece: 0, end: "D", own: "A" }, { piece: 0, end: "A", own: "C" }, { piece: 0.5, end: "A", own: "A" }, { piece: 0, end: "A" }, { under: { piece: 0, end: "A" } }, "x", { piece: 0, end: "A", own: "A", more: 1 }])
      expect(validateLayout(two(at)).ok, JSON.stringify(at)).toBe(false);
  });
  it("refuses two pieces at one end", () => {
    const l = two({ piece: 0, end: "C", own: "A" }) as any;
    l.pieces.push({ spec: specFromPreset("curve-large"), at: { piece: 0, end: "C", own: "A" } });
    expect(errors(validateLayout(l))[0]?.path).toBe("pieces[2].at");
  });
  it("refuses empty and overlong ones, and names the piece with an error", () => {
    expect(validateLayout({ version: 1, name: "L", pieces: [] }).ok).toBe(false);
    expect(validateLayout({ version: 1, name: "L", pieces: Array(MAX_PIECES + 1).fill({ spec: createSpec("plug"), at: null }) }).ok).toBe(false);
    const broken = two(null) as any;
    broken.pieces[1].spec = { ...broken.pieces[1].spec, params: { ...broken.pieces[1].spec.params, length: 9999 } };
    expect(errors(validateLayout(broken))[0]?.path).toBe("pieces[1].spec.params.length");
  });
  it("survives writing and reading", () => {
    const l = two({ piece: 0, end: "B", own: "A" }) as LayoutSpec;
    expect(parseLayout(serializeLayout(l))).toEqual({ ok: true, value: l });
  });
  it("the far side of an end stop is no end", () => expect(endIds(createSpec("buffer"))).toEqual(["A"]));
});

it.each([["Honza's bridge", "honza-s-bridge"], ["Žluťásek", "zlutasek"], ["../../etc", "etc"], ["CON", "layout"], ["線路", "layout"]])("safeFileName(%s)", (name, file) => expect(safeFileName(name)).toBe(file));
