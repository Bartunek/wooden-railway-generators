/** The HTTP side: only local requests, JSON in, files out. */
import { createReadStream, existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { validateConsist, validateSpec, type Result } from "../shared/spec.ts";
import type { BuildResult, BuildService } from "./builds.ts";
import { ApiError, toApiError } from "./errors.ts";
import { exportTrain, exportVehicle, listExports, type ExportFile } from "./exports/index.ts";
import { Patience } from "./patience.ts";

const BODY_LIMIT = 1024 * 1024;
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff",
  ".wasm": "application/wasm", ".glb": "model/gltf-binary", ".hdr": "application/octet-stream", ".txt": "text/plain; charset=utf-8", ".map": "application/json",
};

export interface HttpOptions {
  service: BuildService;
  /** Folder of the built web app, served when it exists. */
  web?: string;
  /** Set on a public web server: any host name is fine then, but still only requests from the app's own pages. */
  hosted?: boolean;
  /** Set together with `hosted`: answers slow requests with 202 and a job number. */
  patience?: Patience<Answer>;
}

type Answer = { built: BuildResult } | { file: ExportFile };

export function createApi(options: HttpOptions): Server {
  const server = createServer((request, response) => {
    handle(options, request, response).catch((error: unknown) => {
      // Nobody is there to read the answer any more.
      if (response.destroyed) return;
      const { status, code, message, details } = toApiError(error);
      if (response.headersSent) return void response.destroy();
      send(response, status, { error: { code, message, ...(details === undefined ? {} : { details }) } });
    });
  });
  server.requestTimeout = 30_000;
  return server;
}

async function handle(options: HttpOptions, request: IncomingMessage, response: ServerResponse): Promise<void> {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  const { service, hosted = false } = options;
  refuseForeign(request, hosted);
  const path = (request.url ?? "/").split(/[?#]/, 1)[0]!;
  if (!path.startsWith("/")) throw new ApiError(400, "address", "This is not an address on this server.");
  const method = request.method ?? "GET";

  // A client that goes away stops waiting for its build.
  const gone = new AbortController();
  response.on("close", () => { if (!response.writableFinished) gone.abort(); });

  if (!path.startsWith("/api/")) return page(options, method, path, response);
  const route = `${method === "HEAD" ? "GET" : method} ${path}`;
  if (route === "GET /api/health") {
    try {
      const { version, path: cli } = await service.solidcraft();
      return send(response, 200, { ok: true, solidcraft: { found: true, version, ...(hosted ? {} : { path: cli }) } });
    } catch (e) {
      return send(response, 200, { ok: false, solidcraft: { found: false, version: null }, message: (e as Error).message });
    }
  }
  const answer = async (work: (signal: AbortSignal) => Promise<Answer>) => reply(response, await (options.patience ? options.patience.start(work, gone.signal) : work(gone.signal)));
  if (route === "GET /api/exports") return send(response, 200, listExports());
  if (route === "POST /api/build") {
    const body = await readJson(request, ["spec", "detail"]);
    const detail = body["detail"] ?? "draft";
    if (detail !== "draft" && detail !== "fine") throw new ApiError(422, "invalid", '"detail" must be "draft" or "fine".', [{ path: "detail", code: "enum", message: 'Must be "draft" or "fine".' }]);
    const spec = valid(validateSpec(body["spec"]));
    return answer(async (signal) => ({ built: await service.build(spec, detail, signal) }));
  }
  if (route === "POST /api/export") {
    const body = await readJson(request, ["spec", "target", "options"]);
    const spec = valid(validateSpec(body["spec"]));
    return answer(async (signal) => ({ file: await exportVehicle(service, spec, body["target"], body["options"], signal) }));
  }
  if (route === "POST /api/export-train") {
    const body = await readJson(request, ["consist", "target", "options"]);
    const consist = valid(validateConsist(body["consist"]));
    return answer(async (signal) => ({ file: await exportTrain(service, consist, body["target"], body["options"], signal) }));
  }
  const job = /^GET \/api\/jobs\/([0-9a-f-]{36})$/.exec(route);
  if (job && options.patience) {
    const asked = options.patience.ask(job[1]!, gone.signal);
    if (!asked) throw new ApiError(404, "not-found", "This work was given up. Start it again.");
    return reply(response, await asked);
  }
  const file = /^GET \/api\/builds\/([0-9a-f]{24})\/(model\.glb|edges\.json)$/.exec(route);
  if (file) {
    const found = await service.file(file[1]!, file[2] as "model.glb" | "edges.json");
    if (!found) throw new ApiError(404, "not-found", "This model is no longer in the cache. Build it again.");
    // The id stands for the content, so it never changes.
    return sendFile(response, found, method, "private, max-age=31536000, immutable");
  }
  const known = ["/api/health", "/api/exports", "/api/build", "/api/export", "/api/export-train"].includes(path);
  throw known ? new ApiError(405, "method", `${method} is not possible here.`) : new ApiError(404, "not-found", "There is nothing at this address.");
}

/**
 * Stops other web sites, and pages on other ports of this computer, from using this server through the user's browser, also with
 * a DNS name that points here. The app is served from here, and Vite's proxy presents itself as this server, so nothing else is needed.
 */
function refuseForeign(request: IncomingMessage, hosted: boolean): void {
  const { host = "", origin } = request.headers;
  if (!hosted && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i.test(host)) throw new ApiError(403, "forbidden-host", "This server only answers on localhost.");
  const site = request.headers["sec-fetch-site"];
  const foreign = origin !== undefined ? origin.toLowerCase() !== `${hosted ? "https" : "http"}://${host.toLowerCase()}` : site !== undefined && site !== "same-origin" && site !== "none" && request.headers["sec-fetch-mode"] !== "navigate";
  if (foreign) throw new ApiError(403, "forbidden-origin", "Only the app itself may use this server. Requests from other pages are refused.");
}

async function readJson(request: IncomingMessage, keys: string[]): Promise<Record<string, unknown>> {
  if (!/^application\/json\s*(;|$)/i.test(request.headers["content-type"] ?? "")) throw new ApiError(415, "content-type", "Send JSON with the content type application/json.");
  const tooLarge = () => new ApiError(413, "too-large", "The request is larger than 1 MB.");
  if (Number(request.headers["content-length"] ?? 0) > BODY_LIMIT) throw tooLarge();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    if ((size += chunk.length) > BODY_LIMIT) throw tooLarge();
    chunks.push(chunk);
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ApiError(400, "json", "The request is not valid JSON.");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new ApiError(400, "json", "The request must be a JSON object.");
  const unknown = Object.keys(value).find((key) => !keys.includes(key));
  if (unknown !== undefined) throw new ApiError(400, "json", `The request has the unknown key "${unknown.slice(0, 40)}".`);
  return value as Record<string, unknown>;
}

function valid<T>(result: Result<T>): T {
  if (result.ok) return result.value;
  throw new ApiError(422, "invalid", result.errors[0]?.message ?? "The document is not valid.", result.errors);
}

function send(response: ServerResponse, status: number, body: unknown): void {
  const data = Buffer.from(JSON.stringify(body));
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": data.length, "Cache-Control": "no-store", ...(status === 413 ? { Connection: "close" } : {}) });
  response.end(data);
}

function reply(response: ServerResponse, answer: Answer | { job: string }): void {
  if ("job" in answer) send(response, 202, answer);
  else if ("built" in answer) send(response, 200, answer.built);
  else download(response, answer.file);
}

function download(response: ServerResponse, { name, type, data, warnings }: ExportFile): void {
  response.writeHead(200, {
    "Content-Type": type,
    "Content-Length": data.length,
    // `name` holds only ASCII letters, digits, dots and dashes.
    "Content-Disposition": `attachment; filename="${name}"`,
    "Cache-Control": "no-store",
    ...(warnings.length ? { "X-Export-Warnings": encodeURIComponent(JSON.stringify(warnings)) } : {}),
  });
  response.end(data);
}

async function sendFile(response: ServerResponse, path: string, method: string, cache: string): Promise<void> {
  const { size } = await stat(path);
  response.writeHead(200, { "Content-Type": TYPES[extname(path)] ?? "application/octet-stream", "Content-Length": size, "Cache-Control": cache });
  if (method === "HEAD") return void response.end();
  await pipeline(createReadStream(path), response).catch(() => {});
}

/** The built web app. Unknown addresses without a file ending show its start page. */
async function page({ web }: HttpOptions, method: string, path: string, response: ServerResponse): Promise<void> {
  const missing = new ApiError(404, "not-found", "There is nothing at this address.");
  if (method !== "GET" && method !== "HEAD") throw new ApiError(405, "method", `${method} is not possible here.`);
  if (!web || !existsSync(join(web, "index.html"))) throw path === "/" ? new ApiError(404, "no-web-app", "The web app is not built. Run npm start, or npm run dev.") : missing;
  let name: string;
  try {
    name = decodeURIComponent(path);
  } catch {
    throw missing;
  }
  const root = resolve(web);
  const file = resolve(root, `.${name}`);
  if (/[\0\\:]/.test(name) || (file !== root && !file.startsWith(root + sep))) throw missing;
  const isFile = file !== root && (await stat(file).then((s) => s.isFile(), () => false));
  if (!isFile && extname(name)) throw missing;
  await sendFile(response, isFile ? file : join(root, "index.html"), method, isFile && name.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
}
