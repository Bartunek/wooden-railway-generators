import { expect, test } from "@playwright/test";
import { ARCHETYPE_IDS, CATALOG } from "../../shared/catalog.ts";
import { createSpec, validateSpec, type TrainSpec } from "../../shared/spec.ts";
import { readGlb } from "../../web/src/model3d/glb.ts";
import type { BuildResult } from "../../web/src/api/types.ts";

/** How far a point lies outside a rectangle with rounded corners, both around the middle. */
function outside(x: number, y: number, p: TrainSpec["params"]): number {
  const r = p.cornerRadius;
  const [dx, dy] = [Math.abs(x) - (p.bodyLength / 2 - r), Math.abs(y) - (p.bodyWidth / 2 - r)];
  return dx > 0 && dy > 0 ? Math.hypot(dx, dy) - r : Math.max(dx, dy) - r;
}

/** The type as it is, with the roundest corners that can be built, and with each option changed. */
function variants(id: (typeof ARCHETYPE_IDS)[number]): TrainSpec[] {
  const type = CATALOG[id];
  const round = [12, 10, 8, 6, 5].map((cornerRadius) => createSpec(id, undefined, { params: { cornerRadius } })).find((s) => validateSpec(s).ok);
  const own = type.options.filter((o) => !["Running gear", "Coupler"].includes(o.group));
  const changed = own.flatMap((o) => (o.type === "boolean" ? [!o.default] : o.type === "enum" ? o.values.map((v) => v.value).filter((v) => v !== o.default) : [o.max]).map((v) => createSpec(id, undefined, { params: { cornerRadius: round?.params.cornerRadius ?? 3 }, options: { [o.key]: v } })));
  return [createSpec(id), ...(round ? [round] : []), ...changed].filter((s) => validateSpec(s).ok);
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
      let [worst, where] = [-Infinity, ""];
      for (const mesh of readGlb(new Uint8Array(glb).buffer)) {
        const role = build.parts.find((p) => p.bodies.includes(mesh.name))!.role;
        if (role === "wheel" || role === "axle" || role === "magnet" || role === "screw" || /plug/i.test(mesh.name)) continue;
        for (let i = 0; i < mesh.positions.length; i += 3) {
          const [x, y] = [mesh.positions[i]!, mesh.positions[i + 1]!];
          // The couplers are the only part of the chassis past the ends.
          if (mesh.name === "Chassis" && Math.abs(x) > half + 0.01 && Math.abs(y) < spec.params.chassisWidth / 2) continue;
          const d = outside(x, y, spec.params);
          if (d > worst) [worst, where] = [d, `${mesh.name} at ${x.toFixed(2)}, ${y.toFixed(2)}`];
        }
      }
      return worst > 0.05 ? `${JSON.stringify(spec.options)} r=${spec.params.cornerRadius}: ${where} is ${worst.toFixed(2)} mm outside` : null;
    }));
    expect(found.filter((f) => f !== null)).toEqual([]);
  });
