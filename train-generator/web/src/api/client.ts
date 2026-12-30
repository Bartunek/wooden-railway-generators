import type { ConsistSpec, SpecIssue, TrainSpec } from "../../../shared/spec.ts";
import { ApiError, type BuildResult, type Detail, type ExportTarget, type Health } from "./types.ts";

/** True on the public web site, false when the app runs on the user's own computer. */
export const HOSTED = !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(globalThis.location?.hostname ?? "localhost");
const OFFLINE = HOSTED ? "The server does not answer. Try again in a moment." : "The local server does not answer. Is it still running?";

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ApiError("offline", "offline", OFFLINE);
  }
  // The public server gives slow work a number. Asking for it waits until the work is done, or for some seconds.
  if (res.status === 202) return call(`/api/jobs/${((await res.json()) as { job: string }).job}`, init.signal ? { signal: init.signal } : {});
  if (res.ok) return res;
  const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string; details?: unknown } } | null;
  // The dev proxy answers 5xx without a JSON error when the server is away.
  if (!body?.error) throw new ApiError("offline", "offline", OFFLINE);
  const { code = "failed", message = "Something went wrong on the server.", details } = body.error;
  throw new ApiError(res.status === 422 ? "refused" : "server", code, message, Array.isArray(details) ? (details as SpecIssue[]) : []);
}

const post = (path: string, body: unknown, signal?: AbortSignal) =>
  call(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), ...(signal ? { signal } : {}) });

export const getHealth = async (): Promise<Health> => (await call("/api/health")).json() as Promise<Health>;
export const getExports = async (): Promise<ExportTarget[]> => (await call("/api/exports")).json() as Promise<ExportTarget[]>;
export const postBuild = async (spec: TrainSpec, detail: Detail, signal: AbortSignal): Promise<BuildResult> => (await post("/api/build", { spec, detail }, signal)).json() as Promise<BuildResult>;
export const getBuffer = async (path: string, signal: AbortSignal): Promise<ArrayBuffer> => (await call(path, { signal })).arrayBuffer();
export const getJson = async <T>(path: string, signal: AbortSignal): Promise<T> => (await call(path, { signal })).json() as Promise<T>;

export interface ExportedFile {
  blob: Blob;
  name: string;
  warnings: string[];
}

export async function postExport(what: { spec: TrainSpec } | { consist: ConsistSpec }, target: string, options: Record<string, unknown>, signal: AbortSignal): Promise<ExportedFile> {
  const res = await post("consist" in what ? "/api/export-train" : "/api/export", { ...what, target, options }, signal);
  return { blob: await res.blob(), name: fileName(res.headers.get("content-disposition")) ?? "train", warnings: readWarnings(res.headers.get("x-export-warnings")) };
}

export function fileName(header: string | null): string | null {
  if (!header) return null;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded);
    } catch { /* fall through to the plain name */ }
  }
  return /filename="?([^";]+)"?/i.exec(header)?.[1] ?? null;
}

export function readWarnings(header: string | null): string[] {
  if (!header) return [];
  try {
    const list: unknown = JSON.parse(decodeURIComponent(header));
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
}

export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
