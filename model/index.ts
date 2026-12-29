/** Turns a validated TrainSpec into a SolidCraft command script. Pure: no files, no processes. */
import { CATALOG, type ArchetypeId } from "../shared/catalog.ts";
import type { TrainSpec } from "../shared/spec.ts";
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
