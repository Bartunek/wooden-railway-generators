import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import { exportLayout } from "../../server/exports/index.ts";
import { placeLayout } from "../../shared/layout.ts";
import { routesOf } from "../../shared/routes.ts";
import { specFromPreset, type LayoutSpec } from "../../shared/spec.ts";
import { checkStl, expected } from "../model/helpers.ts";
import { readDrawing, type P2 } from "./drawing.ts";
import { PIECES, run, sharedService, spec, tempFolder, unzip } from "./helpers.ts";
import { needPython } from "./python.ts";

const service = await sharedService();
const folder = tempFolder();
const inside = ([x, y]: P2, polygon: P2[]): boolean => {
  let odd = false;
  polygon.forEach(([xi, yi], i) => {
    const [xj, yj] = polygon[(i + polygon.length - 1) % polygon.length]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
  });
  return odd;
};

describe.for(PIECES)("%s", ([label, piece]) => {
  test("3MF opens in the reference reader, closed, on the bed and complete", async (context) => {
    const file = await run(service, piece, "print-3mf", { bedX: 256, bedY: 256 });
    expect(file.warnings).toEqual([]);
    const notes = unzip(file.data)["Metadata/print-notes.txt"]!.toString();
    expect(notes).toMatch(/not tested or certified as a toy/);
    const python = needPython(context, "blender42");
    const path = join(folder, `${label.replace(/\W+/g, "-")}.3mf`);
    writeFileSync(path, file.data);
    const count = Number(execFileSync(python, ["-B", join(import.meta.dirname, "check_3mf.py"), path], { encoding: "utf8" }));
    expect(count).toBe((await service.design(piece)).plan.parts.length);
  });

  test("STL: one closed file for each part, lying on the bed", async () => {
    const design = await service.design(piece);
    const files = unzip((await run(service, piece, "print-stl", { quality: "draft" })).data);
    const names = Object.keys(files).filter((n) => n.endsWith(".stl"));
    expect(names.length).toBe(design.plan.parts.length);
    for (const name of names) {
      const mesh = checkStl(files[name]!);
      expect(mesh.badEdges, name).toBe(0);
      expect(Math.abs(mesh.minZ), name).toBeLessThan(0.001);
      // A track lies on much more than a corner.
      expect(mesh.bedArea, name).toBeGreaterThan(60);
      expect(design.bodies.some((b) => Math.abs(mesh.volume / b.volume - 1) < 0.01), name).toBe(true);
    }
  });

  test("the other files are made, too", async () => {
    for (const target of ["step", "solidcraft", "glb", "cnc-profiles", "cnc-layers"]) expect((await run(service, piece, target)).data.length, target).toBeGreaterThan(1000);
    const step = (await run(service, piece, "step")).data.toString("latin1");
    expect(step).toMatch(/^ISO-10303-21/);
    expect(step.match(/MANIFOLD_SOLID_BREP/g)?.length).toBe((await service.design(piece)).bodies.length);
  });
});

test("a long straight goes across the bed, from corner to corner", async () => {
  const file = await run(service, specFromPreset("straight-long"), "print-3mf");
  expect(file.warnings).toEqual([]);
  const xml = unzip(file.data)["3D/3dmodel.model"]!.toString();
  const move = /transform="([^"]+)"/.exec(xml)![1]!.split(" ").map(Number);
  const points = [...xml.matchAll(/<vertex x="([^"]+)" y="([^"]+)"/g)].map((m) => [Number(m[1]) * move[0]! + Number(m[2]) * move[3]! + move[9]!, Number(m[1]) * move[1]! + Number(m[2]) * move[4]! + move[10]!]);
  for (const [x, y] of points) for (const v of [x!, y!]) { expect(v).toBeGreaterThanOrEqual(4.9); expect(v).toBeLessThanOrEqual(215.1); }
  expect(Math.max(...points.map(([x]) => x!)) - Math.min(...points.map(([x]) => x!))).toBeGreaterThan(150);
});

describe("router job", () => {
  test.for([["straight", spec("straight")], ["small switch", PIECES[1]![1]], ["crossing", spec("crossing", { params: { angle: 60 } })], ["lane shift", spec("sbend")], ["right curve", spec("curve", { options: { hand: "right" } })]] as const)("%s: pockets and outline are where the calculation wants grooves and wood", async ([, piece]) => {
    const files = unzip((await run(service, piece, "cnc-router")).data);
    const H = piece.params["trackHeight"]!;
    for (const [file, sign, level] of [["track-top.dxf", 1, H - 1.5], ["track-underside.dxf", -1, 1.5]] as const) {
      const drawing = readDrawing(files[file]!);
      const loops = (layer: string) => drawing.loops.filter((l) => l.layer === layer).map((l) => l.points);
      const covered = (layer: string, p: P2) => loops(layer).filter((l) => inside(p, l)).length % 2 === 1;
      const box = loops("OUTLINE").flat();
      const [x0, x1, y0, y1] = [Math.min(...box.map((p) => p[0])), Math.max(...box.map((p) => p[0])), Math.min(...box.map((p) => p[1])), Math.max(...box.map((p) => p[1]))];
      let [wood, groove] = [0, 0];
      for (let x = x0 - 2; x < x1 + 2; x += 2.3)
        for (let y = y0 - 2; y < y1 + 2; y += 1.7) {
          const [mid, low] = [expected(piece, [x, sign * y, H / 2]), expected(piece, [x, sign * y, level])];
          if (mid !== null) expect(covered("OUTLINE", [x, y]), `outline at ${x}, ${y}`).toBe(mid);
          if (mid === null || low === null) continue;
          expect(covered("GROOVE_POCKETS", [x, y]), `pocket at ${x}, ${y} in ${file}`).toBe(mid && !low);
          if (mid && !low) groove++;
          else if (mid) wood++;
        }
      expect(wood).toBeGreaterThan(300);
      expect(groove).toBeGreaterThan(80);
      // Every point of a centre line lies in the middle of a groove.
      const centres = drawing.open.filter((o) => o.layer === "GROOVE_CENTRES");
      expect(centres.length).toBe(2 * routesOf(piece).routes.length);
      for (const c of centres) for (const [x, y] of c.points.slice(3, -3)) if (expected(piece, [x, sign * y, H / 2])) expect(expected(piece, [x, sign * y, level]), `centre at ${x}, ${y}`).not.toBe(true);
    }
  });
  test("an end stop has its deeper pocket on a layer of its own", async () => {
    const drawing = readDrawing(unzip((await run(service, spec("buffer", { options: { both: false } }), "cnc-router")).data)["track-top.dxf"]!);
    const deep = drawing.loops.filter((l) => l.layer === "DEEP_POCKETS");
    expect(deep).toHaveLength(1);
    expect(Math.abs(deep[0]!.area)).toBeCloseTo(12.4 * 7.4, 0);
  });
});

describe.for(["blender42", "blender53"])("%s", (name) => {
  test.for(PIECES.slice(0, 4).map(([label, piece], i) => [label, piece, i] as const))("%s", ([, piece, i], context) => blender(needPython(context, name), piece, join(folder, `${name} ü ${i}`)));

  test("a whole layout: every peg is in its socket, with a turned-over piece and a bridge", async (context) => {
    const python = needPython(context, name);
    const right = specFromPreset("curve-small");
    const layout: LayoutSpec = { version: 1, name: "Bridge", pieces: [
      { spec: specFromPreset("switch-large"), at: null }, { spec: { ...right, options: { ...right.options, hand: "right" } }, at: { piece: 0, end: "B", own: "A" } },
      { spec: specFromPreset("ramp-standard"), at: { piece: 1, end: "B", own: "A" } }, { spec: specFromPreset("curve-small"), at: { piece: 2, end: "B", own: "A" } }, { spec: specFromPreset("support-level"), at: { under: { piece: 2, end: "B" } } },
    ] };
    const at = join(folder, `${name} layout`);
    for (const [file, data] of Object.entries(unzip((await exportLayout(service, layout, "blender", {})).data))) {
      mkdirSync(dirname(join(at, file)), { recursive: true });
      writeFileSync(join(at, file), data);
    }
    const out = join(at, "scene.json");
    execFileSync(python, ["-B", join(import.meta.dirname, "check_blender_layout.py"), at, out], { stdio: "pipe", timeout: 200_000 });
    const scene = JSON.parse(readFileSync(out, "utf8")) as { zones: [string, number[]][]; min: number[]; max: number[] }[];
    expect(scene).toHaveLength(5);
    const zones = scene.flatMap((s) => s.zones);
    const { joints } = placeLayout(layout);
    for (const { a, b } of joints) {
      const near = (kind: string) => zones.filter(([k, m]) => k === kind && Math.hypot(m[0]! - a.pose.x, m[1]! - a.pose.y) < 13 && Math.abs(m[2]! - a.pose.z - 6) < 0.1);
      const [peg, socket] = [near("peg"), near("socket")];
      expect([peg.length, socket.length], `${a.piece}${a.end}-${b.piece}${b.end}`).toEqual([1, 1]);
      expect(Math.hypot(peg[0]![1][0]! - socket[0]![1][0]!, peg[0]![1][1]! - socket[0]![1][1]!)).toBeLessThan(0.05);
    }
    for (const s of scene) expect(s.min[2]!).toBeGreaterThan(-0.05);
    // The support stands under the end of the ramp.
    expect(scene[4]!.zones[0]![1][2]).toBeCloseTo(64, 1);
  });
});

async function blender(python: string, piece: (typeof PIECES)[number][1], at: string): Promise<void> {
  const design = await service.design(piece);
  const files = unzip((await run(service, piece, "blender")).data);
  expect(Object.keys(files).sort()).toEqual(["README.txt", "import_track.py", "model.glb", "track.json"]);
  mkdirSync(join(at, "work"), { recursive: true });
  for (const [file, data] of Object.entries(files)) writeFileSync(join(at, file), data);
  const out = join(at, "work", "scene.json");
  execFileSync(python, ["-B", join(import.meta.dirname, "check_blender.py"), at, out], { stdio: "pipe", timeout: 120_000 });
  const scene = JSON.parse(readFileSync(out, "utf8")) as { units: unknown[]; objects: Record<string, { min: number[]; max: number[]; volume: number; open: number }>; zones: { kind: string; body: string; middle: number[] }[]; export: string[]; first: string };
  expect(scene.units.slice(0, 2)).toEqual(["METRIC", "MILLIMETERS"]);
  expect(Object.keys(scene.objects).sort()).toEqual(design.bodies.map((b) => b.name).sort());
  for (const body of design.bodies) {
    const obj = scene.objects[body.name]!;
    for (const k of [0, 1, 2]) {
      expect(Math.abs(obj.min[k]! - body.min[k]!), body.name).toBeLessThan(0.03);
      expect(Math.abs(obj.max[k]! - body.max[k]!), body.name).toBeLessThan(0.03);
    }
    expect(obj.open, `${body.name} open edges`).toBe(0);
    expect(obj.volume / body.volume).toBeCloseTo(1, 1);
  }
  // Pegs and sockets are where the ends of the piece are.
  for (const e of routesOf(piece).ends.filter((x) => x.join !== "plain")) {
    const reach = e.join === "peg" ? piece.params["pegReach"]! : -piece.params["socketReach"]!;
    const [x, y] = [e.pose.x + reach * Math.cos(e.pose.angle), e.pose.y + reach * Math.sin(e.pose.angle)];
    expect(scene.zones.some((z) => z.kind === e.join && Math.hypot(z.middle[0]! - x, z.middle[1]! - y) < 0.05), `end ${e.id}`).toBe(true);
  }
  expect(scene.export).toEqual(["FINISHED"]);
  const stl = readdirSync(join(at, "work/stl"));
  expect(stl.length).toBe(design.plan.parts.length);
  for (const file of stl) expect(checkStl(readFileSync(join(at, "work/stl", file))).badEdges, file).toBe(0);
  const total = (which: string) => stl.reduce((sum, f) => sum + checkStl(readFileSync(join(at, "work", which, f))).volume, 0);
  expect(total("edited")).toBeGreaterThan(total("stl") * 1.002);
}
