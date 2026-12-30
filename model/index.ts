/** Turns a validated PieceSpec into a SolidCraft command script. Pure: no files, no processes. */
import { CATALOG, type ArchetypeId, type ParamDef } from "../shared/catalog.ts";
import { validateSpec, type PieceSpec } from "../shared/spec.ts";
import { Builder } from "./builder.ts";
import { buffer, plug, ramp, roadcrossing, support } from "./kinds/extras.ts";
import { crossing, curved, double, sbend, splitter, straight, switched, wye } from "./kinds/track.ts";
import type { BuildPlan } from "./types.ts";

export type * from "./types.ts";

const MODELS: Record<ArchetypeId, (b: Builder, spec: PieceSpec) => void> = {
  straight, gauge: straight, curve: curved, sbend, switch: switched, wye, crossing, splitter, double, ramp, support, buffer, roadcrossing, plug,
};

/** The spec must have passed validateSpec. */
export function buildCommands(spec: PieceSpec, trial = false): BuildPlan {
  const type = CATALOG[spec.archetype];
  const b = new Builder(type.colors, spec.colors, trial);
  for (const def of type.params) b.drive(def, spec.params[def.key]!);
  MODELS[spec.archetype](b, spec);
  return b.finish();
}

/**
 * The plan for a file that people edit by hand. The comment of each parameter says which values this very file can take, with
 * the others as they are: features cannot appear or go by a change of numbers alone, so beyond that the app must build anew.
 * Slower than `buildCommands`, because it tries the values out.
 */
export function buildFile(spec: PieceSpec): BuildPlan {
  const plan = buildCommands(spec);
  const defs = new Map(CATALOG[spec.archetype].params.map((d) => [d.key, d]));
  const commands = plan.commands.map((c) => {
    const def = c.command === "parameters.add" ? defs.get(String(c.params["name"])) : undefined;
    if (!def) return c;
    const [low, high] = fileRange(spec, plan.structureKey, def);
    const takes = low === high ? `only ${low}` : `${low} to ${high}`;
    return { ...c, params: { ...c.params, comment: `${def.label} (${def.unit}). This file takes ${takes} while the other values stay as they are. Other values need the app (${def.min} to ${def.max}). ${def.help}` } };
  });
  return { ...plan, commands };
}

/** The values around the present one for which the spec stays valid and keeps the same features. */
export function fileRange(spec: PieceSpec, structureKey: string, def: Pick<ParamDef, "key" | "min" | "max" | "step">): [number, number] {
  const now = spec.params[def.key]!;
  const fits = (value: number): boolean => {
    const other = { ...spec, params: { ...spec.params, [def.key]: value } };
    return validateSpec(other).ok && buildCommands(other, true).structureKey === structureKey;
  };
  const reach = (direction: 1 | -1): number => {
    let last = now;
    const end = direction === 1 ? def.max : def.min;
    for (let i = 1; ; i++) {
      const next = Number((now + direction * i * def.step).toFixed(4));
      if ((end - next) * direction < -1e-9 || !fits(next)) return last;
      last = next;
    }
  };
  return [reach(-1), reach(1)];
}
