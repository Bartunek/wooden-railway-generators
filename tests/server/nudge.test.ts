import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createSpec } from "../../shared/spec.ts";
import { BuildService } from "../../server/builds.ts";
import type { RunResult } from "../../model/solidcraft.ts";

// The real SolidCraft, but every build reports that it needed smaller lumps.
vi.mock("../../model/solidcraft.ts", async (original) => {
  const real = await original<typeof import("../../model/solidcraft.ts")>();
  return { ...real, build: async (...args: Parameters<typeof real.build>): Promise<RunResult> => ({ ...(await real.build(...args)), nudged: 0.985 }) };
});

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "train-nudge-"));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

test.each(["draft", "fine"] as const)("a %s model tells when its load was made with smaller lumps", async (detail) => {
  const service = new BuildService({ cacheDir: join(folder, detail), warm: false });
  await service.start();
  try {
    const spec = createSpec("gondola");
    const first = await service.build(spec, detail);
    expect(first.warnings).toEqual([expect.stringMatching(/1\.5 % smaller than planned/)]);
    // The warning stays with the cached model.
    expect(await service.build(spec, detail)).toMatchObject({ cached: true, warnings: first.warnings });
  } finally {
    service.close();
  }
});
