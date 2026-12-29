import { describe, expect, it } from "vitest";
import { buildCommands } from "../../model/index.ts";
import { CATALOG } from "../../shared/catalog.ts";
import { createSpec, validateSpec } from "../../shared/spec.ts";
import { whyUnused } from "../src/state/unused.ts";

/** Everything the model does, apart from the plain value of this one parameter. */
const shape = (spec: Parameters<typeof buildCommands>[0], key: string) =>
  JSON.stringify(buildCommands(spec).commands.filter((c) => !(c.command === "parameters.add" && (c.params as { name?: string }).name === key)));

describe("unused settings", () => {
  const cases = Object.values(CATALOG).flatMap((type) =>
    type.options.flatMap((option) => {
      const values = option.type === "boolean" ? [true, false] : option.type === "enum" ? option.values.map((v) => v.value) : [option.min, option.max];
      return values.flatMap((value) => {
        const spec = createSpec(type.id, undefined, { options: { [option.key]: value } });
        return validateSpec(spec).ok ? [...type.params, ...type.options].filter((d) => whyUnused(spec, d.key) !== null).map((d) => ({ name: `${type.id}, ${option.key} ${String(value)}: ${d.key}`, spec, key: d.key })) : [];
      });
    }));

  it("covers several kinds", () => expect(new Set(cases.map((c) => c.key)).size).toBeGreaterThan(14));

  it("really do nothing: no step of the model speaks of them", () => {
    const wrong: string[] = [];
    for (const c of cases) {
      const text = shape(c.spec, c.key);
      if (new RegExp(`\\b${c.key}\\b`).test(text)) wrong.push(c.name);
    }
    expect([...new Set(wrong)]).toEqual([]);
  });
});
