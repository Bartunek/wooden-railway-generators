import { describe, expect, test } from "vitest";
import { buildCommands } from "../../model/index.ts";
import { layOut } from "../../server/exports/mesh.ts";
import { checkStl } from "../model/helpers.ts";
import { run, sharedService, unzip, VEHICLES } from "./helpers.ts";

const service = await sharedService();

type P3 = [number, number, number];
interface Obj { name: string; color: string; points: P3[]; triangles: P3[] }

/** A small reader of the 3MF core format. */
function read3mf(data: Buffer) {
  const files = unzip(data);
  expect(files["[Content_Types].xml"]!.toString()).toContain("3dmanufacturing-3dmodel+xml");
  const target = /Target="\/([^"]+)"/.exec(files["_rels/.rels"]!.toString())![1]!;
  const xml = files[target]!.toString("utf8");
  const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
  const colors = [...xml.matchAll(/<base [^>]*>/g)].map(([t]) => attr(t, "displaycolor"));
  const objects = new Map<string, Obj>();
  for (const [, tag, body] of xml.matchAll(/(<object [^>]*>)([\s\S]*?)<\/object>/g))
    objects.set(attr(tag!, "id"), {
      name: attr(tag!, "name").replace(/&#(\d+);/g, (_, c: string) => String.fromCharCode(Number(c))), color: colors[Number(attr(tag!, "pindex"))]!,
      points: [...body!.matchAll(/<vertex [^>]*>/g)].map(([t]) => ["x", "y", "z"].map((a) => Number(attr(t, a))) as P3),
      triangles: [...body!.matchAll(/<triangle [^>]*>/g)].map(([t]) => ["v1", "v2", "v3"].map((a) => Number(attr(t, a))) as P3),
    });
  const items = [...xml.matchAll(/<item [^>]*>/g)].map(([t]) => {
    const m = attr(t, "transform").split(" ").map(Number);
    const object = objects.get(attr(t, "objectid"))!;
    const points = object.points.map(([x, y, z]) => [0, 1, 2].map((c) => x * m[c]! + y * m[3 + c]! + z * m[6 + c]! + m[9 + c]!) as P3);
    const side = (pick: typeof Math.min) => [0, 1, 2].map((c) => points.reduce((v, p) => pick(v, p[c]!), points[0]![c]!)) as P3;
    return { object, min: side(Math.min), max: side(Math.max) };
  });
  return { unit: attr(/<model [^>]*>/.exec(xml)![0], "unit"), objects: [...objects.values()], items, notes: files["Metadata/print-notes.txt"]!.toString() };
}

function solid({ points, triangles }: Obj) {
  const edges = new Map<string, number>();
  let volume = 0;
  for (const t of triangles) {
    for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) edges.set(`${a},${b}`, (edges.get(`${a},${b}`) ?? 0) + 1);
    const [a, b, c] = t.map((i) => points[i]!) as [P3, P3, P3];
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  const bad = [...edges].filter(([e, n]) => n !== 1 || edges.get(e.split(",").reverse().join()) !== 1).length;
  return { volume, bad };
}

describe.for(VEHICLES)("%s", ([, vehicle]) => {
  test("3MF: parts, copies, colours, closed meshes, on the bed, apart", async () => {
    const design = await service.design(vehicle);
    const file = await run(service, vehicle, "print-3mf");
    const { unit, objects, items, notes } = read3mf(file.data);
    const parts = buildCommands(vehicle).parts.filter((p) => p.printable);
    expect(unit).toBe("millimeter");
    expect(file.warnings.filter((w) => !w.includes("tiny"))).toEqual([]);
    expect(objects.map((o) => o.name)).toEqual(parts.map((p) => p.label));
    for (const [i, part] of parts.entries()) {
      const { volume, bad } = solid(objects[i]!);
      expect(bad, part.label).toBe(0);
      expect(volume / design.bodies.find((b) => b.name === part.body)!.volume, part.label).toBeCloseTo(1, 1);
      expect(objects[i]!.color.toLowerCase()).toBe(vehicle.colors[part.slot]!.toLowerCase());
      expect(items.filter((it) => it.object === objects[i]).length, part.label).toBe(part.quantity);
    }
    for (const it of items) {
      expect(Math.abs(it.min[2])).toBeLessThan(0.01);
      for (const c of [0, 1] as const) {
        expect(it.min[c]).toBeGreaterThanOrEqual(0);
        expect(it.max[c]).toBeLessThanOrEqual(220);
      }
      for (const other of items) if (other !== it) expect(it.max[0] <= other.min[0] || other.max[0] <= it.min[0] || it.max[1] <= other.min[1] || other.max[1] <= it.min[1]).toBe(true);
    }
    expect(notes).toMatch(/dangerous if swallowed/);
    expect(notes).toMatch(/not tested or certified as a toy/);
    for (const part of buildCommands(vehicle).parts.filter((p) => p.purchased && !(vehicle.options.assembly === "bought-wheels" && ["wheel", "axle"].includes(p.role)))) expect(notes).toContain(`${part.quantity} x ${part.label}: ${part.purchase}`);
  });

  test("STL: one closed file per part, lying on the bed", async () => {
    const files = unzip((await run(service, vehicle, "print-stl", { quality: "draft" })).data);
    const parts = buildCommands(vehicle).parts.filter((p) => p.printable);
    const names = Object.keys(files).filter((n) => n.endsWith(".stl"));
    expect(names.length).toBe(parts.length);
    expect(names.map((n) => Number(/-x(\d+)\.stl$/.exec(n)![1])).sort()).toEqual(parts.map((p) => p.quantity).sort());
    for (const name of names) {
      const mesh = checkStl(files[name]!);
      expect(mesh.badEdges, name).toBe(0);
      expect(Math.abs(mesh.minZ), name).toBeLessThan(0.001);
      expect(mesh.bedArea, name).toBeGreaterThan(3);
    }
    expect(files["print-notes.txt"]!.toString()).toContain("HARDWARE TO BUY");
  });
});

test("a small bed gives more plates and says so, a tiny one names the part that does not fit", async () => {
  const [, vehicle] = VEHICLES[0]!;
  const some = await run(service, vehicle, "print-3mf", { bedX: 110, bedY: 80 });
  expect(some.warnings.join()).toMatch(/need \d plates/);
  const { items } = read3mf(some.data);
  for (const it of items) expect(Math.floor(it.min[0] / 132)).toBe(Math.floor(it.max[0] / 132));
  const tiny = await run(service, vehicle, "print-3mf", { bedX: 80, bedY: 80 });
  expect(tiny.warnings.join()).toMatch(/Chassis .* does not fit/);
  expect(read3mf(tiny.data).items.length).toBe(items.length);
});

test("the layout never overlaps or leaves the bed", () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let round = 0; round < 200; round++) {
    const sizes = Array.from({ length: 1 + Math.floor(random() * 40) }, () => ({ x: 2 + random() * 110, y: 2 + random() * 110 }));
    const bed = { x: 100 + random() * 150, y: 100 + random() * 150 };
    const { placed, tooLarge } = layOut(sizes, bed, 4, 5);
    expect(placed.length + tooLarge.length).toBe(sizes.length);
    const boxes = placed.map((p) => ({ ...p, w: p.turned ? sizes[p.item]!.y : sizes[p.item]!.x, h: p.turned ? sizes[p.item]!.x : sizes[p.item]!.y }));
    for (const a of boxes) {
      expect(a.x >= 5 && a.y >= 5 && a.x + a.w <= bed.x - 5 + 1e-9 && a.y + a.h <= bed.y - 5 + 1e-9).toBe(true);
      for (const b of boxes) if (a !== b && a.plate === b.plate) expect(a.x + a.w + 3.999 <= b.x || b.x + b.w + 3.999 <= a.x || a.y + a.h + 3.999 <= b.y || b.y + b.h + 3.999 <= a.y).toBe(true);
    }
  }
});
