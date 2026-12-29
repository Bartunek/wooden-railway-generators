import { describe, expect, it } from "vitest";
import {
  createSpec, parseConsist, parseSpec, safeFileName, serializeConsist, serializeSpec, specFromPreset, validateConsist, validateSpec,
  type ConsistSpec, type Result, type SpecIssue, type TrainSpec,
} from "../../shared/spec.ts";

const errors = (r: Result<unknown>): SpecIssue[] => (r.ok ? [] : r.errors);
const copy = (): any => JSON.parse(serializeSpec(createSpec("steam")));
const first = (input: unknown) => errors(validateSpec(input))[0];

describe("strict structure", () => {
  it.each([null, undefined, 3, "x", [], () => 1, new Date(), new Map()])("rejects %s as a document", (input) => {
    expect(first(input)?.code).toBe("type");
  });
  it.each([
    ["an unknown top-level key", (s: any) => (s.extra = 1), "extra", "unknown"],
    ["an unknown parameter", (s: any) => (s.params.wings = 1), "params.wings", "unknown"],
    ["another archetype's parameter", (s: any) => (s.params.tankDiameter = 20), "params.tankDiameter", "unknown"],
    ["an unknown option", (s: any) => (s.options.rocket = true), "options.rocket", "unknown"],
    ["an unknown colour", (s: any) => (s.colors.sky = "#ffffff"), "colors.sky", "unknown"],
    ["a missing parameter", (s: any) => delete s.params.gauge, "params.gauge", "missing"],
    ["a missing section", (s: any) => delete s.options, "options", "missing"],
    ["NaN", (s: any) => (s.params.bodyLength = NaN), "params.bodyLength", "type"],
    ["Infinity", (s: any) => (s.params.bodyLength = Infinity), "params.bodyLength", "type"],
    ["a numeric string", (s: any) => (s.params.bodyLength = "70"), "params.bodyLength", "type"],
    ["an out-of-range number", (s: any) => (s.params.bodyLength = 1000), "params.bodyLength", "range"],
    ["a list for parameters", (s: any) => (s.params = []), "params", "type"],
    ["a bad enum", (s: any) => (s.options.coupler = "glue"), "options.coupler", "enum"],
    ["an inherited name as enum", (s: any) => (s.options.coupler = "toString"), "options.coupler", "enum"],
    ["a fractional count", (s: any) => (s.options.domes = 1.5), "options.domes", "type"],
    ["a count out of range", (s: any) => (s.options.domes = 9), "options.domes", "range"],
    ["a non-boolean flag", (s: any) => (s.options.cabWindows = "yes"), "options.cabWindows", "type"],
    ["a short hex colour", (s: any) => (s.colors.boiler = "#fff"), "colors.boiler", "color"],
    ["a hex colour with a line break", (s: any) => (s.colors.boiler = "#ffffff\n"), "colors.boiler", "color"],
    ["an unknown archetype", (s: any) => (s.archetype = "constructor"), "archetype", "enum"],
    ["another version", (s: any) => (s.version = 2), "version", "version"],
    ["an empty name", (s: any) => (s.name = "  "), "name", "name"],
    ["an overlong name", (s: any) => (s.name = "x".repeat(61)), "name", "name"],
    ["control characters in the name", (s: any) => (s.name = "a\u0000b"), "name", "name"],
    ["direction overrides in the name", (s: any) => (s.name = "a\u202eb"), "name", "name"],
  ])("rejects %s", (_what, change, path, code) => {
    const spec = copy();
    change(spec);
    const found = errors(validateSpec(spec)).find((e) => e.path === path);
    expect(found?.code).toBe(code);
    expect(found?.message).toMatch(/[.]$/);
  });

  it("accepts names in other scripts", () => {
    expect(validateSpec({ ...copy(), name: "Žluťásek 列車 🚂" }).ok).toBe(true);
  });

  it.each(["__proto__", "constructor", "prototype"])("rejects the key %s everywhere and pollutes nothing", (key) => {
    for (const place of ["", "params", "options", "colors"]) {
      const text = serializeSpec(createSpec("steam"));
      const evil = place ? text.replace(`"${place}": {`, `"${place}": {"${key}": {"polluted": 1},`) : text.replace("{", `{"${key}": {"polluted": 1},`);
      expect(evil).not.toBe(text);
      expect(errors(parseSpec(evil)).some((e) => e.code === "forbidden"), place).toBe(true);
    }
    expect(({} as any).polluted).toBeUndefined();
  });

  it("reports all problems at once, with bounded messages", () => {
    const spec = copy();
    spec.params.gauge = 99;
    spec.colors.boiler = "red";
    spec["k".repeat(5000)] = 1;
    const list = errors(validateSpec(spec));
    expect(list).toHaveLength(3);
    for (const e of list) expect(e.message.length + e.path.length).toBeLessThan(300);
  });

  it("returns a fresh copy", () => {
    const input = copy();
    const result = validateSpec(input);
    if (!result.ok) throw new Error("expected a valid spec");
    input.params.gauge = 0;
    expect(result.value.params.gauge).toBe(25.5);
  });
});

describe("impossible geometry", () => {
  const bad = (params: Record<string, number>, options: Record<string, any> = {}, archetype: TrainSpec["archetype"] = "steam") =>
    errors(validateSpec(createSpec(archetype, undefined, { params, options }))).map((e) => e.path);
  it.each([
    ["wheels past the body ends", { wheelbase: 60 }, "params.wheelbase"],
    ["wheels that touch", { wheelbase: 22 }, "params.wheelbase"],
    ["wheels wider than the body", { bodyWidth: 30 }, "params.bodyWidth"],
    ["wheels through the deck", { wheelDiameter: 24 }, "params.deckHeight"],
    ["hubs rubbing on the chassis", { chassisWidth: 21 }, "params.chassisWidth"],
    ["a hub thinner than the axle", { axleDiameter: 6, hubDiameter: 7 }, "params.hubDiameter"],
    ["no material under the axle", { underbodyHeight: 8 }, "params.underbodyHeight"],
    ["a coupler above the deck", { couplerHeight: 18 }, "params.couplerHeight"],
    ["a magnet deeper than its coupler", { magnetThickness: 4, couplerProtrusion: 5 }, "params.couplerProtrusion"],
    ["a boiler wider than the body", { boilerDiameter: 34, bodyWidth: 32 }, "params.boilerDiameter"],
    ["a roof radius too small to span", { roofRadius: 16 }, "params.roofRadius"],
  ])("rejects %s", (_what, params, path) => expect(bad(params)).toContain(path));

  it("points at an option when that is the cause", () => {
    expect(bad({}, { windowCount: 10 }, "coach")).toContain("options.windowCount");
    expect(bad({}, { layers: 3, bottomLogs: 2 }, "log")).toContain("options.layers");
  });
  it("ignores magnet rules without a coupler", () => {
    expect(bad({ couplerHeight: 18 }, { coupler: "none" })).toEqual([]);
  });
});

describe("JSON", () => {
  it("round-trips and is independent of key order", () => {
    const spec = specFromPreset("tram-old-town");
    expect(parseSpec(serializeSpec(spec))).toEqual({ ok: true, value: spec });
    const shuffled = { ...spec, params: Object.fromEntries(Object.entries(spec.params).reverse()) } as TrainSpec;
    expect(serializeSpec(shuffled)).toBe(serializeSpec(spec));
  });
  it("explains broken, huge and BOM-prefixed files", () => {
    expect(errors(parseSpec("{"))[0]?.code).toBe("json");
    expect(errors(parseSpec(" ".repeat(600_000)))[0]?.code).toBe("size");
    expect(parseSpec("\ufeff" + serializeSpec(createSpec("log"))).ok).toBe(true);
  });
  it("round-trips a full-length train", () => {
    const train: ConsistSpec = { version: 1, name: "Long one", vehicles: Array.from({ length: 20 }, () => createSpec("coach")) };
    expect(parseConsist(serializeConsist(train))).toEqual({ ok: true, value: train });
  });
});

describe("consist", () => {
  it("locates errors by vehicle", () => {
    const broken = copy();
    broken.params.gauge = 99;
    expect(errors(validateConsist({ version: 1, name: "T", vehicles: [copy(), broken] }))[0]?.path).toBe("vehicles[1].params.gauge");
    expect(errors(validateConsist({ version: 1, name: "T", vehicles: [null] }))[0]?.path).toBe("vehicles[0]");
  });
  it("rejects empty, too long and non-list trains and unknown keys", () => {
    for (const vehicles of [[], Array(21).fill(copy()), {}]) expect(validateConsist({ version: 1, name: "T", vehicles }).ok).toBe(false);
    expect(validateConsist({ version: 1, name: "T", vehicles: [copy()], x: 1 }).ok).toBe(false);
  });
});

it.each([["Old Copper's tender", "old-copper-s-tender"], ["Žluťásek", "zlutasek"], ["../../etc", "etc"], ["CON", "train"], ["列車", "train"]])("safeFileName(%s)", (name, file) => {
  expect(safeFileName(name)).toBe(file);
});
