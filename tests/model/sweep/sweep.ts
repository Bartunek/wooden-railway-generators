import { expect, test } from "vitest";
import { buildCommands } from "../../../model/index.ts";
import { CATALOG, type ArchetypeId } from "../../../shared/catalog.ts";
import { measure } from "../../../shared/hints.ts";
import type { PieceSpec } from "../../../shared/spec.ts";
import { audit, extremes, make, randomSpec, seeded } from "../helpers.ts";

/** `SWEEP_RANDOM` sets how many random pieces of each kind are built. */
const RANDOM = Number(process.env["SWEEP_RANDOM"] ?? 12);

async function check(spec: PieceSpec): Promise<void> {
  const { bodies, meshes } = await make(spec);
  const parts = buildCommands(spec).parts;
  const why = JSON.stringify({ params: spec.params, options: spec.options });
  expect(bodies.length, why).toBe(parts.flatMap((p) => p.bodies).length);
  for (const b of bodies) expect(b.closed && b.volume > 0, `${b.name} ${why}`).toBe(true);
  const m = measure(spec);
  for (const k of [0, 1, 2] as const) expect(Math.max(...bodies.map((b) => b.max[k])), `most ${"XYZ"[k]} ${why}`).toBeCloseTo(m.max[k], 0);
  if (["support", "plug", "buffer", "roadcrossing"].includes(spec.archetype)) return;
  expect(audit(spec, meshes.get("Track")!, 200).wrong, why).toEqual([]);
}

export function sweep(archetype: ArchetypeId): void {
  const { cases, unreachable } = extremes(archetype);
  test(`${archetype}: every value of every slider can be reached`, () => expect(unreachable).toEqual([]));
  test.concurrent.each(cases)(`${archetype}: $name`, ({ spec }) => check(spec));
  const random = seeded(CATALOG[archetype].label.length * 97 + archetype.charCodeAt(0));
  test.concurrent.each(Array.from({ length: RANDOM }, (_, i) => ({ i, spec: randomSpec(archetype, random) })))(`${archetype}: random piece $i`, ({ spec }) => check(spec));
}
