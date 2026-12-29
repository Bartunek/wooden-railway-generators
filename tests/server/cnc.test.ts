import { describe, expect, test } from "vitest";
import { rebuild } from "../../model/solidcraft.ts";
import { measure as sizes } from "../../shared/hints.ts";
import { readDrawing, type Drawing, type P2 } from "./drawing.ts";
import { run, sharedService, unzip, VEHICLES } from "./helpers.ts";

const service = await sharedService();

function box(d: Drawing, layers: string[]) {
  const points = [...d.loops, ...d.open].filter((l) => layers.includes(l.layer)).flatMap((l) => l.points);
  for (const c of d.circles.filter((c) => layers.includes(c.layer))) points.push([c.at[0] - c.r, c.at[1] - c.r], [c.at[0] + c.r, c.at[1] + c.r]);
  return { min: [0, 1].map((k) => Math.min(...points.map((p) => p[k]!))), max: [0, 1].map((k) => Math.max(...points.map((p) => p[k]!))) };
}
const net = (d: Drawing) => d.loops.filter((l) => ["OUTLINE", "HOLES", "PROFILE"].includes(l.layer)).reduce((s, l) => s + l.area, 0)
  + d.circles.reduce((s, c) => s + (c.layer === "OUTLINE" ? 1 : c.layer === "HOLES" ? -1 : 0) * Math.PI * c.r ** 2, 0);
const within = (p: P2, polygon: P2[]) => polygon.reduce((odd, [xi, yi], i) => { const [xj, yj] = polygon.at(i - 1)!; return yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi ? !odd : odd; }, false);
const near = (a: number, b: number, tolerance: number, what: string) => expect(Math.abs(a - b), `${what}: ${a} and ${b}`).toBeLessThanOrEqual(tolerance);
const slug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-");

describe.for(VEHICLES)("%s", ([, vehicle]) => {
  test("profiles have the size of the solids, in mm, and the area SolidCraft sees", async () => {
    const design = await service.design(vehicle);
    const file = await run(service, vehicle, "cnc-profiles");
    expect(file.warnings).toEqual([]);
    const files = unzip(file.data);
    const all = design.bodies;
    const subjects = [
      { name: "whole-vehicle", min: [0, 1, 2].map((a) => Math.min(...all.map((b) => b.min[a]!))), max: [0, 1, 2].map((a) => Math.max(...all.map((b) => b.max[a]!))) },
      ...design.plan.parts.filter((p) => p.printable).map((p) => ({ ...all.find((b) => b.name === p.body)!, name: slug(p.label) })),
    ];
    for (const s of subjects)
      for (const [view, [u, v]] of Object.entries({ side: [0, 2], top: [0, 1], front: [1, 2] } as const)) {
        const name = `${s.name}/${s.name}-${view}`;
        const d = readDrawing(files[`${name}.dxf`]!);
        expect(d.units, name).toBe("4");
        const { min, max } = box(d, ["OUTLINE"]);
        [[min[0], s.min[u]], [min[1], s.min[v]], [max[0], s.max[u]], [max[1], s.max[v]]].forEach(([a, b]) => near(a!, b!, 0.03, name));
        // The inner edges are drawn in the same place.
        const edges = box(d, ["EDGES"]);
        expect(edges.min[0]! >= min[0]! - 0.03 && edges.max[0]! <= max[0]! + 0.03 && edges.min[1]! >= min[1]! - 0.03 && edges.max[1]! <= max[1]! + 0.03, name).toBe(true);
        const svg = files[`${name}.svg`]!.toString();
        near(Number(/width="([\d.]+)mm"/.exec(svg)![1]), max[0]! - min[0]! + 4, 0.05, `${name} svg`);
      }
    // The spec's own numbers, not measured ones
    const whole = box(readDrawing(files["whole-vehicle/whole-vehicle-side.dxf"]!), ["OUTLINE"]);
    near(whole.max[0]! - whole.min[0]!, sizes(vehicle).totalLength, 0.05, "length");
    near(whole.max[1]!, sizes(vehicle).overallHeight, 0.05, "height");
    // SolidCraft's own silhouette is a pixel mask, so it is only good to about 1 %.
    const views = { side: "front", top: "top" } as const;
    const { results } = await rebuild(design.sc, {}, { after: Object.values(views).map((view) => ({ command: "inspect.silhouette", params: { view, bodies: ["Chassis"], rows: 1000 } })) });
    Object.keys(views).forEach((view, i) => {
      const mask = results[i] as { mm_per_px: number; mask: [number, number][][] };
      const pixels = countPixels(mask);
      const area = net(readDrawing(files[`chassis/chassis-${view}.dxf`]!));
      near(area / (pixels * mask.mm_per_px ** 2), 1, 0.02, `chassis ${view} area`);
    });
  });

  test.for(["Z", "Y", "X"])("layers along %s add up to the volume and match SolidCraft's sections", async (axis) => {
    const design = await service.design(vehicle);
    const sheet = 1;
    const files = unzip((await run(service, vehicle, "cnc-layers", { thickness: sheet, axis })).data);
    const a = "XYZ".indexOf(axis);
    const checks: { area: number; body: string; at: number }[] = [];
    for (const folder of new Set(Object.keys(files).filter((n) => n.includes("/")).map((n) => n.split("/")[0]!))) {
      const part = design.plan.parts.find((p) => p.printable && slug(p.label) === folder.slice(3))!;
      const body = design.bodies.find((b) => b.name === part.body)!;
      const names = Object.keys(files).filter((n) => n.startsWith(`${folder}/layer-`) && n.endsWith(".dxf")).sort();
      const height = body.max[a]! - body.min[a]!;
      expect(names.length, folder).toBe(Math.max(1, Math.ceil(height / sheet - 0.02)));
      let volume = 0;
      names.forEach((name, i) => {
        const d = readDrawing(files[name]!);
        const thickness = Math.min(sheet, height - i * sheet);
        volume += net(d) * thickness;
        checks.push({ area: net(d), body: part.body, at: body.min[a]! + i * sheet + thickness / 2 + 0.0037 });
        expect(d.texts.join()).toContain(`${part.label} ${i + 1}/${names.length}`);
        // Pins lie in the material of this very layer, with a wall around them.
        for (const pin of d.circles.filter((c) => c.layer === "PINS"))
          for (let k = 0; k < 16; k++) {
            const p: P2 = [pin.at[0] + (pin.r + 1.8) * Math.cos((k * Math.PI) / 8), pin.at[1] + (pin.r + 1.8) * Math.sin((k * Math.PI) / 8)];
            const depth = d.loops.filter((l) => within(p, l.points)).length + d.circles.filter((c) => c.layer !== "PINS" && Math.hypot(p[0] - c.at[0], p[1] - c.at[1]) < c.r).length;
            expect(depth % 2, `${name} pin`).toBe(1);
          }
      });
      // Bores along the sheets are filled on purpose.
      const bores = part.functionalZones.filter((z) => z.kind === "axle-bore" && Math.abs(z.axis[a]!) < 0.5).reduce((s, z) => s + (Math.PI * z.size.diameter ** 2 * z.size.length) / 4, 0);
      // Steps of 1 mm are coarse for parts as thin as a saddle; their sections are compared below.
      if (body.volume < 1000) continue;
      expect(volume, folder).toBeGreaterThan((body.volume + bores) * 0.92);
      expect(volume, folder).toBeLessThan((body.volume + bores) * 1.08);
    }
    const some = checks.filter((c, i) => i % 3 === 0 && !(c.body.startsWith("Chassis") && axis !== "Y"));
    const plane = { X: "YZ", Y: "XZ", Z: "XY" }[axis];
    const { results } = await rebuild(design.sc, {}, { after: some.map((c) => ({ command: "inspect.section.measure", params: { plane, at: String(c.at), bodies: [c.body] } })) });
    // SolidCraft cannot close the section of some bodies and says so. It must manage most.
    const measured = results.map((r) => r as { area_mm2: number; unmeasured: unknown[] });
    expect(measured.filter((m) => m.unmeasured.length === 0).length).toBeGreaterThan(some.length / 2);
    some.forEach((c, i) => { if (measured[i]!.unmeasured.length === 0) near(c.area, measured[i]!.area_mm2, 0.3 + 0.002 * c.area, `${c.body} at ${axis} ${c.at.toFixed(2)}`); });
  });

  test("lathe: wheel profile gives the wheel's volume and diameters", async () => {
    const design = await service.design(vehicle);
    const files = unzip((await run(service, vehicle, "cnc-lathe")).data);
    const wheel = readDrawing(files["wheel.dxf"]!);
    const { min, max } = box(wheel, ["PROFILE"]);
    near(max[1]!, vehicle.params.wheelDiameter / 2, 0.01, "wheel radius");
    near(max[0]! - min[0]!, vehicle.params.hubWidth, 0.01, "wheel width");
    const bore = design.plan.parts.find((p) => p.role === "wheel")!.functionalZones.find((z) => z.kind === "wheel-bore")!;
    near(min[1]!, bore.size.diameter / 2, 0.01, "wheel bore");
    expect(wheel.open.find((l) => l.layer === "CENTRELINE")!.points.every((p) => p[1] === 0)).toBe(true);
    expect(files["README.txt"]!.toString()).toMatch(new RegExp(`outside +diameter ${vehicle.params.wheelDiameter}\\b`));
    // Pappus: turning the profile gives the volume. Exact for round parts only.
    const turned = (d: Drawing) => d.loops.filter((l) => l.layer === "PROFILE").reduce((sum, { points }) => sum + points.reduce((s, [x, y], i) => { const [p, q] = points[(i + 1) % points.length]!; return s + ((x * q - p * y) * (y + q)) / 6; }, 0), 0) * 2 * Math.PI;
    for (const part of design.plan.parts.filter((p) => ["Dowel", "Dome", "Chimney", ...(vehicle.options.wheelStyle === "disc" ? ["Wheel"] : [])].includes(p.label)))
      near(turned(readDrawing(files[`${slug(part.label)}.dxf`]!)) / design.bodies.find((b) => b.name === part.body)!.volume, 1, 0.01, part.label);
  });
});

/** Rows of [start, end) runs. */
const countPixels = ({ mask }: { mask: [number, number][][] }): number => mask.flat().reduce((sum, [from, to]) => sum + to - from, 0);

test("kerf moves outlines out and holes in by half the cut width", async () => {
  const [, vehicle] = VEHICLES[0]!;
  const read = async (kerf: number) => readDrawing(unzip((await run(service, vehicle, "cnc-layers", { axis: "Y", kerf })).data)[`05-chassis/layer-02.dxf`]!);
  const [plain, cut] = [await read(0), await read(0.4)];
  const [a, b] = [box(plain, ["OUTLINE"]), box(cut, ["OUTLINE"])];
  for (const k of [0, 1]) { near(a.min[k]! - b.min[k]!, 0.2, 0.01, "min"); near(b.max[k]! - a.max[k]!, 0.2, 0.01, "max"); }
  const holes = (d: Drawing) => d.circles.filter((c) => c.layer === "HOLES").map((c) => c.r).sort();
  expect(holes(plain).length).toBeGreaterThan(0);
  holes(plain).forEach((r, i) => near(r - holes(cut)[i]!, 0.2, 0.01, "hole"));
});
