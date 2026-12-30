import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { MEASURE, readMeasure, rebuild } from "../../model/solidcraft.ts";
import { BuildService } from "../../server/builds.ts";
import { FolderCache } from "../../server/files.ts";
import { readGlb } from "../../server/glb.ts";
import { run, sharedService, spec, tempFolder } from "./helpers.ts";

const folder = tempFolder();

test("STEP read back by SolidCraft has the same bodies and volumes", async () => {
  const service = await sharedService();
  const vehicle = spec("tanker");
  const design = await service.design(vehicle);
  for (const content of ["all", "made"]) {
    const path = join(folder, `${content}.step`);
    const file = await run(service, vehicle, "step", { content });
    writeFileSync(path, file.data);
    expect(file.data.toString("latin1", 0, 13)).toBe("ISO-10303-21;");
    const back = readMeasure((await rebuild(path, {}, { after: [MEASURE] })).results[0]);
    const expected = content === "all" ? design.bodies : design.bodies.filter((b) => design.plan.parts.some((p) => p.printable && p.bodies.includes(b.name)));
    expect(back.length).toBe(expected.length);
    const sorted = (list: { volume: number }[]) => list.map((b) => b.volume).sort((a, b) => a - b);
    sorted(back).forEach((v, i) => expect(Math.abs(v / sorted(expected)[i]! - 1)).toBeLessThan(1e-5));
    expect(back.every((b) => b.closed)).toBe(true);
  }
});

test("the .sc file opens and still follows its parameters", async () => {
  const service = await sharedService();
  const path = join(folder, "design.sc");
  writeFileSync(path, (await run(service, spec("boxcar"), "solidcraft")).data);
  const width = async (bodyWidth: number) => {
    const body = readMeasure((await rebuild(path, { bodyWidth }, { after: [MEASURE] })).results[0]).find((b) => b.name === "Body")!;
    return body.max[1] - body.min[1];
  };
  expect((await width(36)) - (await width(34))).toBeCloseTo(2, 3);
});

test("fine builds have finer meshes and the same sizes", async () => {
  const service = await sharedService();
  const [draft, fine] = [await service.build(spec("tanker"), "draft"), await service.build(spec("tanker"), "fine")];
  const count = async (id: string) => readGlb(readFileSync((await service.file(id, "model.glb"))!)).reduce((s, m) => s + m.indices.length, 0);
  expect(await count(fine.id)).toBeGreaterThan((await count(draft.id)) * 1.5);
  fine.parts.forEach((p, i) => expect(p.volume_mm3).toBeCloseTo(draft.parts[i]!.volume_mm3, 3));
});

test("when the warm route fails, the model is built from scratch", async () => {
  const service = new BuildService({ cacheDir: join(folder, "fallback"), warm: false });
  await service.start();
  const result = await service.build(spec("tanker"), "draft");
  expect(result.parts.every((p) => p.closed)).toBe(true);
  service.close();
});

test("the cache forgets the oldest results first and never what was used just now", async () => {
  const at = join(folder, "small");
  mkdirSync(at);
  const cache = new FolderCache(at, 2500);
  const id = (i: number) => String(i).padStart(24, "0");
  const cacheOf = new FolderCache(at, 1e9);
  for (let i = 0; i < 5; i++) await cacheOf.add(id(i), async (f) => writeFileSync(join(f, "x"), Buffer.alloc(1000)));
  await cacheOf.prune();
  for (let i = 0; i < 5; i++) {
    const age = new Date(Date.now() - (5 - i) * 3_600_000);
    utimesSync(cache.path(id(i)), age, age);
  }
  await cache.find(id(0));
  await cache.prune();
  expect([0, 1, 2, 3, 4].map((i) => existsSync(cache.path(id(i))))).toEqual([true, false, false, false, true]);
  expect(() => cache.path("../../etc")).toThrow();
});
