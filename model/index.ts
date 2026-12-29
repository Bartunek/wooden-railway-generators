/** Turns a validated TrainSpec into a SolidCraft command script. Pure: no files, no processes. */
import { CATALOG, type ArchetypeId, type ParamDef } from "../shared/catalog.ts";
import { validateSpec, type TrainSpec } from "../shared/spec.ts";
import { boxcar } from "./archetypes/boxcar.ts";
import { coach } from "./archetypes/coach.ts";
import { diesel } from "./archetypes/diesel.ts";
import { electric } from "./archetypes/electric.ts";
import { flat } from "./archetypes/flat.ts";
import { gondola } from "./archetypes/gondola.ts";
import { hopper } from "./archetypes/hopper.ts";
import { log } from "./archetypes/log.ts";
import { shunter } from "./archetypes/shunter.ts";
import { steam } from "./archetypes/steam.ts";
import { streamliner } from "./archetypes/streamliner.ts";
import { tanker } from "./archetypes/tanker.ts";
import { tender } from "./archetypes/tender.ts";
import { tram } from "./archetypes/tram.ts";
import { Builder } from "./builder.ts";
import { chassis, chassisParams } from "./kit/chassis.ts";
import { declareDowels, hardwareParams } from "./kit/hardware.ts";
import { axles, wheelParams, wheels } from "./kit/wheels.ts";
import type { BuildPlan } from "./types.ts";

export type * from "./types.ts";

/** Builds everything above the chassis and declares its parts, the chassis included. */
export type ArchetypeModel = (b: Builder, spec: TrainSpec) => void;

const MODELS: Partial<Record<ArchetypeId, ArchetypeModel>> = { steam, shunter, diesel, electric, streamliner, tram, tender, flat, gondola, boxcar, tanker, hopper, coach, log };

export class NotModelledError extends Error {
  override name = "NotModelledError";
}

export const isModelled = (id: ArchetypeId): boolean => MODELS[id] !== undefined;

/** The spec must have passed validateSpec. */
export function buildCommands(spec: TrainSpec): BuildPlan {
  const type = CATALOG[spec.archetype];
  const model = MODELS[spec.archetype];
  if (!model) throw new NotModelledError(`${type.label} is not modelled yet`);
  const b = new Builder(type.colors, spec.colors);
  for (const def of type.params) b.drive(def, spec.params[def.key]!);
  hardwareParams(b);
  wheelParams(b, spec);
  chassisParams(b, spec);
  chassis(b, spec);
  wheels(b, spec);
  axles(b, spec);
  model(b, spec);
  declareDowels(b);
  return b.finish();
}

/**
 * The plan for a file that people edit by hand. The comment of each parameter says which values this very file can take, with
 * the others as they are: features cannot appear or go by a change of numbers alone, so beyond that the app must build anew.
 * Slower than `buildCommands`, because it tries the values out.
 */
export function buildFile(spec: TrainSpec): BuildPlan {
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
export function fileRange(spec: TrainSpec, structureKey: string, def: Pick<ParamDef, "key" | "min" | "max" | "step">): [number, number] {
  const now = spec.params[def.key]!;
  const fits = (value: number): boolean => {
    const other = { ...spec, params: { ...spec.params, [def.key]: value } };
    return validateSpec(other).ok && buildCommands(other).structureKey === structureKey;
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
