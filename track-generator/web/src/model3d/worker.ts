import { prepare, type EdgesFile } from "./prepare.ts";

export interface Request {
  job: number;
  glb: ArrayBuffer;
  edges: EdgesFile;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = ({ data }: MessageEvent<Request>) => {
  try {
    const parts = prepare(data.glb, data.edges);
    scope.postMessage({ job: data.job, parts }, parts.flatMap((p) => [p.positions, p.normals, p.uvs, p.indices, p.edges, p.silhouettes.ends, p.silhouettes.normals].map((a) => a.buffer as ArrayBuffer)));
  } catch (error) {
    scope.postMessage({ job: data.job, error: error instanceof Error ? error.message : String(error) });
  }
};
