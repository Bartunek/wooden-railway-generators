import { describe, expect, it } from "vitest";
import { evaluate } from "../../model/expr.ts";
import { buildCommands } from "../../model/index.ts";
import { ARCHETYPE_IDS, CATALOG } from "../../shared/catalog.ts";
import { createSpec, validateSpec, type PieceSpec } from "../../shared/spec.ts";
import { whyUnused } from "../src/state/unused.ts";

/** Every number that reaches a step of the model, with all expressions worked out. */
function shape(spec: PieceSpec): string {
  const scope = new Map<string, number>();
  const work = (x: unknown, key = ""): unknown => {
    if (typeof x === "number") return x.toFixed(4);
    if (typeof x === "string") {
      if (key === "name" || key === "body" || key === "body_name") return x;
      try {
        return evaluate(x, scope).toFixed(4);
      } catch {
        return x;
      }
    }
    if (Array.isArray(x)) return x.map((v) => work(v));
    return x && typeof x === "object" ? Object.entries(x).map(([k, v]) => [k, work(v, k)]) : x;
  };
  const steps: unknown[] = [];
  for (const { command, params } of buildCommands(spec).commands) {
    if (command === "parameters.add") scope.set(String(params["name"]), evaluate(String(params["expression"]), scope));
    else if (command !== "body.print_face") steps.push([command, work(params)]);
  }
  return JSON.stringify(steps);
}

describe.each(ARCHETYPE_IDS)("sliders of a %s", (id) => {
  const type = CATALOG[id];
  it("change the model, or say why they do not", () => {
    const dead = new Set<string>();
    const wronglyOff = new Set<string>();
    // Every option on the first preset, and the other presets as they are.
    const kinds = type.presets.flatMap((preset, i) => [{}, ...(i > 0 ? [] : type.options).flatMap((o) => (o.type === "boolean" ? [true, false] : o.type === "enum" ? o.values.map((v) => v.value) : [o.min, Math.min(o.min + 1, o.max), o.max]).map((v) => ({ [o.key]: v })))].map((options) => ({ preset, options })));
    for (const { preset, options } of kinds) {
      const spec = createSpec(id, preset.id, { options });
      if (!validateSpec(spec).ok) continue;
      const base = shape(spec);
      for (const d of type.params) {
        const now = spec.params[d.key]!;
        let tried = 0;
        const alive = [now - d.step, now + d.step, (d.min + now) / 2, (d.max + now) / 2, d.min, d.max].some((value) => {
          const changed = { ...spec, params: { ...spec.params, [d.key]: value } } as PieceSpec;
          if (value === now || !validateSpec(changed).ok) return false;
          tried++;
          return shape(changed) !== base;
        });
        const reason = whyUnused(spec, d.key);
        const where = `${d.key} with ${JSON.stringify(options)} on ${preset.id}`;
        if (tried > 0 && !alive && !reason) dead.add(where);
        if (alive && reason) wronglyOff.add(where);
      }
    }
    expect([...dead]).toEqual([]);
    expect([...wronglyOff]).toEqual([]);
  }, 60_000);
});

describe("options without effect", () => {
  it("are off as well", () => {
    expect(whyUnused(createSpec("steam"), "spokeCount")).toMatch(/spoked/);
    expect(whyUnused(createSpec("electric", undefined, { options: { pantographs: 0 } }), "pantographState")).toMatch(/no pantograph/);
  });
});
