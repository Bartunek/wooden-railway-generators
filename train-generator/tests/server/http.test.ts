import { mkdirSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { BuildService, type BuildResult } from "../../server/builds.ts";
import { listen, spec, tempFolder, unzip } from "./helpers.ts";

const folder = tempFolder();
const service = new BuildService({ cacheDir: join(folder, "cache"), sessions: 4 });
await service.start();
afterAll(() => service.close());
mkdirSync(join(folder, "web/assets"), { recursive: true });
writeFileSync(join(folder, "web/index.html"), "<title>app</title>");
writeFileSync(join(folder, "web/assets/a.js"), "1");
writeFileSync(join(folder, "secret.txt"), "secret");
const base = await listen(service, join(folder, "web"));

const post = (path: string, body: unknown, init: RequestInit = {}) =>
  fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body), ...init });
/** fetch refuses to set Host and to send odd paths, so this goes one level lower. */
const raw = (method: string, path: string, headers: Record<string, string> = {}, body = ""): Promise<{ status: number; text: string }> =>
  new Promise((resolve, reject) => {
    const { hostname, port } = new URL(base);
    const r = request({ hostname, port, method, path, headers }, (response) => {
      let text = "";
      response.setEncoding("utf8").on("data", (d: string) => (text += d)).on("end", () => resolve({ status: response.statusCode!, text }));
    });
    r.on("error", reject);
    r.end(body);
  });
const code = async (r: Response) => ((await r.json()) as { error: { code: string } }).error.code;

describe("who may ask", () => {
  test("only local hosts and origins", async () => {
    expect((await raw("GET", "/api/health", { Host: "evil.example" })).status).toBe(403);
    expect((await raw("GET", "/api/health", { Host: "127.0.0.1.evil.example:5174" })).status).toBe(403);
    expect((await raw("GET", "/api/health", { Host: "localhost:5174" })).status).toBe(200);
    expect((await raw("GET", "/api/health", { Host: "localhost:5174", Origin: "https://evil.example" })).status).toBe(403);
    expect((await raw("GET", "/api/health", { Host: "localhost:5174", Origin: "null" })).status).toBe(403);
    expect((await raw("GET", "/api/health", { Host: "localhost:5174", Origin: "http://localhost:5174" })).status).toBe(200);
    // Pages on other ports of this computer belong to other programs.
    for (const Origin of ["http://localhost:5173", "http://127.0.0.1:5174", "https://localhost:5174", "http://localhost"]) expect((await raw("GET", "/api/health", { Host: "localhost:5174", Origin })).status, Origin).toBe(403);
    expect((await raw("GET", "/api/health", { "Sec-Fetch-Site": "same-site", "Sec-Fetch-Mode": "no-cors" })).status).toBe(403);
    expect((await raw("GET", "/api/health", { "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors" })).status).toBe(200);
    expect((await raw("GET", "/api/health", { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "no-cors" })).status).toBe(403);
  });
  test("posts need the JSON type, so a form on another site cannot send them", async () => {
    expect((await post("/api/build", "{}", { headers: { "Content-Type": "text/plain" } })).status).toBe(415);
  });
});

describe("bad requests", () => {
  test("odd addresses get an answer, not a crash", async () => {
    for (const path of ["//", "//x", "///", "//evil.example/", "/?", "/?a=//", "//?x"]) {
      const { status, text } = await raw("GET", path);
      expect(status, path).toBeLessThan(500);
      expect(text, path).not.toMatch(/internal|\.ts/);
    }
    expect((await raw("GET", "http://evil.example/api/health")).status).toBe(400);
  });
  test("answers say what is wrong", async () => {
    expect((await post("/api/build", "{")).status).toBe(400);
    expect((await post("/api/build", "[]")).status).toBe(400);
    expect((await post("/api/build", { spec: {}, extra: 1 })).status).toBe(400);
    const bad = await post("/api/build", { spec: { ...spec("steam"), params: { ...spec("steam").params, wheelbase: 1e9 } } });
    expect(bad.status).toBe(422);
    expect(((await bad.json()) as { error: { details: { path: string }[] } }).error.details[0]!.path).toBe("params.wheelbase");
    expect((await post("/api/build", { spec: spec("steam"), detail: "huge" })).status).toBe(422);
    expect((await post("/api/export", { spec: spec("steam"), target: "../x" })).status).toBe(422);
    expect((await post("/api/export", { spec: spec("steam"), target: "print-3mf", options: { bedX: 1 } })).status).toBe(422);
    expect((await post("/api/export", { spec: spec("steam"), target: "print-3mf", options: { quality: "'; rm" } })).status).toBe(422);
    expect((await post("/api/export", { spec: spec("steam"), target: "step", options: { nope: 1 } })).status).toBe(422);
    expect((await fetch(`${base}/api/build`)).status).toBe(405);
    expect((await fetch(`${base}/api/nothing`)).status).toBe(404);
  });
  test("large bodies are refused", async () => {
    const big = await post("/api/build", { spec: "x".repeat(1_100_000) }).catch(() => null);
    if (big) expect(big.status).toBe(413);
  });
  test("no way out of the served folders", async () => {
    for (const path of ["/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/..%5csecret.txt", "/assets/../../secret.txt", "/%00", "/api/builds/../../secret.txt", "/api/builds/..%2f..%2fx/model.glb", "/C:/Windows/win.ini", "/%"])
      expect((await raw("GET", path)).text, path).not.toContain("secret");
    expect((await raw("GET", "/api/builds/000000000000000000000000/model.glb")).status).toBe(404);
    expect((await raw("GET", "/")).text).toContain("app");
    expect((await raw("GET", "/some/page")).text).toContain("app");
    expect((await raw("GET", "/assets/a.js")).text).toBe("1");
    expect((await raw("GET", "/assets/missing.js")).status).toBe(404);
  });
});

test("health and the list of exports", async () => {
  const health = (await (await fetch(`${base}/api/health`)).json()) as { ok: boolean; solidcraft: { found: boolean; version: string } };
  expect(health.ok && health.solidcraft.found && /^\d+\.\d+/.test(health.solidcraft.version)).toBe(true);
  const exports = (await (await fetch(`${base}/api/exports`)).json()) as { target: string; label: string; description: string; category: string; extension: string; options: { key: string; default: unknown; type: string }[] }[];
  expect(exports.map((e) => e.target).sort()).toEqual(["blender", "cnc-lathe", "cnc-layers", "cnc-profiles", "glb", "print-3mf", "print-stl", "solidcraft", "step"]);
  for (const e of exports) {
    expect(e.label && e.description && e.extension && ["print", "cnc", "blender", "cad"].includes(e.category)).toBeTruthy();
    for (const o of e.options) expect(o.default).not.toBeUndefined();
  }
});

test("build, load, cache, share and cancel", async () => {
  const vehicle = spec("boxcar");
  const [a, b] = (await Promise.all([post("/api/build", { spec: vehicle }), post("/api/build", { spec: { ...vehicle, name: "Other name" } })]).then((r) => Promise.all(r.map((x) => x.json())))) as [BuildResult, BuildResult];
  expect(a.id).toBe(b.id); // built once: the name does not change the shape
  expect(a.parts.length).toBeGreaterThan(5);
  expect(a.parts.every((p) => p.closed && p.volume_mm3 > 0 && p.bbox.max[2] > p.bbox.min[2])).toBe(true);
  const glb = Buffer.from(await (await fetch(base + a.glb)).arrayBuffer());
  expect(glb.toString("latin1", 0, 4)).toBe("glTF");
  expect(glb.readUInt32LE(8)).toBe(glb.length);
  const nodes = (JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12))) as { nodes: { name: string }[] }).nodes.map((n) => n.name);
  const edges = ((await (await fetch(base + a.edges)).json()) as { bodies: Record<string, number[][]> }).bodies;
  const bodies = a.parts.flatMap((p) => p.bodies);
  expect(nodes.filter((n) => bodies.includes(n)).sort()).toEqual([...bodies].sort());
  expect(Object.keys(edges).sort()).toEqual([...bodies].sort());
  // Edges are in model mm and inside the part's box.
  for (const part of a.parts)
    for (const line of edges[part.body]!)
      line.forEach((v, i) => expect(v >= part.bbox.min[i % 3]! - 0.06 && v <= part.bbox.max[i % 3]! + 0.06).toBe(true));
  expect(edges["Body"]!.length).toBeGreaterThan(20);

  const again = (await (await post("/api/build", { spec: vehicle })).json()) as BuildResult;
  expect(again.cached).toBe(true);
  expect(again.ms).toBeLessThan(500);

  // Everybody leaves: the build ends, and the next one works.
  const other = spec("boxcar", { params: { bodyWidth: 35 } });
  const leave = new AbortController();
  const left = post("/api/build", { spec: other }, { signal: leave.signal }).catch((e: Error) => e.name);
  setTimeout(() => leave.abort(), 50);
  expect(await left).toBe("AbortError");
  const back = (await (await post("/api/build", { spec: other })).json()) as BuildResult;
  expect(back.parts.length).toBe(a.parts.length);
});

test("a slider drag: old requests are dropped, the last one is answered and right", async () => {
  let answer: Response | undefined;
  for (let i = 0; i < 12; i++) {
    const control = new AbortController();
    const job = post("/api/build", { spec: spec("boxcar", { params: { height: 46 + i * 0.5 } }) }, { signal: control.signal });
    if (i === 11) answer = await job;
    else {
      job.catch(() => {});
      await new Promise((r) => setTimeout(r, 60));
      control.abort();
    }
  }
  const { parts } = (await answer!.json()) as BuildResult;
  expect(Math.max(...parts.map((p) => p.bbox.max[2]))).toBeGreaterThanOrEqual(51.4);
});

test("exports name their file and list warnings; a train is zipped once per different vehicle", async () => {
  const steam = spec("steam", { name: 'Ünï "x"; ../../a' });
  const one = await post("/api/export", { spec: steam, target: "print-3mf", options: { bedX: 110, bedY: 80 } });
  expect(one.headers.get("content-disposition")).toMatch(/^attachment; filename="[a-z0-9-]+\.3mf"$/);
  const warnings = JSON.parse(decodeURIComponent(one.headers.get("x-export-warnings")!)) as string[];
  expect(warnings.join()).toMatch(/plates/);

  const wagon = spec("boxcar");
  const consist = { version: 1, name: "My train", vehicles: [steam, wagon, { ...wagon, name: "Same again" }] };
  const train = await post("/api/export-train", { consist, target: "step" });
  expect(train.status).toBe(200);
  const files = unzip(Buffer.from(await train.arrayBuffer()));
  expect(Object.keys(files).filter((n) => n.endsWith(".step")).length).toBe(2);
  const readme = files["README.txt"]!.toString();
  expect(readme).toMatch(/1 x 01-/);
  expect(readme).toMatch(/2 x 02-/);
  expect(await code(await post("/api/export-train", { consist: { ...consist, vehicles: [] }, target: "step" }))).toBe("invalid");
});

test("without SolidCraft the answer says so", async () => {
  const before = process.env["SOLIDCRAFT_CLI"];
  process.env["SOLIDCRAFT_CLI"] = join(folder, "missing.exe");
  try {
    const health = (await (await fetch(`${base}/api/health`)).json()) as { ok: boolean; message: string };
    expect(health.ok).toBe(false);
    expect(health.message).toContain("does not exist");
    const build = await post("/api/build", { spec: spec("tanker") });
    expect(build.status).toBe(503);
    expect(await code(build)).toBe("solidcraft-missing");
  } finally {
    if (before === undefined) delete process.env["SOLIDCRAFT_CLI"];
    else process.env["SOLIDCRAFT_CLI"] = before;
  }
});
