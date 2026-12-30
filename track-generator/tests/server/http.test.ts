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
    expect((await raw("GET", "/api/health", { Host: "127.0.0.1.evil.example:5184" })).status).toBe(403);
    expect((await raw("GET", "/api/health", { Host: "localhost:5184" })).status).toBe(200);
    expect((await raw("GET", "/api/health", { Host: "localhost:5184", Origin: "https://evil.example" })).status).toBe(403);
    expect((await raw("GET", "/api/health", { Host: "localhost:5184", Origin: "null" })).status).toBe(403);
    expect((await raw("GET", "/api/health", { Host: "localhost:5184", Origin: "http://localhost:5184" })).status).toBe(200);
    // Pages on other ports of this computer belong to other programs.
    for (const Origin of ["http://localhost:5183", "http://127.0.0.1:5184", "https://localhost:5184", "http://localhost"]) expect((await raw("GET", "/api/health", { Host: "localhost:5184", Origin })).status, Origin).toBe(403);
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
    const bad = await post("/api/build", { spec: { ...spec("switch"), params: { ...spec("switch").params, radius: 1e9 } } });
    expect(bad.status).toBe(422);
    expect(((await bad.json()) as { error: { details: { path: string }[] } }).error.details[0]!.path).toBe("params.radius");
    expect((await post("/api/build", { spec: spec("switch"), detail: "huge" })).status).toBe(422);
    expect((await post("/api/export", { spec: spec("switch"), target: "../x" })).status).toBe(422);
    expect((await post("/api/export", { spec: spec("switch"), target: "print-3mf", options: { bedX: 1 } })).status).toBe(422);
    expect((await post("/api/export", { spec: spec("switch"), target: "print-3mf", options: { quality: "'; rm" } })).status).toBe(422);
    expect((await post("/api/export", { spec: spec("switch"), target: "step", options: { nope: 1 } })).status).toBe(422);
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
  expect(exports.map((e) => e.target).sort()).toEqual(["blender", "cnc-layers", "cnc-profiles", "cnc-router", "glb", "print-3mf", "print-stl", "solidcraft", "step"]);
  for (const e of exports) {
    expect(e.label && e.description && e.extension && ["print", "cnc", "blender", "cad"].includes(e.category)).toBeTruthy();
    for (const o of e.options) expect(o.default).not.toBeUndefined();
  }
});

test("build, load, cache, share and cancel", async () => {
  const piece = spec("roadcrossing");
  const [a, b] = (await Promise.all([post("/api/build", { spec: piece }), post("/api/build", { spec: { ...piece, name: "Other name" } })]).then((r) => Promise.all(r.map((x) => x.json())))) as [BuildResult, BuildResult];
  expect(a.id).toBe(b.id); // built once: the name does not change the shape
  expect(a.parts.length).toBe(2);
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
  expect(edges["Track"]!.length).toBeGreaterThan(20);

  const again = (await (await post("/api/build", { spec: piece })).json()) as BuildResult;
  expect(again.cached).toBe(true);
  expect(again.ms).toBeLessThan(500);

  // Everybody leaves: the build ends, and the next one works.
  const other = spec("roadcrossing", { params: { roadWidth: 71 } });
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
    const job = post("/api/build", { spec: spec("roadcrossing", { params: { rampLength: 45 + i * 0.5 } }) }, { signal: control.signal });
    if (i === 11) answer = await job;
    else {
      job.catch(() => {});
      await new Promise((r) => setTimeout(r, 60));
      control.abort();
    }
  }
  const { parts } = (await answer!.json()) as BuildResult;
  expect(Math.max(...parts.map((p) => p.bbox.max[1]))).toBeCloseTo(70.5, 1);
});

test("exports name their file and list warnings; a layout is zipped once per different piece, twins counted together", async () => {
  const one = await post("/api/export", { spec: spec("buffer", { name: 'Ünï "x"; ../../a' }), target: "cnc-router" });
  expect(one.headers.get("content-disposition")).toMatch(/^attachment; filename="[a-z0-9-]+\.zip"$/);
  expect((JSON.parse(decodeURIComponent(one.headers.get("x-export-warnings")!)) as string[]).join()).toMatch(/not flat/);

  const [left, right] = ["left", "right"].map((hand) => spec("curve", { name: hand, options: { hand } }));
  const single = spec("curve", { options: { hand: "right", both: false } });
  const layout = { version: 1, name: "My layout", pieces: [{ spec: left, at: null }, { spec: right, at: { piece: 0, end: "B", own: "A" } }, { spec: { ...left, name: "Same again" }, at: null }, { spec: single, at: null }] };
  const all = await post("/api/export-layout", { layout, target: "step" });
  expect(all.status).toBe(200);
  const files = unzip(Buffer.from(await all.arrayBuffer()));
  expect(Object.keys(files).filter((n) => n.endsWith(".step")).length).toBe(2);
  const readme = files["README.txt"]!.toString();
  expect(readme).toMatch(/3 x 01-/);
  expect(readme).toMatch(/1 x 02-/);
  expect(readme).toMatch(/Turn these over before you lay them: piece 2\./);
  expect(await code(await post("/api/export-layout", { layout: { ...layout, pieces: [] }, target: "step" }))).toBe("invalid");
});

test("a kind that a machine cannot make gets a clear answer", async () => {
  const answer = await post("/api/export", { spec: spec("ramp"), target: "cnc-router" });
  expect(answer.status).toBe(422);
  expect(((await answer.json()) as { error: { message: string } }).error.message).toMatch(/cannot be cut from a flat board/);
});

test("without SolidCraft the answer says so", async () => {
  const before = process.env["SOLIDCRAFT_CLI"];
  process.env["SOLIDCRAFT_CLI"] = join(folder, "missing.exe");
  try {
    const health = (await (await fetch(`${base}/api/health`)).json()) as { ok: boolean; message: string };
    expect(health.ok).toBe(false);
    expect(health.message).toContain("does not exist");
    const build = await post("/api/build", { spec: spec("sbend") });
    expect(build.status).toBe(503);
    expect(await code(build)).toBe("solidcraft-missing");
  } finally {
    if (before === undefined) delete process.env["SOLIDCRAFT_CLI"];
    else process.env["SOLIDCRAFT_CLI"] = before;
  }
});
