import { describe, expect, it } from "vitest";
import { ALL_PRESETS, ARCHETYPE_IDS, CATALOG } from "../../shared/catalog.ts";
import { SOURCES } from "../../shared/compat.ts";
import { evaluate, evaluateConsist, measure, paramSeverity, paramTicks, snap, type Hint, type Severity } from "../../shared/hints.ts";
import { createSpec, specFromPreset, validateSpec, type ConsistSpec, type SpecOverrides, type TrainSpec } from "../../shared/spec.ts";

const make = (params: Record<string, number> = {}, options: SpecOverrides["options"] = {}, type: TrainSpec["archetype"] = "boxcar") => {
  const result = validateSpec(createSpec(type, undefined, { params: type === "boxcar" ? { doorHeight: 8, ...params } : params, options }));
  if (!result.ok) throw new Error(result.errors.map((e) => e.message).join(" "));
  return result.value;
};
const get = (spec: TrainSpec, id: string): Hint | undefined => evaluate(spec).find((h) => h.id === id);
const severity = (id: string, params: Record<string, number> = {}, options: SpecOverrides["options"] = {}) => get(make(params, options), id)?.severity;

/** Presets that are allowed to carry a warning, with the reason. */
const JUSTIFIED: Record<string, string[]> = {
  // As long as bought 124 mm wagons. With two fixed axles that length needs the large curve, and the preset says so.
  "flat-long-pipes": ["coupler-shift-small"],
};

describe("presets", () => {
  it.each(ALL_PRESETS.map((p) => p.preset.id))("%s has only justified warnings", (id) => {
    const bad = evaluate(specFromPreset(id)).filter((h) => h.severity === "warn" || h.severity === "bad");
    expect(bad.map((h) => h.id).sort()).toEqual(JUSTIFIED[id] ?? []);
    expect(bad.every((h) => h.severity === "warn")).toBe(true);
  });
});

describe("every hint", () => {
  const variants: TrainSpec[] = ARCHETYPE_IDS.flatMap((id) =>
    CATALOG[id].params.flatMap((d) => [0, 0.2, 0.4, 0.6, 0.8, 1].map((f) => createSpec(id, undefined, { params: { [d.key]: d.min + f * (d.max - d.min) } })))
      .concat(["none", "magnet-press"].map((coupler) => createSpec(id, undefined, { options: { coupler } })))
      .concat(["printed-axle", "bought-wheels"].map((assembly) => createSpec(id, undefined, { options: { assembly } }))),
  ).filter((s) => validateSpec(s).ok);

  it("is complete, unique, sourced and free of NaN", () => {
    expect(variants.length).toBeGreaterThan(500);
    for (const spec of variants) {
      const hints = evaluate(spec);
      expect(new Set(hints.map((h) => h.id)).size).toBe(hints.length);
      for (const h of hints) {
        expect(Number.isFinite(h.value), h.id).toBe(true);
        expect(h.title + h.detail, h.id).not.toMatch(/NaN|Infinity|undefined/);
        for (const id of h.sourceIds) expect(SOURCES).toHaveProperty([id]);
        if (h.param) expect(spec.params).toHaveProperty(h.param);
      }
    }
  });

  it("offers only fixes that are valid and that settle the hint", () => {
    let fixes = 0;
    for (const spec of variants)
      for (const h of evaluate(spec)) {
        if (!h.fix) continue;
        fixes++;
        const fixed = { ...spec, params: { ...spec.params, [h.fix.param]: h.fix.value } } as TrainSpec;
        expect(validateSpec(fixed).ok, `${spec.archetype} ${h.id}`).toBe(true);
        const after = evaluate(fixed).find((x) => x.id === h.id);
        expect(["match", "ok", undefined], `${spec.archetype} ${h.id} ${JSON.stringify(h.fix)}`).toContain(after?.severity);
      }
    expect(fixes).toBeGreaterThan(50);
  });
});

describe("running gear", () => {
  it("matches, nearly matches and leaves free", () => {
    expect(severity("standard:wheelDiameter")).toBe("match");
    expect(get(make({ wheelDiameter: 20.2 }), "standard:wheelDiameter")).toMatchObject({ severity: "near", fix: { param: "wheelDiameter", value: 20.4 } });
    expect(severity("standard:wheelDiameter", { wheelDiameter: 19.6 })).toBe("ok");
    expect(severity("standard:wheelDiameter", { wheelDiameter: 18 })).toBe("warn");
    expect(severity("standard:wheelDiameter", { wheelDiameter: 25, deckHeight: 28 })).toBe("ok");
  });
  it("fails a 5 mm tread, as the measured build did", () => {
    expect(severity("groove-fit")).toBe("ok");
    expect(severity("groove-fit", { wheelWidth: 5 })).toBe("bad");
  });
  it("fixes a wrong gauge at the gauge, not at the tread", () => {
    expect(get(make({ gauge: 28 }), "groove-fit")).toMatchObject({ severity: "bad", fix: { param: "gauge", value: 25.5 } });
  });
  it("derives the axle height", () => expect(get(make(), "axle-height")?.value).toBeCloseTo(10.2));
  it("warns about thin printed axles but not steel ones", () => {
    expect(severity("printed-axle", {}, { assembly: "printed-axle" })).toBe("warn");
    expect(severity("printed-axle", { axleDiameter: 5 }, { assembly: "printed-axle" })).toBe("ok");
    expect(severity("printed-axle")).toBeUndefined();
  });
});

describe("curves", () => {
  it("grades the wheelbase by the strict limit and by what real models do", () => {
    expect(severity("wheelbase-small", { wheelbase: 34 })).toBe("match");
    expect(severity("wheelbase-small", { wheelbase: 30 })).toBe("ok");
    expect(severity("wheelbase-small", { wheelbase: 40 })).toBe("ok");
    expect(get(make({ wheelbase: 40 }), "wheelbase-small")).toMatchObject({ badge: "Advice", detail: expect.stringMatching(/BRIO locomotive has about 51.*tread at 3.5 mm or less/s) });
    expect(severity("wheelbase-small", { wheelbase: 51, bodyLength: 80 })).toBe("ok");
    expect(severity("wheelbase-small", { wheelbase: 56, bodyLength: 90 })).toBe("bad");
    expect(severity("wheelbase-large", { wheelbase: 56, bodyLength: 90 })).toBe("ok");
    expect(severity("wheelbase-large", { wheelbase: 80, bodyLength: 110 })).toBe("bad");
  });
  it("takes the tread into account", () => {
    expect(severity("wheelbase-small", { wheelbase: 38, wheelWidth: 3 })).toBe("ok");
    expect(severity("wheelbase-small", { wheelbase: 34, wheelWidth: 4 })).toBe("warn");
  });
  it("only advises a longer wheelbase while tread, edges and side play are kind to the groove", () => {
    expect(get(make({ wheelbase: 40, wheelWidth: 4 }), "wheelbase-small")).toMatchObject({ severity: "warn", fix: { param: "wheelWidth", value: 3.5 } });
    expect(get(make({ wheelbase: 40, wheelEdgeRadius: 0.2 }), "wheelbase-small")).toMatchObject({ severity: "warn", fix: { param: "wheelEdgeRadius", value: 0.8 } });
    expect(get(make({ wheelbase: 40, chassisWidth: 20.3 }), "wheelbase-small")).toMatchObject({ severity: "warn", fix: { param: "chassisWidth", value: 20 } });
  });
  it("warns when the coupler swings out too far", () => {
    expect(severity("coupler-shift-small")).toBe("ok");
    expect(severity("coupler-shift-small", { bodyLength: 90 })).toBe("warn");
  });
  it("finds bodies that collide when coupled", () => {
    expect(severity("coupled-gap-small")).toBe("ok");
    const hint = get(make({ couplerProtrusion: 4.5, cornerRadius: 0, bodyWidth: 40 }), "coupled-gap-small");
    expect(hint?.severity).toBe("bad");
    expect(hint?.fix?.param).toBe("couplerProtrusion");
  });
  it("skips coupler rules without a coupler", () => {
    const ids = evaluate(make({}, { coupler: "none" })).map((h) => h.id);
    for (const id of ["coupler-shift-small", "coupled-gap-small", "standard:couplerHeight", "magnet-safety", "polarity"]) expect(ids).not.toContain(id);
  });
});

describe("labels", () => {
  const badge = (id: string, spec = make()) => get(spec, id)?.badge;
  it("calls a value standard only if several good sources agree on a real size", () => {
    for (const id of ["wheelDiameter", "wheelWidth", "hubWidth", "gauge", "chassisWidth"]) expect(badge(`standard:${id}`), id).toBe("Standard");
    expect(badge("width")).toBe("Standard");
    for (const id of ["wheelEdgeRadius", "couplerHeight", "couplerProtrusion", "underbodyHeight"]) expect(badge(`standard:${id}`), id).toBe("Best estimate");
    expect(badge("wheelbase-small")).toBe("Fits tight curves");
    expect(badge("angle:chimneyFlareAngle", createSpec("steam"))).toBe("Common angle");
    expect(badge("angle:hopperAngle", createSpec("hopper", undefined, { params: { hopperAngle: 45 } }))).toBe("Common angle");
    for (const id of ["standard:magnetDiameter", "steel-axle", "magnet-stock"]) expect(badge(id), id).toBe("Common size");
    expect(badge("length", createSpec("steam"))).toBe("Typical length");
  });
  it("holds for every rule and every tick", () => {
    for (const id of ARCHETYPE_IDS)
      for (const { id: preset } of CATALOG[id].presets) {
        const spec = specFromPreset(preset);
        for (const h of evaluate(spec)) {
          if (h.severity === "match" || h.severity === "near") expect(h.badge && h.kind, h.id).toBeTruthy();
          if (h.kind === "standard") expect(["high", "medium"], h.id).toContain(h.confidence);
          else expect(h.badge ?? "", h.id).not.toMatch(/standard/i);
        }
        for (const d of CATALOG[id].params)
          for (const t of paramTicks(id, d.key, spec)) {
            if (t.kind === "standard") expect(["high", "medium"]).toContain(t.confidence);
            else expect(t.label, d.key).not.toMatch(/standard/i);
          }
      }
  });
  it("says something about the deck height, which has a tick", () => {
    expect(get(make({ deckHeight: 22.6 }), "deck-height")).toMatchObject({ severity: "match", badge: "Best estimate" });
    expect(get(make({ deckHeight: 22.8 }), "deck-height")).toMatchObject({ severity: "near", fix: { param: "deckHeight", value: 22.6 } });
    expect(get(make({ deckHeight: 26, height: 48 }), "deck-height")?.severity).toBe("ok");
  });
});

describe("couplers and safety", () => {
  it("says that a vehicle without a coupler cannot join bought wagons", () => {
    expect(get(make({}, { coupler: "none" }), "no-coupler")).toMatchObject({ severity: "warn", title: expect.stringMatching(/cannot couple/i) });
    expect(get(make(), "no-coupler")).toBeUndefined();
  });
  it("gives the whole range of the sources, from one zero level", () => {
    const detail = get(make(), "standard:couplerHeight")!.detail;
    expect(detail).toMatch(/12.5 to 19 mm above the groove floor/);
    for (const h of evaluate(make())) expect(h.detail, h.id).not.toMatch(/above the track/);
  });
  it("shows how uncertain the magnet height is", () => {
    const hint = get(make(), "standard:couplerHeight");
    expect(hint).toMatchObject({ severity: "match", confidence: "medium-low", value: 13 });
    expect(hint?.detail).toMatch(/measure/i);
    expect(hint?.title).toMatch(/best estimate/);
  });
  it("warns when a magnet is only pressed or glued in", () => {
    expect(severity("magnet-safety")).toBe("ok");
    expect(severity("magnet-safety", {}, { coupler: "magnet-press" })).toBe("warn");
    expect(get(make(), "magnet-safety")?.detail).toMatch(/15 times/);
  });
  it("recognises common magnet sizes", () => {
    expect(severity("magnet-stock")).toBe("match");
    expect(severity("magnet-stock", { magnetDiameter: 9 })).toBe("ok");
  });
});

describe("size", () => {
  it("grades the overall height including chimney or pantograph", () => {
    expect(get(createSpec("electric"), "height")).toMatchObject({ severity: "match", value: 49 });
    expect(get(createSpec("electric", undefined, { params: { pantographHeight: 8 } }), "height")).toMatchObject({ severity: "warn", fix: { param: "pantographHeight", value: 6 } });
    expect(get(createSpec("electric", undefined, { params: { pantographHeight: 14 } }), "height")?.severity).toBe("bad");
  });
  it("grades the width", () => {
    expect(severity("width")).toBe("match");
    expect(severity("width", { bodyWidth: 38 })).toBe("ok");
    expect(severity("width", { bodyWidth: 42 })).toBe("warn");
    expect(severity("width", { bodyWidth: 47 })).toBe("bad");
  });
  it("never judges length by track multiples, and says there is no evidence", () => {
    for (const bodyLength of [55, 70, 88, 100, 150]) {
      const hint = get(make({ bodyLength, wheelbase: 30, doorWidth: 10 }), "length-track");
      expect(hint?.severity).toBe("ok");
      expect(hint?.detail).toMatch(/no evidence/i);
      expect(hint?.fix).toBeUndefined();
    }
  });
});

describe("ticks and snapping", () => {
  it("lists angles and labels 45 as the curve unit", () => {
    const ticks = paramTicks("hopper", "hopperAngle");
    expect(ticks.map((t) => t.value)).toEqual([30, 45, 60, 75]);
    expect(ticks.find((t) => t.value === 45)?.label).toMatch(/curve/i);
    expect(paramTicks("steam", "chimneyFlareAngle").map((t) => t.value)).toEqual([15, 30, 45]);
  });
  it("keeps ticks inside the slider, sorted and unique", () => {
    for (const id of ARCHETYPE_IDS)
      for (const d of CATALOG[id].params) {
        const values = paramTicks(id, d.key).map((t) => t.value);
        expect(values).toEqual([...new Set(values)].sort((a, b) => a - b));
        for (const v of values) expect(v >= d.min && v <= d.max, `${id}.${d.key}`).toBe(true);
      }
  });
  it("puts length ticks on the overall length, couplers included", () => {
    expect(paramTicks("steam", "bodyLength").some((t) => t.value === 71 && t.snap)).toBe(true);
    const longCouplers = createSpec("steam", undefined, { params: { couplerProtrusion: 12 } });
    expect(paramTicks("steam", "bodyLength", longCouplers).some((t) => t.value === 67)).toBe(true);
  });
  it("snaps softly, not from far away, never to informational ticks, and can be disabled", () => {
    expect(snap("steam", "wheelDiameter", 20.3)).toMatchObject({ value: 20.4, tick: { value: 20.4 } });
    expect(snap("steam", "wheelDiameter", 21.3)).toEqual({ value: 21.3, tick: null });
    expect(snap("steam", "wheelDiameter", 20.3, { disabled: true })).toEqual({ value: 20.3, tick: null });
    expect(snap("steam", "bodyLength", 88.5)).toEqual({ value: 88.5, tick: null });
    expect(snap("hopper", "hopperAngle", 44).value).toBe(45);
  });
  it("rejects unknown parameters", () => {
    expect(() => paramTicks("steam", "nope")).toThrow(/nope/);
    expect(() => snap("steam", "tankDiameter", 3)).toThrow(/tankDiameter/);
  });
});

it("paramSeverity returns the worst hint of a parameter", () => {
  const hints = evaluate(make({ wheelbase: 40, wheelWidth: 4 }));
  expect(paramSeverity(hints, "wheelbase")).toBe<Severity>("warn");
  expect(paramSeverity(hints, "roofRadius")).toBeNull();
});

it("measure derives the sizes other modules need", () => {
  expect(measure(make())).toMatchObject({ axleHeight: 10.2, totalLength: 90, overallHeight: 47.5, runningBore: 3.4, magnetPocketDiameter: 10.4, couplerHousingDiameter: 12.8 });
  expect(measure(make({}, { coupler: "none" })).totalLength).toBe(70);
});

describe("a coupled train", () => {
  const train = (...vehicles: TrainSpec[]): ConsistSpec => ({ version: 1, name: "Test", vehicles });
  const find = (t: ConsistSpec, id: string) => evaluateConsist(t).hints.find((h) => h.id === id);

  it("adds up the length with magnet faces touching", () => {
    const report = evaluateConsist(train(createSpec("steam"), createSpec("tender"), createSpec("boxcar")));
    expect(report.totalLength).toBe(91 + 80 + 90);
    expect(report.hints.every((h) => h.severity !== "warn" && h.severity !== "bad")).toBe(true);
    expect(find(train(createSpec("steam")), "train-straights")?.detail).toMatch(/216/);
  });
  it("compares neighbouring coupler heights", () => {
    const at = (couplerHeight: number) => createSpec("boxcar", undefined, { params: { couplerHeight } });
    expect(find(train(at(13), at(13)), "coupling-height:0")?.severity).toBe("match");
    expect(find(train(at(13), at(14.5)), "coupling-height:0")?.severity).toBe("ok");
    expect(find(train(at(13), at(15.5)), "coupling-height:0")).toMatchObject({ severity: "warn", vehicles: [0, 1], fix: { vehicle: 1, param: "couplerHeight", value: 13 } });
    expect(find(train(at(10), at(16)), "coupling-height:0")?.severity).toBe("bad");
  });
  it("reports vehicles that cannot couple, but not a plain front or rear end", () => {
    const plain = createSpec("boxcar", undefined, { options: { coupler: "none" } });
    expect(find(train(createSpec("steam"), plain), "coupling-missing:0")?.severity).toBe("bad");
    expect(find(train(plain), "coupling-missing:0")).toBeUndefined();
  });
  it("finds collisions between different vehicles in the small curve", () => {
    const short = createSpec("boxcar", undefined, { params: { couplerProtrusion: 4.5, cornerRadius: 0, bodyWidth: 40 } });
    expect(find(train(short, short), "coupled-gap:0")?.severity).toBe("bad");
    expect(find(train(createSpec("steam"), createSpec("tender")), "coupled-gap:0")?.severity).toBe("ok");
  });
  it("warns when the train is longer than the small circle", () => {
    expect(find(train(...Array.from({ length: 7 }, () => createSpec("boxcar"))), "train-loop")?.severity).toBe("ok");
    expect(find(train(...Array.from({ length: 8 }, () => createSpec("boxcar"))), "train-loop")?.severity).toBe("warn");
  });
  it("reminds about polarity", () => expect(find(train(createSpec("steam"), createSpec("tender")), "polarity")?.detail).toMatch(/opposite/i));
});
