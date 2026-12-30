/** Turns specs into models: the cache, shared and cancellable builds, the fast warm route and the slow certain one. */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { buildCommands, buildFile, type BuildPlan, type PartInfo, type Vec3 } from "../model/index.ts";
import { build, findCli, MEASURE, readMeasure, rebuild, type BodyMeasure } from "../model/solidcraft.ts";
import type { Command } from "../model/types.ts";
import type { TrainSpec } from "../shared/spec.ts";
import { ApiError } from "./errors.ts";
import { FolderCache } from "./files.ts";
import { mergeGlb, readGlb, sharpEdges } from "./glb.ts";
import { SessionPool } from "./pool.ts";
import { split } from "./shards.ts";
import { fitsSmallPartsCylinder } from "./small-parts.ts";

export type Detail = "draft" | "fine";

export interface PartResult extends PartInfo {
  volume_mm3: number;
  bbox: { min: Vec3; max: Vec3 };
  closed: boolean;
}
export interface BuildResult {
  id: string;
  ms: number;
  cached: boolean;
  glb: string;
  edges: string;
  parts: PartResult[];
  warnings: string[];
}

/** A checked design file with the measured size of every body. */
export interface Design {
  spec: TrainSpec;
  plan: BuildPlan;
  sc: string;
  bodies: BodyMeasure[];
  /** Bodies that fit the small-parts cylinder of the toy safety rules. */
  small: string[];
  /** Set when the build needed the plan's nudge, see `RunResult`. */
  nudged?: number;
}

/** The result of one script: some of the bodies. */
interface Piece {
  glb: Buffer;
  edges: Record<string, number[][]>;
  bodies: BodyMeasure[];
}

const exportGlb = (path: string, detail: Detail): Command => ({ command: "file.export", params: { path, format: "glb", chord: CHORD[detail], hierarchy: false } });
const edgesOf = (glb: Buffer): Piece["edges"] => Object.fromEntries(readGlb(glb).map((m) => [m.name, sharpEdges(m)]));

/** Pieces kept in memory, about 0.3 MB each. */
const MAX_PIECES = 300;

/** Raise this when the files in the cache change their meaning. */
const FORMAT = 2;
const CHORD: Record<Detail, number> = { draft: 0.05, fine: 0.01 };
const MAX_JOBS = 40;

/** Work that several requests may wait for. It is cancelled when the last of them leaves. */
class Shared<T> {
  readonly #jobs = new Map<string, { promise: Promise<T>; abort: AbortController; waiting: number }>();
  get size(): number {
    return this.#jobs.size;
  }
  async run(key: string, signal: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    signal?.throwIfAborted();
    let job = this.#jobs.get(key);
    if (!job || job.abort.signal.aborted) {
      const abort = new AbortController();
      const started = { promise: work(abort.signal), abort, waiting: 0 };
      const done = () => { if (this.#jobs.get(key) === started) this.#jobs.delete(key); };
      started.promise.then(done, done);
      this.#jobs.set(key, (job = started));
    }
    const mine = job;
    mine.waiting++;
    let left = false;
    const leave = () => {
      if (left) return;
      left = true;
      if (--mine.waiting === 0) mine.abort.abort();
    };
    return new Promise<T>((resolve, reject) => {
      const gone = () => { leave(); reject(new ApiError(499, "cancelled", "The request was cancelled.")); };
      signal?.addEventListener("abort", gone, { once: true });
      mine.promise.then(resolve, reject).finally(() => { signal?.removeEventListener("abort", gone); left = true; });
    });
  }
}

interface ServiceOptions {
  cacheDir: string;
  /** Limit of the whole cache. Default 1 GB. */
  cacheBytes?: number;
  sessions?: number;
  /** Turn the warm route off, for comparison. */
  warm?: boolean;
}

export class BuildService {
  readonly #options: ServiceOptions;
  readonly #builds: FolderCache;
  readonly #designs: FolderCache;
  readonly #templates: FolderCache;
  readonly #building = new Shared<string>();
  readonly #designing = new Shared<string>();
  /** Least recently used first. */
  readonly #pieces = new Map<string, Piece>();
  #pool: SessionPool | null = null;
  #version: Promise<string> | null = null;

  constructor(options: ServiceOptions) {
    this.#options = options;
    const bytes = options.cacheBytes ?? 1e9;
    this.#builds = new FolderCache(join(options.cacheDir, "builds"), bytes * 0.5);
    this.#designs = new FolderCache(join(options.cacheDir, "designs"), bytes * 0.35);
    this.#templates = new FolderCache(join(options.cacheDir, "templates"), bytes * 0.15);
  }

  async start(): Promise<void> {
    for (const name of ["builds", "designs", "templates"]) await mkdir(join(this.#options.cacheDir, name), { recursive: true });
    await Promise.all([this.#builds, this.#designs, this.#templates].map((cache) => cache.clean()));
    await this.solidcraft().then(async () => (await this.#sessions()).warmUp(), () => {});
  }

  close(): void {
    this.#pool?.close();
  }

  /** Version and place of SolidCraft. Fails when it is missing, and looks again the next time. */
  async solidcraft(): Promise<{ version: string; path: string }> {
    const path = findCli();
    this.#version ??= promisify(execFile)(path, ["--version"], { windowsHide: true, timeout: 20_000 })
      .then(({ stdout, stderr }) => /\d+(\.\d+)+/.exec(stdout + stderr)?.[0] ?? "unknown");
    try {
      return { version: await this.#version, path };
    } catch (e) {
      this.#version = null;
      throw new ApiError(503, "solidcraft-missing", `SolidCraft was found but does not start: ${(e as Error).message}`);
    }
  }

  async #sessions(): Promise<SessionPool> {
    const { version } = await this.solidcraft();
    return (this.#pool ??= new SessionPool(this.#templates, version, this.#options.sessions ?? 6));
  }

  /** The complete script is part of the id, so any change of the generator makes new entries. */
  async #id(plan: BuildPlan, ...more: string[]): Promise<string> {
    const { version } = await this.solidcraft();
    return createHash("sha256").update(JSON.stringify([FORMAT, version, plan.commands, plan.parts, ...more])).digest("hex").slice(0, 24);
  }

  // ---------------------------------------------------------------- builds

  async build(spec: TrainSpec, detail: Detail, signal?: AbortSignal): Promise<BuildResult> {
    const started = performance.now();
    const plan = buildCommands(spec);
    const id = await this.#id(plan, detail);
    let folder = await this.#builds.find(id);
    const cached = folder !== null;
    if (!folder) {
      this.#admit();
      folder = await this.#building.run(id, signal, (s) => this.#builds.add(id, (target) => this.#make(spec, plan, detail, target, s)));
    }
    const { parts, warnings } = JSON.parse(await readFile(join(folder, "result.json"), "utf8")) as Pick<BuildResult, "parts" | "warnings">;
    return { id, ms: Math.round(performance.now() - started), cached, glb: `/api/builds/${id}/model.glb`, edges: `/api/builds/${id}/edges.json`, parts, warnings };
  }

  async file(id: string, name: "model.glb" | "edges.json"): Promise<string | null> {
    const folder = await this.#builds.find(id);
    return folder && join(folder, name);
  }

  #admit(): void {
    if (this.#building.size + this.#designing.size >= MAX_JOBS) throw new ApiError(503, "busy", "Too many models are being built. Try again in a moment.");
  }

  async #make(spec: TrainSpec, plan: BuildPlan, detail: Detail, folder: string, signal: AbortSignal): Promise<void> {
    const finish = async (pieces: Piece[], nudged?: number) => {
      const order = plan.parts.flatMap((p) => p.bodies);
      const edges = Object.assign({}, ...pieces.map((p) => p.edges)) as Record<string, number[][]>;
      for (const body of order) if (!edges[body]) throw new Error(`the model lacks the body "${body}"`);
      const parts = partResults(plan, pieces.flatMap((p) => p.bodies));
      await writeFile(join(folder, "model.glb"), mergeGlb(pieces.map((p) => p.glb), order));
      await writeFile(join(folder, "edges.json"), JSON.stringify({ bodies: edges }));
      await writeFile(join(folder, "result.json"), JSON.stringify({ parts, warnings: [
        ...parts.filter((p) => !p.closed).map((p) => `${p.label} is not a closed solid and cannot be made.`),
        ...(nudged ? [nudgeWarning(nudged)] : []),
      ] }));
    };
    const path = join(folder, "whole.glb");
    const glb = exportGlb(path, detail);
    const whole = async (bodies: BodyMeasure[], nudged?: number) => {
      const file = await readFile(path);
      await rm(path);
      await finish([{ glb: file, edges: edgesOf(file), bodies }], nudged);
    };
    if (detail === "fine") {
      const design = await this.design(spec, signal);
      await rebuild(design.sc, {}, { after: [glb], signal });
      return whole(design.bodies, design.nudged);
    }
    if (this.#options.warm !== false)
      try {
        const pool = await this.#sessions();
        const scripts = split(plan) ?? [plan.commands];
        const pieces = await Promise.all(scripts.map((commands, i) => this.#piece(pool, commands, plan, join(folder, `${i}.glb`), signal)));
        return await finish(pieces);
      } catch (e) {
        if (signal.aborted) throw e;
        console.warn(`Warm build failed, building from scratch: ${(e as Error).message.slice(0, 300)}`);
      }
    const { results, nudged } = await build(plan, { after: [glb, MEASURE], signal });
    await whole(readMeasure(results[1]), nudged);
  }

  /** Runs one script of a split vehicle, or remembers its result. */
  async #piece(pool: SessionPool, commands: Command[], plan: BuildPlan, path: string, signal: AbortSignal): Promise<Piece> {
    const key = createHash("sha256").update(JSON.stringify(commands)).digest("hex");
    const known = this.#pieces.get(key);
    if (known) {
      this.#pieces.delete(key);
      this.#pieces.set(key, known);
      return known;
    }
    const mine = new Set(commands.filter((c) => c.command === "appearance.assign").flatMap((c) => c.params["bodies"] as string[]));
    const { command, params } = exportGlb(path, "draft");
    const bodies = await pool.use(commands, signal, async (session) => {
      await session.run(command, params);
      return readMeasure(await session.run("inspect.measure", { bodies: plan.parts.map((p) => p.body).filter((b) => mine.has(b)) }));
    });
    const glb = await readFile(path);
    await rm(path);
    const piece = { glb, edges: edgesOf(glb), bodies };
    this.#pieces.set(key, piece);
    if (this.#pieces.size > MAX_PIECES) this.#pieces.delete(this.#pieces.keys().next().value!);
    return piece;
  }

  // ---------------------------------------------------------------- designs

  /** A .sc built from scratch with every feature checked. All exports start from it. */
  async design(spec: TrainSpec, signal?: AbortSignal): Promise<Design> {
    const plan = buildCommands(spec);
    const id = await this.#id(plan, "design with ranges");
    let folder = await this.#designs.find(id);
    if (!folder) {
      this.#admit();
      folder = await this.#designing.run(id, signal, (s) => this.#designs.add(id, async (target) => {
        const mesh = join(target, "mesh.glb");
        const { results, nudged } = await build(buildFile(spec), { save: join(target, "design.sc"), after: [MEASURE, exportGlb(mesh, "draft")], signal: s });
        const bodies = readMeasure(results[0]);
        const open = bodies.filter((b) => !b.closed);
        if (open.length) throw new ApiError(500, "build-failed", `SolidCraft made an open shape: ${open.map((b) => b.name).join(", ")}. Change the last value you edited.`);
        const small = readGlb(await readFile(mesh)).filter(fitsSmallPartsCylinder).map((m) => m.name);
        await rm(mesh);
        await writeFile(join(target, "bodies.json"), JSON.stringify({ bodies, small, ...(nudged ? { nudged } : {}) }));
      }));
    }
    return { spec, plan, sc: join(folder, "design.sc"), ...(JSON.parse(await readFile(join(folder, "bodies.json"), "utf8")) as Pick<Design, "bodies" | "small" | "nudged">) };
  }
}

/** The lumps of a load had to be made a little smaller, because the geometry kernel stumbled on a chance coincidence. */
const nudgeWarning = (factor: number): string => `The lumps of the load were made ${Math.round((1 - factor) * 1000) / 10} % smaller than planned, because SolidCraft could not join them otherwise. Nothing else changed.`;

function partResults(plan: BuildPlan, bodies: BodyMeasure[]): PartResult[] {
  return plan.parts.map((part) => {
    const body = bodies.find((b) => b.name === part.body);
    if (!body || !(body.volume > 0)) throw new Error(`the body "${part.body}" has no volume`);
    return { ...part, volume_mm3: body.volume, bbox: { min: body.min, max: body.max }, closed: body.closed };
  });
}
