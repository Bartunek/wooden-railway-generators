/** Shared by the server tests. The readers here are written apart from the exporters, so that both would have to be wrong in the same way. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterAll } from "vitest";
import { BuildService } from "../../server/builds.ts";
import { exportPiece, type ExportFile } from "../../server/exports/index.ts";
import { createApi } from "../../server/http.ts";
import { createSpec, validateSpec, type SpecOverrides, type PieceSpec } from "../../shared/spec.ts";

export const root = join(import.meta.dirname, "../..");

export function tempFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "track-server-test-"));
  afterAll(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));
  return folder;
}

/** Export tests share built designs between files and runs. The key covers the complete script, so they are never out of date. */
export async function sharedService(): Promise<BuildService> {
  const service = new BuildService({ cacheDir: join(root, ".cache/test"), sessions: 1 });
  await service.start();
  afterAll(() => service.close());
  return service;
}

export async function listen(service: BuildService, web?: string): Promise<string> {
  const server = createApi({ service, ...(web ? { web } : {}) });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  afterAll(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export function spec(archetype: PieceSpec["archetype"], overrides: SpecOverrides = {}): PieceSpec {
  const made = createSpec(archetype, undefined, overrides);
  const result = validateSpec(made);
  if (!result.ok) throw new Error(`bad test spec: ${result.errors[0]!.message}`);
  return result.value;
}

/** Pieces that differ in every way that matters to the exporters. */
export const PIECES: [string, PieceSpec][] = [
  ["switch", spec("switch", { name: "Fern & <Söhne>" })],
  ["small switch, sockets, a corner cut free", spec("switch", { params: { length: 108, radius: 110 }, options: { endA: "peg", endB: "socket", endC: "socket" } })],
  ["end stop", spec("buffer")],
  ["level crossing", spec("roadcrossing")],
  ["ramp", spec("ramp")],
  ["plug", spec("plug")],
  ["support", spec("support")],
];

export const run = (service: BuildService, piece: PieceSpec, target: string, options?: object): Promise<ExportFile> => exportPiece(service, piece, target, options);

/** Unpacks with the system's own tar (bsdtar), not with our code. */
export function unzip(data: Buffer, folder = tempFolderNow()): Record<string, Buffer> {
  const archive = join(folder, "archive.zip");
  writeFileSync(archive, data);
  const tar = process.platform === "win32" ? join(process.env["SystemRoot"] ?? "C:\\Windows", "System32/tar.exe") : "bsdtar";
  const out = mkdtempSync(join(folder, "out-"));
  execFileSync(tar, ["-xf", archive, "-C", out]);
  const files: Record<string, Buffer> = {};
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const path = join(at, name);
      if (statSync(path).isDirectory()) walk(path);
      else files[relative(out, path).replaceAll("\\", "/")] = readFileSync(path);
    }
  };
  walk(out);
  rmSync(out, { recursive: true, force: true });
  return files;
}
let shared: string | undefined;
const tempFolderNow = (): string => (shared ??= mkdtempSync(join(tmpdir(), "track-server-test-")));
afterAll(() => { if (shared) rmSync(shared, { recursive: true, force: true, maxRetries: 5 }); });
