import { describe, expect, it } from "vitest";
import { ALL_PRESETS, ARCHETYPE_IDS, CATALOG } from "../../shared/catalog.ts";
import { SOURCES } from "../../shared/compat.ts";
import { evaluate, evaluateConsist, evaluateIn, measure, paramSeverity, paramTicks, snap, type Hint, type Severity } from "../../shared/hints.ts";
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
  "flat-long-pipes": ["coupler-shift-small", "ramp-dip"],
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

describe("fixes", () => {
  it("do not trade one problem for another (found by the audit)", () => {
    const tender = createSpec("tender", undefined, { params: { wheelWidth: 2.7, gauge: 27.2, chassisWidth: 21.3, underbodyHeight: 6.8 } });
    expect(validateSpec(tender).ok).toBe(true);
    expect(evaluate(tender).filter((h) => h.fix?.param === "wheelWidth")).toEqual([]);
  });
  it("settle their hint, make nothing worse and stay valid, over many random designs", () => {
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const rank = (s?: Severity) => (s === "bad" ? 2 : s === "warn" ? 1 : 0);
    let [designs, fixes] = [0, 0];
    while (designs < 4000) {
      const id = ARCHETYPE_IDS[Math.floor(random() * ARCHETYPE_IDS.length)]!;
      const type = CATALOG[id];
      const params: Record<string, number> = {};
      for (let i = 1 + Math.floor(random() * 5); i > 0; i--) {
        // Half of the changes go to the running gear, where most rules are.
        const pool = random() < 0.5 ? type.params.filter((d) => d.group === "Running gear" || d.group === "Coupler") : type.params;
        const d = pool[Math.floor(random() * pool.length)]!;
        params[d.key] = Number((d.min + Math.round((random() * (d.max - d.min)) / d.step) * d.step).toFixed(4));
      }
      const spec = createSpec(id, undefined, { params, options: random() < 0.3 ? { assembly: random() < 0.5 ? "printed-axle" : "bought-wheels" } : random() < 0.3 ? { coupler: "magnet-press" } : {} });
      if (!validateSpec(spec).ok) continue;
      designs++;
      const before = evaluate(spec);
      for (const h of before) {
        if (!h.fix) continue;
        fixes++;
        const fixed = { ...spec, params: { ...spec.params, [h.fix.param]: h.fix.value } } as TrainSpec;
        const name = `${id} ${JSON.stringify(params)} ${h.id} ${JSON.stringify(h.fix)}`;
        expect(validateSpec(fixed).ok, name).toBe(true);
        const after = evaluate(fixed);
        expect(["ok", "match", undefined], name).toContain(after.find((x) => x.id === h.id)?.severity);
        expect(after.filter((x) => rank(x.severity) > rank(before.find((y) => y.id === x.id)?.severity)).map((x) => x.id), name).toEqual([]);
      }
    }
    expect(fixes).toBeGreaterThan(2000);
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
    expect(severity("printed-axle", { axleDiameter: 3.3 }, { assembly: "printed-axle" })).toBe("warn");
    expect(get(make({ axleDiameter: 4.4 }, { assembly: "printed-axle" }), "printed-axle")).toMatchObject({ severity: "near", fix: { param: "axleDiameter", value: 5 } });
    expect(severity("printed-axle", { axleDiameter: 5 }, { assembly: "printed-axle" })).toBe("ok");
    expect(severity("printed-axle")).toBeUndefined();
  });
});

describe("curves", () => {
  it("says on how many documented tracks the wheels clear, and never promises a fit", () => {
    const hint = get(make({ wheelbase: 34 }), "wheelbase-small")!;
    expect(hint).toMatchObject({ severity: "ok", badge: "Advice", title: expect.stringMatching(/on 2 of 4 documented tracks/) });
    expect(hint.detail).toMatch(/Clears: nominal track.*Too tight: BRIO as listed.*about 40 mm.*cautious.*your own track decides/s);
    expect(hint.sourceIds).toContain("ibash");
    expect(get(make({ wheelbase: 23, wheelWidth: 3 }), "wheelbase-small")).toMatchObject({ severity: "match", kind: "derived", title: expect.stringMatching(/all 4 documented tracks/) });
    expect(get(make({ wheelbase: 34 }), "wheelbase-large")).toMatchObject({ severity: "ok", title: expect.stringMatching(/all 4/) });
    expect(severity("wheelbase-small", { wheelbase: 40 })).toBe("ok");
    expect(severity("wheelbase-small", { wheelbase: 51, bodyLength: 80 })).toBe("ok");
    expect(severity("wheelbase-small", { wheelbase: 56, bodyLength: 90 })).toBe("bad");
    expect(severity("wheelbase-large", { wheelbase: 56, bodyLength: 90 })).toBe("ok");
    expect(severity("wheelbase-large", { wheelbase: 90, bodyLength: 120 })).toBe("bad");
  });
  it("sees a wrong gauge in curves", () => {
    const flat = createSpec("flat", undefined, { params: { gauge: 24.5, chassisWidth: 19 } });
    expect(get(flat, "wheelbase-small")).toMatchObject({ severity: "warn", detail: expect.stringMatching(/set the gauge to 25.5/) });
  });
  it("only advises a longer wheelbase while tread, edges and side play are kind to the groove", () => {
    expect(get(make({ wheelbase: 40, wheelWidth: 3.8 }), "wheelbase-small")).toMatchObject({ severity: "warn", fix: { param: "wheelWidth", value: 3.5 } });
    expect(get(make({ wheelbase: 40, wheelEdgeRadius: 0.2 }), "wheelbase-small")).toMatchObject({ severity: "warn", fix: { param: "wheelEdgeRadius", value: 0.8 } });
    expect(get(make({ wheelbase: 40, chassisWidth: 20.3 }), "wheelbase-small")).toMatchObject({ severity: "warn", fix: { param: "chassisWidth", value: 20 } });
  });
  it("gives the distance between the magnets, and says that it is not tested", () => {
    const loco = get(createSpec("steam"), "magnet-gap")!;
    expect(loco).toMatchObject({ option: "coupler", badge: "Not tested", title: "Magnets are 4.6 mm apart in small curves" });
    expect(loco.detail).toMatch(/48°.*2.5 mm in a large curve.*nobody has tested/s);
    expect(get(createSpec("steam", undefined, { options: { coupler: "magnet-press" } }), "magnet-gap")?.title).toMatch(/2.4 mm on straight track/);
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
    expect(badge("wheelbase-small")).toBe("Advice");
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

describe("ramps and joints", () => {
  it("advises when a coupler only brushes the foot of a ramp, and warns when it could lift the wheels out", () => {
    const usual = get(createSpec("steam"), "ramp-dip")!;
    expect(usual).toMatchObject({ severity: "ok", badge: "Advice", title: expect.stringMatching(/may brush/) });
    expect(usual.detail).toMatch(/calculation, not tested.*wheels stay in it.*coupler standing out only.*if your own wagons measure so/s);
    const long = get(specFromPreset("flat-long-pipes"), "ramp-dip")!;
    expect(long).toMatchObject({ severity: "warn", title: expect.stringMatching(/hits the foot/) });
    expect(long.detail).toMatch(/lift wheels out of the groove.*flat layouts/s);
  });
  it("says when a vehicle clears it", () => expect(get(createSpec("tender"), "ramp-dip")).toMatchObject({ severity: "ok", title: expect.stringMatching(/^Clears the foot/) }));
  it("names changes that really clear it", () => {
    for (const id of ["steam", "boxcar", "hopper"] as const) {
      const spec = createSpec(id);
      const { detail } = get(spec, "ramp-dip")!;
      const [wheelbase, out, height] = [/wheelbase of ([\d.]+)/, /out only ([\d.]+)/, /centre at ([\d.]+)/].map((r) => Number(r.exec(detail)?.[1]));
      for (const params of [{ wheelbase }, { couplerProtrusion: out }, { couplerHeight: height }]) {
        const value = Object.values(params)[0]!;
        if (Number.isNaN(value)) continue;
        expect(get({ ...spec, params: { ...spec.params, ...params } } as TrainSpec, "ramp-dip")!.value).toBeGreaterThanOrEqual(-0.01);
      }
      expect([wheelbase, out, height].some((v) => !Number.isNaN(v))).toBe(true);
    }
  });
  it("still finds a chassis that touches the crest", () => {
    expect(get(createSpec("flat", undefined, { params: { bodyLength: 140, wheelbase: 90, loadLength: 100 } }), "ramp-crest")?.severity).toBe("warn");
    expect(get(createSpec("flat"), "ramp-crest")?.severity).toBe("ok");
  });
  it("warns when the coupler hangs close to level track", () => {
    expect(get(createSpec("steam"), "track-clearance")?.severity).toBe("ok");
    expect(get(createSpec("steam", undefined, { params: { couplerHeight: 12, couplerWall: 2.4 } }), "track-clearance")).toMatchObject({ severity: "warn", fix: { param: "couplerHeight" } });
    expect(get(createSpec("steam", undefined, { params: { hubDiameter: 12 } }), "track-clearance")).toMatchObject({ severity: "warn", param: "hubDiameter", fix: { param: "hubDiameter" } });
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
  it("warns that a magnet plug needs its pin", () => {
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

describe("a height the user measured", () => {
  const known = (magnetHeight: number) => ({ magnetHeight });
  const height = (couplerHeight: number, measured: number) => {
    const spec = createSpec("steam", undefined, { params: { couplerHeight, deckHeight: 25, chimneyHeight: 5 } });
    expect(validateSpec(spec).ok).toBe(true);
    return { spec, hint: evaluate(spec, known(measured)).find((h) => h.id === "standard:couplerHeight")! };
  };
  it("is the reference, however far it is from the estimate", () => {
    for (const h of [10.5, 13.1, 17]) {
      const { spec, hint } = height(h, h);
      expect(hint).toMatchObject({ severity: "match", badge: "As you measured", title: expect.stringMatching(/as you measured/) });
      expect(evaluate(spec, known(h)).filter((x) => x.fix?.param === "couplerHeight")).toEqual([]);
      expect(paramTicks("steam", "couplerHeight", spec, known(h)).map((t) => t.value)).toEqual([h]);
      expect(snap("steam", "couplerHeight", h + 0.1, { spec, known: known(h) }).value).toBe(h);
    }
  });
  it("is what a fix leads to", () => {
    expect(height(13, 17).hint).toMatchObject({ severity: "warn", fix: { param: "couplerHeight", value: 17 } });
    expect(height(16.9, 17).hint).toMatchObject({ severity: "near", fix: { value: 17 } });
    expect(height(13, 17).hint.detail).toMatch(/you measured 17 mm.*For information/);
  });
  it("decides which of two vehicles is wrong", () => {
    const [low, high] = [height(13, 17).spec, height(17, 17).spec];
    const train = { version: 1 as const, name: "T", vehicles: [low, high] };
    expect(evaluateConsist(train, known(17)).hints.find((h) => h.id === "coupling-height:0")?.fix).toEqual({ vehicle: 0, param: "couplerHeight", value: 17 });
    expect(evaluateConsist(train).hints.find((h) => h.id === "coupling-height:0")?.fix).toMatchObject({ vehicle: 1 });
  });
});

describe("a coupled train", () => {
  it("never gets worse by a fix of one vehicle", () => {
    let seed = 11;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const rank = (s?: Severity) => (s === "bad" ? 2 : s === "warn" ? 1 : 0);
    const spec = (): TrainSpec => {
      for (;;) {
        const id = ARCHETYPE_IDS[Math.floor(random() * ARCHETYPE_IDS.length)]!;
        const pool = CATALOG[id].params.filter((d) => ["Size", "Running gear", "Coupler"].includes(d.group));
        const params: Record<string, number> = {};
        for (let i = 0; i < 4; i++) {
          const d = pool[Math.floor(random() * pool.length)]!;
          params[d.key] = Number((d.min + Math.round((random() * (d.max - d.min)) / d.step) * d.step).toFixed(4));
        }
        const s = createSpec(id, undefined, { params });
        if (validateSpec(s).ok) return s;
      }
    };
    const worse = (t: ConsistSpec, index: number, hints: Hint[]) => {
      const before = evaluateConsist(t).hints;
      return hints.filter((h) => {
        if (!h.fix) return false;
        const vehicles = t.vehicles.map((v, i) => (i === index ? ({ ...v, params: { ...v.params, [h.fix!.param]: h.fix!.value } } as TrainSpec) : v));
        return evaluateConsist({ ...t, vehicles }).hints.some((x) => rank(x.severity) > rank(before.find((y) => y.id === x.id)?.severity));
      }).map((h) => h.id);
    };
    let alone = 0;
    for (let n = 0; n < 400; n++) {
      const t: ConsistSpec = { version: 1, name: "T", vehicles: [spec(), spec(), spec()] };
      alone += worse(t, 1, evaluate(t.vehicles[1]!)).length;
      expect(worse(t, 1, evaluateIn(t, 1)), JSON.stringify(t.vehicles.map((v) => v.params))).toEqual([]);
    }
    // Looking at the vehicle alone is not enough, or this test would prove nothing.
    expect(alone).toBeGreaterThan(0);
  });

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
  it("does not offer to fix one coupling by breaking the next", () => {
    const at = (couplerHeight: number) => createSpec("boxcar", undefined, { params: { couplerHeight } });
    // Moving the middle one down to its first neighbour would part it from the second.
    const between = train(at(13), at(15.9), at(15.9));
    expect(find(between, "coupling-height:0")).toMatchObject({ severity: "warn" });
    expect(find(between, "coupling-height:0")?.fix).toBeUndefined();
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
