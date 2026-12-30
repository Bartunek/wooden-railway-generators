import { expect, test } from "@playwright/test";
import { ARCHETYPE_IDS, CATALOG } from "../../shared/catalog.ts";
import { outlineCorners } from "../../shared/hints.ts";
import { createSpec, validateSpec, type TrainSpec } from "../../shared/spec.ts";
import { readGlb } from "../../web/src/model3d/glb.ts";
import type { BuildResult } from "../../web/src/api/types.ts";

/** Directions in which a neighbour can stand in a curve, from straight ahead to well past the smallest curve. */
const DIRECTIONS = Array.from({ length: 21 }, (_, i) => (i * 2 * Math.PI) / 180);

/** The type as it is, with the roundest corners that can be built, and with each option changed. */
function variants(id: (typeof ARCHETYPE_IDS)[number]): TrainSpec[] {
  const type = CATALOG[id];
  const round = [12, 10, 8, 6, 5].map((cornerRadius) => createSpec(id, undefined, { params: { cornerRadius } })).find((s) => validateSpec(s).ok);
  const own = type.options.filter((o) => !["Running gear", "Coupler"].includes(o.group));
  const changed = own.flatMap((o) => (o.type === "boolean" ? [!o.default] : o.type === "enum" ? o.values.map((v) => v.value).filter((v) => v !== o.default) : [o.max]).map((v) => createSpec(id, undefined, { params: { cornerRadius: round?.params.cornerRadius ?? 3 }, options: { [o.key]: v } })));
  // Loads, tanks and logs as long as the wagon, and the shortest cab, nose and tail.
  const extreme = type.params.flatMap((d) => (/^(load|tank|log)Length$/.test(d.key) ? [0, 2] : /^(cab|nose|tail)Length$|^endBulge$/.test(d.key) ? [70 - d.min] : []).map((less) => createSpec(id, undefined, { params: { cornerRadius: round?.params.cornerRadius ?? 3, [d.key]: Math.min(d.max, 70 - less), ...(d.key === "tankLength" ? { endBulge: 0 } : {}) } })));
  return [createSpec(id), ...(round ? [round] : []), ...changed, ...extreme].filter((s) => validateSpec(s).ok);
}

// The gap between coupled bodies in curves is worked out from this outline (halfJoint in shared/geometry.ts).
for (const id of ARCHETYPE_IDS)
  test(`nothing of a ${id} sticks out of the outline used for curves`, async ({ request }) => {
    test.setTimeout(240_000);
    const found = await Promise.all(variants(id).map(async (spec) => {
      const response = await request.post("/api/build", { data: { spec }, timeout: 200_000 });
      expect(response.ok(), await response.text()).toBe(true);
      const build = (await response.json()) as BuildResult;
      const glb = await (await request.get(build.glb)).body();
      const half = spec.params.bodyLength / 2;
      const reach = DIRECTIONS.map((t) => Math.max(...outlineCorners(spec).map((c) => c.x * Math.cos(t) + c.y * Math.sin(t) + c.r)));
      let [worst, where] = [-Infinity, ""];
      for (const mesh of readGlb(new Uint8Array(glb).buffer)) {
        const role = build.parts.find((p) => p.bodies.includes(mesh.name))!.role;
        if (role === "wheel" || role === "axle" || role === "magnet" || role === "screw" || /plug/i.test(mesh.name)) continue;
        for (let i = 0; i < mesh.positions.length; i += 3) {
          const [x, y] = [Math.abs(mesh.positions[i]!), Math.abs(mesh.positions[i + 1]!)];
          // The couplers are the only part of the chassis past the ends.
          if (mesh.name === "Chassis" && x > half + 0.01 && y < spec.params.chassisWidth / 2) continue;
          for (const [k, t] of DIRECTIONS.entries()) {
            const d = x * Math.cos(t) + y * Math.sin(t) - reach[k]!;
            if (d > worst) [worst, where] = [d, `${mesh.name} at ${x.toFixed(2)}, ${y.toFixed(2)}`];
          }
        }
      }
      const { cornerRadius, ...rest } = spec.params;
      return worst > 0.05 ? `r=${cornerRadius} ${JSON.stringify(spec.options)} ${JSON.stringify(Object.fromEntries(Object.entries(rest).filter(([k]) => /Length|Bulge/.test(k))))}: ${where} is ${worst.toFixed(2)} mm outside` : null;
    }));
    expect(found.filter((f) => f !== null)).toEqual([]);
  });
