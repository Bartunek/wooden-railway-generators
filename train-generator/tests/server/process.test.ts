/** The server as a process: starting, stopping and being killed. */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, expect, test } from "vitest";
import { root, spec, tempFolder } from "./helpers.ts";

const running: ChildProcess[] = [];
afterAll(() => running.forEach((p) => p.kill("SIGKILL")));

interface Running { child: ChildProcess; base: string }
const start = (env: Record<string, string>): Promise<Running> => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, ["server/index.ts"], { cwd: root, env: { ...process.env, PORT: "0", ...env }, windowsHide: true });
  running.push(child);
  let log = "";
  for (const stream of [child.stdout, child.stderr])
    stream.setEncoding("utf8").on("data", (text: string) => {
      log += text;
      const base = /http:\/\/127\.0\.0\.1:\d+/.exec(log)?.[0];
      if (base && log.includes("is ready")) resolve({ child, base });
    });
  child.on("exit", (code) => reject(new Error(`the server stopped (${code}): ${log}`)));
});
const kill = ({ child }: Running) => new Promise<void>((resolve) => { child.once("exit", () => resolve()); child.kill("SIGKILL"); });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test.for(["abc", "70000", "-1", "5174.5", "1e3"])("PORT=%s is explained in one line", (port) => {
  const { status, stderr, stdout } = spawnSync(process.execPath, ["server/index.ts"], { cwd: root, env: { ...process.env, PORT: port }, encoding: "utf8", timeout: 20_000 });
  expect(status).toBe(1);
  expect(stdout + stderr).toBe(`PORT must be a whole number from 0 to 65535, not "${port}".\n`);
});

test("a killed server's leftovers go at the next start, those of a running one stay", async () => {
  const [temp, cache] = [tempFolder(), tempFolder()];
  const env = { TEMP: temp, TMP: temp, TMPDIR: temp, TRAIN_CACHE: cache };
  // Folders of an earlier version, one old and one in use now
  for (const [name, hours] of [["train-export-Ab12Cd", 30], ["train-generator-Zz9900", 0], ["train-of-thought", 300]] as const) {
    mkdirSync(join(temp, name));
    writeFileSync(join(temp, name, "x"), "x");
    const when = new Date(Date.now() - hours * 3_600_000);
    utimesSync(join(temp, name), when, when);
  }
  const unfinished = () => ["builds", "designs", "templates"].flatMap((kind) => readdirSync(join(cache, kind)).filter((n) => n.startsWith("tmp-")));
  const export_ = (base: string, archetype: "steam" | "boxcar") => fetch(`${base}/api/export`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spec: spec(archetype), target: "cnc-profiles" }) }).then((r) => r.status, () => 0);

  const first = await start(env);
  const lost = export_(first.base, "steam");
  for (let i = 0; i < 200 && !unfinished().length; i++) await wait(20);
  expect(unfinished().length).toBeGreaterThan(0);
  await kill(first);
  expect(await lost).toBe(0);
  // SolidCraft may take a moment to notice that its parent is gone.
  await wait(3000);
  const own = (pid: number) => `train-server-${pid}`;
  const left = readdirSync(temp);
  expect(left).toContain(own(first.child.pid!));

  // The second server cleans up, and is itself busy when the third one starts.
  const second = await start(env);
  expect(unfinished()).toEqual([]);
  expect(readdirSync(temp).sort()).toEqual(["train-generator-Zz9900", "train-of-thought", own(second.child.pid!)].sort());
  const kept = export_(second.base, "boxcar");
  for (let i = 0; i < 200 && !unfinished().length; i++) await wait(20);
  const busy = unfinished();
  expect(busy.length).toBeGreaterThan(0);
  const third = await start(env);
  expect(existsSync(join(temp, own(second.child.pid!)))).toBe(true);
  expect(await kept).toBe(200);
  await Promise.all([kill(second), kill(third)]);
});

test("tests that need Python say why they are skipped", () => {
  const { stdout, stderr } = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "--config", "tests/server/vitest.config.ts", "tests/server/audit.test.ts", "-t", "lib3mf", "--reporter=verbose"], { cwd: root, env: { ...process.env, TRAIN_VENV: join(root, "no-such-folder") }, encoding: "utf8", timeout: 120_000 });
  const output = stdout + stderr;
  expect(output).toMatch(/SKIPPED: all tests with Blender 4\.2 LTS and lib3mf.*npm run setup:python/);
  expect(output).toMatch(/lib3mf reads the files in strict mode.*is missing: run npm run setup:python/s);
  expect(output).not.toMatch(/✓.*lib3mf/);
});
