/**
 * Development stand-in for server/, used only until the real server is there: builds real models through model/, and
 * takes feature edges from the mesh. It has no caching rules, no origin checks and only a .sc export.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { join } from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { buildCommands } from "../../model/index.ts";
import { build, findCli, MEASURE, readMeasure } from "../../model/solidcraft.ts";
import { validateSpec } from "../../shared/spec.ts";

const CACHE = join(import.meta.dirname, "../../.cache/stub");
const done = new Map<string, Promise<unknown>>();

async function edgesOf(glb: Buffer): Promise<{ bodies: Record<string, number[][]> }> {
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(glb).buffer, "");
  scene.updateMatrixWorld(true);
  const bodies: Record<string, number[][]> = {};
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const pos = new THREE.EdgesGeometry(o.geometry as THREE.BufferGeometry, 20).getAttribute("position");
    const list = (bodies[o.userData["name"] ?? o.name] ??= []);
    const a = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 2)
      list.push([0, 1].flatMap((k) => { a.fromBufferAttribute(pos, i + k).applyMatrix4(o.matrixWorld).multiplyScalar(1000); return [a.x, -a.z, a.y]; }));
  });
  return { bodies };
}

async function make(id: string, body: unknown): Promise<unknown> {
  const spec = validateSpec(body);
  if (!spec.ok) throw Object.assign(new Error("Invalid"), { status: 422, details: spec.errors });
  await mkdir(CACHE, { recursive: true });
  const plan = buildCommands(spec.value);
  const glb = join(CACHE, `${id}.glb`);
  const { results, ms } = await build(plan, { outputs: [glb], save: join(CACHE, `${id}.sc`), after: [MEASURE] });
  const sizes = readMeasure(results[0]);
  return {
    id, ms, cached: false, glb: `/api/builds/${id}/model.glb`, edges: `/api/builds/${id}/edges.json`, warnings: [],
    parts: plan.parts.map((p) => { const m = sizes.find((b) => b.name === p.body)!; return { ...p, volume_mm3: m.volume, bbox: { min: m.min, max: m.max }, closed: m.closed }; }),
  };
}

const json = (res: ServerResponse, status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));

createServer(async (req, res) => {
  const url = req.url ?? "/";
  try {
    if (url === "/api/health") return json(res, 200, { ok: true, solidcraft: { found: true, version: "stub", path: findCli() } });
    if (url === "/api/exports") return json(res, 200, [{ target: "solidcraft", label: "SolidCraft design", description: "The editable model.", category: "cad", extension: "sc", options: [] }]);
    const file = /^\/api\/builds\/([0-9a-f]+)\/(model\.glb|edges\.json)$/.exec(url);
    if (file) {
      const glb = await readFile(join(CACHE, `${file[1]}.glb`));
      return file[2] === "model.glb" ? res.writeHead(200, { "content-type": "model/gltf-binary" }).end(glb) : json(res, 200, await edgesOf(glb));
    }
    let text = "";
    for await (const chunk of req) text += String(chunk);
    if (req.method === "POST" && url === "/api/build") {
      const { spec } = JSON.parse(text) as { spec: unknown };
      const id = createHash("sha256").update(JSON.stringify(spec)).digest("hex").slice(0, 24);
      if (!done.has(id)) done.set(id, make(id, spec));
      return json(res, 200, await done.get(id)!.catch((e) => { done.delete(id); throw e; }));
    }
    if (req.method === "POST" && url === "/api/export") {
      const { spec } = JSON.parse(text) as { spec: unknown };
      const id = createHash("sha256").update(JSON.stringify(spec)).digest("hex").slice(0, 24);
      await (done.get(id) ?? make(id, spec));
      return res.writeHead(200, { "content-disposition": `attachment; filename="train.sc"` }).end(await readFile(join(CACHE, `${id}.sc`)));
    }
    json(res, 404, { error: { code: "not-found", message: "Not in the stub." } });
  } catch (e) {
    const { status = 500, details } = e as { status?: number; details?: unknown };
    json(res, status, { error: { code: status === 422 ? "invalid" : "failed", message: (e as Error).message, details } });
  }
}).listen(Number(process.env["PORT"] ?? 5174), "127.0.0.1", () => console.log("stub on 5174"));
