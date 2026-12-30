/** One test for each finding of the independent audit of the exports. */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { buildCommands } from "../../model/index.ts";
import { specFromPreset, type TrainSpec } from "../../shared/spec.ts";
import { readDrawing, type Drawing } from "./drawing.ts";
import { run, sharedService, spec, tempFolder, unzip } from "./helpers.ts";
import { needPython } from "./python.ts";

const service = await sharedService();
const folder = tempFolder();
const readme = async (vehicle: TrainSpec, target: string, options?: object) => unzip((await run(service, vehicle, target, options)).data)[target === "print-stl" ? "print-notes.txt" : "README.txt"]!.toString();
const area = (d: Drawing) => d.loops.filter((l) => ["OUTLINE", "HOLES"].includes(l.layer)).reduce((s, l) => s + l.area, 0) + d.circles.reduce((s, c) => s + (c.layer === "OUTLINE" ? 1 : c.layer === "HOLES" ? -1 : 0) * Math.PI * c.r ** 2, 0);
const pieces = (d: Drawing) => d.loops.filter((l) => l.layer === "OUTLINE").length + d.circles.filter((c) => c.layer === "OUTLINE").length;

describe("1. XML that strict readers accept", () => {
  test("lib3mf reads the files in strict mode", async (context) => {
    const python = needPython(context, "blender42");
    const paths = await Promise.all([specFromPreset("tender-fern"), spec("tender", { name: `A' & <b> "c"` })].map(async (vehicle, i) => {
      const path = join(folder, `strict-${i}.3mf`);
      writeFileSync(path, (await run(service, vehicle, "print-3mf", { quality: "draft" })).data);
      return path;
    }));
    const counts = execFileSync(python, [join(import.meta.dirname, "check_3mf.py"), ...paths], { encoding: "utf8" }).trim().split(/\s+/);
    expect(counts.length).toBe(2);
    for (const count of counts) expect(Number(count)).toBeGreaterThan(5);
  });

  test("names with every special character", async () => {
    const files = [specFromPreset("tender-fern"), spec("tender", { name: `A' & <b> "c"` })];
    await Promise.all(files.map(async (vehicle) => {
      const { data } = await run(service, vehicle, "print-3mf", { quality: "draft" });
      const xml = unzip(data)["3D/3dmodel.model"]!.toString();
      expect(xml).not.toMatch(/&#/);
      expect(xml.match(/&(?!(amp|lt|gt|quot|apos);)/g)).toBeNull();
    }));
    const svg = Object.entries(unzip((await run(service, files[1]!, "cnc-lathe")).data)).filter(([n]) => n.endsWith(".svg"));
    for (const [, data] of svg) expect(data.toString()).not.toMatch(/&#|&(?!(amp|lt|gt|quot|apos);)/);
  });
});

describe("3. stacked sheets", () => {
  test.concurrent.for(["electric-alpine", "coach-heritage", "tram-old-town", "log-pinewood", "boxcar-orchard", "tender-fern"])("%s: nothing is lost or loose without a word", async (id) => {
    const vehicle = specFromPreset(id);
    const design = await service.design(vehicle);
    const file = await run(service, vehicle, "cnc-layers");
    const files = unzip(file.data);
    const text = files["README.txt"]!.toString();
    for (const dir of new Set(Object.keys(files).filter((n) => n.includes("/")).map((n) => n.split("/")[0]!))) {
      const part = design.plan.parts.find((p) => p.label.toLowerCase().replace(/[^a-z0-9]+/g, "-") === dir.slice(3))!;
      const body = design.bodies.find((b) => b.name === part.body)!;
      const line = text.slice(text.indexOf(`. ${part.label}: make`)).split(/\r\n\d+\. |\r\n\r\n/)[0]!;
      const layers = Object.keys(files).filter((n) => n.startsWith(`${dir}/layer-`) && n.endsWith(".dxf")).sort().map((n) => readDrawing(files[n]!));
      // The thickness of each layer as the README tells it
      const thickness = (i: number) => Number(new RegExp(`layer ${i + 1} to ([\\d.]+) mm`).exec(line)?.[1] ?? 6);
      const stacked = Number(/Height of the stack ([\d.]+)/.exec(line)![1]);
      expect(Math.abs(layers.reduce((s, _, i) => s + thickness(i), 0) - stacked), `${id} ${part.label} height`).toBeLessThan(0.2);
      const volume = layers.reduce((s, d, i) => s + area(d) * thickness(i), 0);
      const bores = part.functionalZones.filter((z) => z.kind === "axle-bore").reduce((s, z) => s + (Math.PI * z.size.diameter ** 2 * z.size.length) / 4, 0);
      const warned = file.warnings.some((w) => w.startsWith(part.label) && /does not suit/.test(w));
      expect(warned, `${id} ${part.label}`).toBe(/NOT RECOMMENDED/.test(line));
      if (!warned) {
        expect(volume, `${id} ${part.label}`).toBeGreaterThan(body.volume * 0.75);
        expect(volume, `${id} ${part.label}`).toBeLessThan((body.volume + bores) * 1.25);
      }
      layers.forEach((d, i) => {
        if (pieces(d) < 2) return;
        expect(line, `${id} ${part.label}`).toContain(`layer ${i + 1} is ${pieces(d)} pieces`);
        expect(file.warnings.join("\n"), `${id} ${part.label}`).toContain(`layer ${i + 1} is ${pieces(d)} pieces`);
        if (i > 0) expect(d.loops.some((l) => l.layer === "BELOW") || d.circles.some((c) => c.layer === "BELOW"), `${id} ${part.label} guide`).toBe(true);
        expect(d.texts).toContain(`${i + 1}a`);
      });
    }
    // The cases of the audit
    if (id === "log-pinewood") expect(readDrawing(files["01-bolster-with-stakes/layer-01.dxf"]!).loops.filter((l) => l.layer === "OUTLINE").length).toBe(1);
    if (id === "boxcar-orchard") for (const n of Object.keys(files).filter((n) => /roof\/layer.*dxf/.test(n))) expect(area(readDrawing(files[n]!))).toBeGreaterThan(40);
    if (id === "electric-alpine") expect(file.warnings.join()).toMatch(/Body does not suit sheets of 6 mm.*Better: 3D print it, or mill it from the STEP file/);
  });
});

test("4. notes on the wheel fit", async () => {
  const pressed = await readme(spec("steam"), "print-stl", { quality: "draft" });
  expect(pressed).toMatch(/3 mm steel axle in a 3 mm bore, a press fit.*ream or drill/);
  expect(pressed).toMatch(/one test wheel first/);
  const glued = await readme(spec("steam", { options: { assembly: "printed-axle" } }), "print-stl", { quality: "draft" });
  expect(glued).toMatch(/3 mm axle in a 3\.4 mm bore, a glue fit/);
  expect(glued).not.toMatch(/press fit/);
});

test("5. hardware is counted as it is bought", async () => {
  const vehicle = spec("tanker", { options: { assembly: "bought-wheels" } });
  const screws = buildCommands(vehicle).parts.filter((p) => p.label === "Keeper screw").reduce((s, p) => s + p.quantity, 0);
  expect(screws).toBeGreaterThan(0);
  const text = await readme(vehicle, "print-stl", { quality: "draft" });
  const list = text.slice(text.indexOf("HARDWARE TO BUY")).split("\r\n\r\n")[0]!.split("\r\n").slice(1);
  expect(list.filter((l) => /wheel set/i.test(l))).toEqual([expect.stringMatching(/^2 x Wheel set, two wheels on an axle: 20\.4 mm wheels/)]);
  expect(list.filter((l) => l.includes("Keeper screw"))).toEqual([`${screws} x Keeper screw: M3 x 8 mm countersunk screw`]);
  expect(new Set(list.map((l) => l.replace(/^\d+ x /, ""))).size).toBe(list.length);
});

test("6. small parts are named for this vehicle", async () => {
  const line = async (vehicle: TrainSpec) => /Choking hazard.*/.exec(await readme(vehicle, "cnc-lathe"))![0];
  const steam = await line(spec("steam"));
  for (const label of ["wheel", "magnet", "magnet screw", "chimney", "dome", "dowel"]) expect(steam).toMatch(new RegExp(`\\b${label}\\b`));
  expect(steam).not.toMatch(/chassis/);
  // A 92 mm pipe does not go in, a stake does.
  const flat = await line(specFromPreset("flat-long-pipes"));
  expect(flat).toMatch(/stake/);
  expect(flat).not.toMatch(/pipe/);
  expect(await readme(spec("steam", { options: { coupler: "none" } }), "cnc-lathe")).not.toMatch(/magnets are dangerous/);
  expect(await readme(spec("steam"), "cnc-lathe")).toMatch(/by its screw\. Never leave the screw out/);
  expect(await readme(spec("steam", { options: { coupler: "magnet-press" } }), "cnc-lathe")).toMatch(/pin through the plug\. Never leave the pin out/);
});

test("7. the sheet README lists what is not in the sheets", async () => {
  const vehicle = spec("steam");
  const text = await readme(vehicle, "cnc-layers");
  const block = text.slice(text.indexOf("NOT IN THESE SHEETS")).split("\r\n\r\n")[0]!;
  for (const label of ["Wheel", "Chimney", "Dome", "Boiler band"]) expect(block).toContain(`x ${label}: turn it on a lathe`);
  const dowel = (await service.design(vehicle)).bodies.find((b) => b.name === "Dowel 1")!;
  expect(block).toContain(`4 x Dowel: buy 3 mm dowel rod and cut 4 pieces of ${Number((dowel.max[2] - dowel.min[2]).toFixed(2))} mm.`);
});

test.for([["tanker-sunflower"], ["tanker-milk-run"], ["steam-fern"]])("8. %s: open rings say how much to cut out", async ([id]) => {
  const vehicle = specFromPreset(id!);
  const design = await service.design(vehicle);
  const files = unzip((await run(service, vehicle, "cnc-lathe")).data);
  const text = files["README.txt"]!.toString();
  const bands = design.plan.parts.filter((p) => /band/i.test(p.label));
  expect(bands.length).toBeGreaterThan(0);
  for (const part of bands) {
    const block = text.slice(text.indexOf(`\n${part.label.toUpperCase()} (`)).split("\r\n\r\n")[0]!;
    const cut = Number(/cut out (\d+) degrees/.exec(block)![1]);
    // An even ring: the share that stays is the share of the volume.
    const ring = readDrawing(files[`${part.label.toLowerCase().replace(/ /g, "-")}.dxf`]!).loops[0]!.points;
    const [r, R] = [Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[1]))];
    const width = Math.max(...ring.map((p) => p[0])) - Math.min(...ring.map((p) => p[0]));
    const full = Math.PI * (R * R - r * r) * width;
    expect(Math.abs((full * (360 - cut)) / 360 / design.bodies.find((b) => b.name === part.body)!.volume - 1), part.label).toBeLessThan(0.06);
  }
});

test("9. a brim for tall slender parts only", async () => {
  const pipes = await run(service, specFromPreset("flat-long-pipes"), "print-3mf", { quality: "draft" });
  expect(pipes.warnings.join("\n")).toMatch(/Pipe: Use a brim/);
  expect(unzip(pipes.data)["Metadata/print-notes.txt"]!.toString()).toMatch(/x Pipe .*Use a brim/);
  expect((await run(service, spec("steam"), "print-3mf", { quality: "draft" })).warnings.join()).not.toMatch(/brim/);
});

test("11. STEP names every part as a product of its own", async () => {
  const vehicle = spec("steam");
  const names = (await run(service, vehicle, "step")).data.toString("latin1").matchAll(/=PRODUCT\('[^']*','([^']*)'/g);
  expect([...names].map((m) => m[1]).sort()).toEqual([...buildCommands(vehicle).parts.flatMap((p) => p.bodies), vehicle.name.toLowerCase()].sort());
});

test("12. no opening that a cutter cannot make", async () => {
  const pinned = spec("coach", { options: { coupler: "magnet-press" } });
  await Promise.all([...["steam-fern", "tram-old-town", "electric-alpine"].map((id): [string, TrainSpec] => [id, specFromPreset(id)]), ["pinned plug", pinned] as [string, TrainSpec]].map(async ([id, vehicle]) => {
    const files = unzip((await run(service, vehicle, "cnc-profiles", { edges: false })).data);
    // A pin in its hole leaves a gap of 0.1 mm: neither the hole nor the pin is a contour of the whole vehicle.
    const whole = readDrawing(files["whole-vehicle/whole-vehicle-side.dxf"]!);
    expect(whole.circles.filter((c) => c.r < 1.2 && c.layer === "OUTLINE"), id).toEqual([]);
    expect(files["README.txt"]!.toString()).toMatch(/narrower than 0.5 mm are left out/);
    for (const [name, data] of Object.entries(files)) if (name.endsWith(".dxf")) for (const l of readDrawing(data).loops) if (l.layer === "HOLES") expect(Math.abs(l.area), `${id} ${name}`).toBeGreaterThan(0.3);
  }));
});

