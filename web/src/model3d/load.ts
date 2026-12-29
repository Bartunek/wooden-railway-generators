/** Builds a vehicle on the server and turns the answer into three.js geometry. */
import * as THREE from "three";
import type { TrainSpec } from "../../../shared/spec.ts";
import { withName } from "../state/draft.ts";
import { getBuffer, getJson, postBuild } from "../api/client.ts";
import type { BuildResult, Detail, PartResult } from "../api/types.ts";
import type { EdgesFile, Prepared } from "./prepare.ts";
import type { Request } from "./worker.ts";

export interface BodyModel {
  name: string;
  part: PartResult;
  geometry: THREE.BufferGeometry;
  edges: Float32Array;
  silhouettes: Prepared["silhouettes"];
  box: THREE.Box3;
}
export interface VehicleModel {
  id: string;
  spec: TrainSpec;
  parts: PartResult[];
  warnings: string[];
  bodies: BodyModel[];
  box: THREE.Box3;
  dispose(): void;
}

let worker: Worker | null = null;
let jobs = 0;
const waiting = new Map<number, { resolve(parts: Prepared[]): void; reject(error: Error): void }>();

function prepare(glb: ArrayBuffer, edges: EdgesFile): Promise<Prepared[]> {
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<{ job: number; parts?: Prepared[]; error?: string }>) => {
      const job = waiting.get(data.job);
      waiting.delete(data.job);
      if (data.parts) job?.resolve(data.parts);
      else job?.reject(new Error(data.error));
    };
  }
  const job = ++jobs;
  return new Promise((resolve, reject) => {
    waiting.set(job, { resolve, reject });
    worker!.postMessage({ job, glb, edges } satisfies Request, [glb]);
  });
}

export async function loadVehicle(spec: TrainSpec, detail: Detail, signal: AbortSignal): Promise<VehicleModel> {
  const result: BuildResult = await postBuild(withName(spec), detail, signal);
  const [glb, edges] = await Promise.all([getBuffer(result.glb, signal), getJson<EdgesFile>(result.edges, signal)]);
  const prepared = await prepare(glb, edges);
  const bodies = prepared.flatMap((p): BodyModel[] => {
    const part = result.parts.find((x) => x.bodies.includes(p.name));
    if (!part) return [];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(p.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(p.normals, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(p.uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(p.indices, 1));
    geometry.addGroup(0, p.sideCount, 0);
    geometry.addGroup(p.sideCount, p.indices.length - p.sideCount, 1);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return [{ name: p.name, part, geometry, edges: p.edges, silhouettes: p.silhouettes, box: geometry.boundingBox!.clone() }];
  });
  if (bodies.length === 0) throw new Error("The model came back empty.");
  const box = bodies.reduce((b, body) => b.union(body.box), new THREE.Box3());
  return { id: result.id, spec, parts: result.parts, warnings: result.warnings, bodies, box, dispose: () => bodies.forEach((b) => b.geometry.dispose()) };
}

