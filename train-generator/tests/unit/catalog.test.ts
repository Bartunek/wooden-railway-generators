import { describe, expect, it } from "vitest";
import { ALL_PRESETS, ARCHETYPE_IDS, CATALOG, KIT_OPTIONS, KIT_PARAMS, isArchetypeId } from "../../shared/catalog.ts";
import { createSpec, specFromPreset, validateSpec } from "../../shared/spec.ts";

describe.each(ARCHETYPE_IDS)("%s", (id) => {
  const type = CATALOG[id];

  it("has the shared kit, its own shape parameters and unique keys", () => {
    const params = type.params.map((d) => d.key);
    const options = type.options.map((d) => d.key);
    expect(params).toEqual(expect.arrayContaining(Object.keys(KIT_PARAMS)));
    expect(options).toEqual(expect.arrayContaining(Object.keys(KIT_OPTIONS)));
    expect(params.length).toBeGreaterThan(Object.keys(KIT_PARAMS).length);
    expect(new Set([...params, ...options]).size).toBe(params.length + options.length);
  });

  it("has well formed definitions", () => {
    for (const d of type.params) {
      expect(d.key).toMatch(/^[a-z][A-Za-z]*$/);
      expect(d.min, d.key).toBeLessThan(d.max);
      expect(d.step, d.key).toBeGreaterThan(0);
      expect(d.default, d.key).toBeGreaterThanOrEqual(d.min);
      expect(d.default, d.key).toBeLessThanOrEqual(d.max);
      expect(d.help.length, d.key).toBeGreaterThan(10);
    }
    for (const d of type.options) {
      if (d.type === "enum") expect(d.values.map((v) => v.value)).toContain(d.default);
      if (d.type === "integer") expect(d.default >= d.min && d.default <= d.max).toBe(true);
    }
    for (const c of type.colors) expect(c.default).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("has at least two presets", () => expect(type.presets.length).toBeGreaterThanOrEqual(2));

  it("puts its first preset on the defaults", () => {
    const spec = createSpec(id);
    for (const d of type.params) expect(spec.params[d.key], d.key).toBe(d.default);
  });

  it("rejects or accepts every single-parameter extreme without throwing, and explains rejections", () => {
    for (const d of type.params)
      for (const value of [d.min, d.max]) {
        const result = validateSpec(createSpec(id, undefined, { params: { [d.key]: value } }));
        if (!result.ok) for (const e of result.errors) {
          expect(e.code).toBe("geometry");
          expect(e.message).not.toMatch(/NaN|Infinity|undefined/);
          const [group, key] = e.path.split(".");
          const keys = (group === "params" ? type.params : type.options).map((x) => x.key);
          expect(keys, e.path).toContain(key);
        }
      }
  });
});

describe("presets", () => {
  it("covers 14 archetypes with unique ids and names", () => {
    expect(ARCHETYPE_IDS).toHaveLength(14);
    expect(new Set(ALL_PRESETS.map((p) => p.preset.id)).size).toBe(ALL_PRESETS.length);
    expect(new Set(ALL_PRESETS.map((p) => p.preset.name)).size).toBe(ALL_PRESETS.length);
  });
  it.each(ALL_PRESETS.map((p) => p.preset.id))("%s validates", (id) => {
    expect(validateSpec(specFromPreset(id))).toEqual({ ok: true, value: specFromPreset(id) });
  });
  it("does not use brand names", () => {
    expect(JSON.stringify(ALL_PRESETS)).not.toMatch(/brio|thomas|ikea/i);
  });
});

it("does not mistake object members for archetypes", () => {
  for (const id of ["constructor", "__proto__", "toString", "", 3, null]) expect(isArchetypeId(id)).toBe(false);
});
