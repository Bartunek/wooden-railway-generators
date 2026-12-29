import { describe, expect, it } from "vitest";
import { ARCHETYPE_IDS, CATALOG } from "../../shared/catalog.ts";
import { createSpec } from "../../shared/spec.ts";
import { evaluate } from "../../model/expr.ts";
import { buildCommands, isModelled, NotModelledError } from "../../model/index.ts";
import { extremes, randomSpec, seeded } from "./helpers.ts";

const modelled = ARCHETYPE_IDS.filter(isModelled);

describe("expressions", () => {
  const scope = new Map([["a", 5], ["angle", Math.PI / 6]]);
  it.each([
    ["1 + 2 * 3", 7], ["-(a) - 2", -7], ["-1*(a - 2 mm)", -3], ["2 * a^2", 50], ["a / 2 / 5", 0.5], ["sqrt(a^2 - 3^2)", 4],
    ["tan(45 deg)", 1], ["sin(angle)", 0.5], ["min(a, 3 mm)", 3], ["if(ge(a, 5 mm), 1, 2)", 1], ["max(0 mm * 1 mm, -4)", 0], ["floor(a / 2 mm)", 2],
  ])("%s", (text, value) => expect(evaluate(text, scope)).toBeCloseTo(value, 9));
  it.each(["", "a +", "b", "(a", "a a", "1 / 0", "sqrt(0 - 1)", "a; a", "constructor"])("refuses %j", (text) => expect(() => evaluate(text, scope)).toThrow("Bad expression"));
});

describe("plans", () => {
  it.each(ARCHETYPE_IDS.filter((id) => !isModelled(id)))("%s says that it is not modelled yet", (id) => {
    expect(() => buildCommands(createSpec(id))).toThrow(NotModelledError);
  });

  describe.each(modelled)("%s", (id) => {
    const type = CATALOG[id];
    const specs = [...type.presets.map((p) => createSpec(id, p.id)), ...extremes(id).cases.map((c) => c.spec), randomSpec(id, seeded(1))];
    const plans = specs.map((spec) => ({ spec, plan: buildCommands(spec) }));

    it("uses every parameter of the catalog in a formula", () => {
      // Taken together: some parameters only matter with certain options.
      const formulas = plans.map(({ plan }) => JSON.stringify(plan.commands.map((c) => (c.command === "parameters.add" ? c.params["expression"] : c.params)))).join();
      for (const { key } of type.params) expect(formulas, key).toMatch(new RegExp(`\\b${key}\\b`));
    });
    it("lets every option change the model", () => {
      const all = plans.map(({ plan, spec }) => ({ spec, key: plan.structureKey }));
      for (const { key } of type.options) {
        const values = new Map<unknown, Set<string>>();
        for (const { spec, key: structure } of all) values.set(spec.options[key], (values.get(spec.options[key]) ?? new Set()).add(structure));
        expect(values.size, key).toBeGreaterThan(1);
      }
    });
    it("describes every part", () => {
      for (const { plan, spec } of plans)
        for (const part of plan.parts) {
          expect(part.bodies[0]).toBe(part.body);
          expect(part.quantity).toBe(part.bodies.length);
          expect(part.printable).toBe(!part.purchased);
          expect(part.printable ? part.print : part.purchase).toBeTruthy();
          expect(spec.colors).toHaveProperty(part.slot);
        }
    });
    it("marks the places that must not be reshaped", () => {
      const kinds = new Set(plans[0]!.plan.parts.flatMap((p) => p.functionalZones.map((z) => z.kind)));
      for (const kind of ["axle-bore", "wheel-bore", "wheel-tread", "magnet-pocket", "screw-hole", "dowel-socket"]) expect(kinds).toContain(kind);
    });
    it("gives the same plan for the same spec", () => {
      expect(buildCommands(specs[0]!)).toEqual(plans[0]!.plan);
    });
  });
});
