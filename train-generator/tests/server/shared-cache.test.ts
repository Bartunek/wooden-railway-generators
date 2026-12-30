import { spawn, type ChildProcess } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, expect, test } from "vitest";
import type { BuildResult } from "../../server/builds.ts";
import { FolderCache } from "../../server/files.ts";
import { writeFile } from "node:fs/promises";
import { root, spec, tempFolder } from "./helpers.ts";

const cache = tempFolder();
const running: ChildProcess[] = [];
afterAll(() => running.forEach((p) => p.kill()));

/** The real server in its own process, as `npm run server` starts it. */
const start = (): Promise<{ base: string; log: () => string }> => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, ["server/index.ts"], { cwd: root, env: { ...process.env, PORT: "0", TRAIN_CACHE: cache }, windowsHide: true });
  running.push(child);
  let log = "";
  for (const stream of [child.stdout, child.stderr])
    stream.setEncoding("utf8").on("data", (text: string) => {
      log += text;
      const base = /http:\/\/127\.0\.0\.1:\d+/.exec(log)?.[0];
      if (base && log.includes("is ready")) resolve({ base, log: () => log });
    });
  child.on("exit", (code) => reject(new Error(`the server stopped (${code}): ${log}`)));
});

test("two servers on one cache folder build the same vehicles at the same moment", async () => {
  const servers = await Promise.all([start(), start()]);
  for (const vehicle of [spec("tanker"), spec("tanker", { params: { wheelDiameter: 20 } }), spec("tanker", { params: { wheelDiameter: 19.5 } }), spec("boxcar")]) {
    const results = await Promise.all(servers.map(async ({ base }) => {
      const response = await fetch(`${base}/api/build`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spec: vehicle }) });
      expect(response.status, await response.clone().text()).toBe(200);
      const result = (await response.json()) as BuildResult;
      const glb = await fetch(base + result.glb);
      const edges = await fetch(base + result.edges);
      expect([glb.status, edges.status]).toEqual([200, 200]);
      return { id: result.id, parts: JSON.stringify(result.parts), size: (await glb.arrayBuffer()).byteLength };
    }));
    expect(results[0]).toEqual(results[1]);
  }
  // Exports share the designs folder.
  const exports = await Promise.all(servers.map(({ base }) => fetch(`${base}/api/export`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spec: spec("tanker"), target: "step" }) })));
  expect(exports.map((r) => r.status)).toEqual([200, 200]);
  for (const { log } of servers) expect(log()).not.toMatch(/failed|Error/i);
  for (const kind of ["builds", "designs"]) expect(readdirSync(join(cache, kind)).filter((n) => n.startsWith("tmp-"))).toEqual([]);
});

test("many writers of the same entry all get a complete one, also while the cache is cleaned", async () => {
  const at = tempFolder();
  const caches = [new FolderCache(at, 1), new FolderCache(at, 1)];
  for (let round = 0; round < 40; round++) {
    const id = round.toString(16).padStart(24, "0");
    const folders = await Promise.all(caches.flatMap((c) => [c, c, c]).map((c) => c.add(id, async (folder) => {
      await writeFile(join(folder, "a"), Buffer.alloc(200_000));
      await writeFile(join(folder, "b"), "b");
      void c.prune();
    })));
    for (const folder of folders) expect(readdirSync(folder).sort()).toEqual(["a", "b"]);
  }
});
