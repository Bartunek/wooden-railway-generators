import { describe, expect, it } from "vitest";
import { CATALOG } from "../../shared/catalog.ts";
import { MAX_VEHICLES, serializeConsist, specFromPreset, validateConsist, validateSpec, type ConsistSpec, type TrainSpec } from "../../shared/spec.ts";
import { bringIntoRange, outOfRange, parseDraft } from "../src/state/draft.ts";
import { check, nearestValid } from "../src/state/fit.ts";

const fern = specFromPreset("steam-fern");
const bad: TrainSpec = { ...fern, params: { ...fern.params, wheelDiameter: 24 } };
const train = (...vehicles: unknown[]) => ({ version: 1, name: "T", vehicles }) as ConsistSpec;
const message = (input: unknown) => { const r = parseDraft(JSON.stringify(input)); return r.ok ? "accepted" : r.errors.map((e) => e.message).join(" "); };

describe("drafts", () => {
  it("keep impossible values and empty names, which the strict reader refuses", () => {
    const draft = { ...train(bad, { ...fern, name: "" }, fern), name: "" };
    const text = serializeConsist(draft);
    expect(validateConsist(draft).ok).toBe(false);
    const read = parseDraft(text);
    expect(read).toEqual({ ok: true, value: draft, changes: [] });
    if (!read.ok) return;
    expect(read.value.vehicles.map((v) => check(v).verdict)).toEqual(["impossible", "fits", "fits"]);
    expect(check(read.value.vehicles[1]!)).toMatchObject({ unnamed: true, issues: [] });
  });
  it("read a file of one vehicle", () => expect(parseDraft(JSON.stringify(bad))).toMatchObject({ ok: true, value: { vehicles: [bad] } }));
  it("refuse everything that is broken or hostile", () => {
    expect(message(train({ ...fern, archetype: "constructor" }))).toMatch(/Unknown vehicle type/);
    expect(message(train({ ...fern, params: [] }))).toMatch(/must be an object/);
    expect(message(train({ ...fern, params: { ...fern.params, wheelbase: null } }))).toMatch(/must be a number/);
    expect(message(train({ ...bad, name: "a\u0000b" }))).toMatch(/cannot be shown/);
    expect(message(train({ ...bad, name: " ".repeat(500) }))).toMatch(/name/i);
    expect(message(train(...Array.from({ length: MAX_VEHICLES + 1 }, () => fern)))).toMatch(/1 to 20/);
    expect(message(train())).toMatch(/1 to 20/);
    expect(message({ version: 2, name: "T", vehicles: [fern] })).toMatch(/version/);
    expect(message(train({ ...fern, colors: { ...fern.colors, roof: "url(x)" } }))).toMatch(/colour/);
    expect(message(null)).toMatch(/object/);
    expect(parseDraft('{"version":1,"name":"x","vehicles":[],"__proto__":{"a":1}}').ok).toBe(false);
    expect(parseDraft(`${JSON.stringify(train(bad)).slice(0, -1)},"__proto__":{}}`).ok).toBe(false);
    expect(parseDraft("{nope").ok).toBe(false);
    expect(parseDraft(`"${"x".repeat(600_000)}"`)).toMatchObject({ ok: false, errors: [{ code: "size" }] });
  });
  it("find a broken vehicle behind many impossible ones", () => {
    expect(message(train(...Array.from({ length: 19 }, () => bad), { ...bad, params: { ...bad.params, wheelbase: "x" } }))).toMatch(/stored as text/);
  });
  it("keep values that are out of range now, and can bring them back into it", () => {
    const old = { ...fern, params: { ...fern.params, edgeRadius: 3 }, options: { ...fern.options, domes: 9 } } as TrainSpec;
    const read = parseDraft(serializeConsist(train(old)));
    expect(read).toEqual({ ok: true, value: train(old), changes: [] });
    expect(check(old).verdict).toBe("impossible");
    const max = CATALOG.steam.params.find((d) => d.key === "edgeRadius")!.max;
    expect(outOfRange(old).map((o) => [o.path, o.value, o.to])).toEqual([["params.edgeRadius", 3, max], ["options.domes", 9, 3]]);
    expect(outOfRange(bringIntoRange(old))).toEqual([]);
    expect(nearestValid(old, "params.edgeRadius")).toEqual({ path: "params.edgeRadius", value: max });
  });
  it("cope with settings that came, went or changed since", () => {
    const { wheelbase: _gone, ...params } = fern.params as Record<string, number>;
    const { domes: _domes, ...options } = fern.options as Record<string, unknown>;
    const { roof: _roof, ...colors } = fern.colors;
    const read = parseDraft(JSON.stringify({ ...train({ ...fern, extra: 1, params: { ...params, oldSize: 5 }, options: { ...options, chimneyStyle: "square", oldOption: true }, colors: { ...colors, oldSlot: "#000000" } }), more: {} }));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(validateSpec(read.value.vehicles[0]).ok).toBe(true);
    expect(read.value.vehicles[0]!.params.wheelbase).toBe(CATALOG.steam.params.find((d) => d.key === "wheelbase")!.default);
    const said = read.changes.join(" ");
    for (const word of ["extra", "oldSize", "oldOption", "oldSlot", "more", "Wheelbase was missing", "Domes was missing", "square", "roof was missing"]) expect(said).toContain(word);
  });
  it("cope with every single key missing, for every type", () => {
    for (const type of Object.values(CATALOG)) {
      const spec = specFromPreset(type.presets[0]!.id);
      for (const group of ["params", "options", "colors"] as const)
        for (const key of Object.keys(spec[group])) {
          const less = structuredClone(spec);
          delete (less[group] as Record<string, unknown>)[key];
          const read = parseDraft(JSON.stringify(train(less)));
          expect(read.ok && read.changes.length, `${type.id} ${group}.${key}`).toBe(1);
        }
    }
  });
  it("say that a number is stored as text", () => {
    expect(message(train({ ...fern, params: { ...fern.params, wheelbase: "34" } }))).toBe("Wheelbase is stored as text, not as a number. Remove the quotes around it.");
  });
});
