import { describe, expect, it } from "vitest";
import { MAX_VEHICLES, parseConsist, serializeConsist, specFromPreset, type ConsistSpec, type TrainSpec } from "../../shared/spec.ts";
import { parseDraft } from "../src/state/draft.ts";
import { check } from "../src/state/fit.ts";

const fern = specFromPreset("steam-fern");
const bad: TrainSpec = { ...fern, params: { ...fern.params, wheelDiameter: 24 } };
const train = (...vehicles: unknown[]) => ({ version: 1, name: "T", vehicles }) as ConsistSpec;
const message = (input: unknown) => { const r = parseDraft(JSON.stringify(input)); return r.ok ? "accepted" : r.errors.map((e) => e.message).join(" "); };

describe("drafts", () => {
  it("keep impossible values and empty names, which the strict reader refuses", () => {
    const draft = { ...train(bad, { ...fern, name: "" }, fern), name: "" };
    const text = serializeConsist(draft);
    expect(parseConsist(text).ok).toBe(false);
    const read = parseDraft(text);
    expect(read).toEqual({ ok: true, value: draft });
    if (!read.ok) return;
    expect(read.value.vehicles.map((v) => check(v).verdict)).toEqual(["impossible", "fits", "fits"]);
    expect(check(read.value.vehicles[1]!)).toMatchObject({ unnamed: true, issues: [] });
  });
  it("read a file of one vehicle", () => expect(parseDraft(JSON.stringify(bad))).toMatchObject({ ok: true, value: { vehicles: [bad] } }));
  it("refuse everything that is broken or hostile", () => {
    expect(message(train({ ...fern, extra: 1 }))).toMatch(/Unknown field/);
    expect(message({ ...train(fern), extra: 1 })).toMatch(/Unknown field/);
    expect(message(train({ ...bad, params: { ...bad.params, wheelbase: 1e9 } }))).toMatch(/between/);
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
    expect(message(train(...Array.from({ length: 19 }, () => bad), { ...bad, params: { ...bad.params, evil: 1 } }))).toMatch(/Unknown parameter/);
  });
  it("say that a number is stored as text", () => {
    expect(message(train({ ...fern, params: { ...fern.params, wheelbase: "34" } }))).toBe("Wheelbase is stored as text, not as a number. Remove the quotes around it.");
  });
});
