/**
 * Runs solidcraft-cli, always headless and never through a shell. Each run is its own process, so the user's open
 * SolidCraft window is never touched. Set SOLIDCRAFT_CLI to use another executable.
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { BuildPlan, Command, Vec3 } from "./types.ts";

export type SolidCraftFailure = "not-found" | "timeout" | "aborted" | "step" | "failed";

export class SolidCraftError extends Error {
  override name = "SolidCraftError";
  readonly kind: SolidCraftFailure;
  /** The failing step, when a command of the script failed. Indexes count from 0 in the commands that were run. */
  readonly step: { index: number; command: string; feature: string | null } | null;
  readonly stderr: string;
  constructor(kind: SolidCraftFailure, message: string, o: { step?: SolidCraftError["step"]; stderr?: string } = {}) {
    super(message);
    this.kind = kind;
    this.step = o.step ?? null;
    this.stderr = o.stderr ?? "";
  }
}

export interface RunOptions {
  /** Files to write. The extension decides the format: .glb, .step, .stl, .3mf, .obj. They hold the whole assembly. */
  outputs?: string[];
  /** Also save the parametric design here (.sc). */
  save?: string;
  /** Chord tolerance in mm for .stl, .3mf and .obj outputs. Default: SolidCraft's standard quality. */
  chord?: number;
  /** Fewest triangles for .stl, .3mf and .obj outputs. Default true. */
  compact?: boolean;
  /** Commands to run after the model is built, such as `file.export` or `inspect.measure`. Their results are returned. */
  after?: Command[];
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface RunResult {
  /** Results of the `after` commands, in order. */
  results: unknown[];
  ms: number;
  /** Set when `build` needed the plan's `nudge`: the factor its parameter was multiplied by. */
  nudged?: number;
}

export interface BodyMeasure {
  name: string;
  closed: boolean;
  volume: number;
  min: Vec3;
  max: Vec3;
}

const DEFAULT_TIMEOUT = 120_000;

/** Path of the SolidCraft command line program. */
export function findCli(): string {
  const chosen = process.env["SOLIDCRAFT_CLI"];
  if (chosen) {
    if (existsSync(chosen)) return chosen;
    throw new SolidCraftError("not-found", `SOLIDCRAFT_CLI points to a file that does not exist: ${chosen}`);
  }
  const name = process.platform === "win32" ? "solidcraft-cli.exe" : "solidcraft-cli";
  const folders = [...(process.env["PATH"] ?? "").split(delimiter), join(process.env["ProgramFiles"] ?? "C:\\Program Files", "SolidCraft")];
  const found = folders.filter(Boolean).map((folder) => join(folder, name)).find((path) => existsSync(path));
  if (!found) throw new SolidCraftError("not-found", "SolidCraft was not found. Install it, or set SOLIDCRAFT_CLI to the path of solidcraft-cli.");
  return found;
}

// ---------------------------------------------------------------- queue

let limit = Math.max(1, Math.min(8, Math.floor(availableParallelism() / 2)));
let running = 0;
const waiting: (() => void)[] = [];

/** How many SolidCraft processes may run at once. */
export function setConcurrency(count: number): void {
  limit = Math.max(1, Math.floor(count));
}

async function queued<T>(work: () => Promise<T>): Promise<T> {
  while (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
  running++;
  try {
    return await work();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

// ---------------------------------------------------------------- one run

interface Job extends RunOptions {
  commands: Command[];
  from?: string;
  params?: Record<string, number>;
  /** How many leading commands to leave out of the results. */
  skip: number;
}

const run = (job: Job): Promise<RunResult> =>
  queued(async () => {
    if (job.signal?.aborted) throw new SolidCraftError("aborted", "The SolidCraft run was cancelled.");
    const cli = findCli();
    const folder = await mkdtemp(join(tmpdir(), "train-generator-"));
    const started = performance.now();
    try {
      const [script, report, values] = ["script.json", "report.json", "params.json"].map((file) => join(folder, file)) as [string, string, string];
      const outputs = job.outputs ?? [];
      const args = ["run", script, "--results", "--json-out", report];
      await writeFile(script, JSON.stringify({ commands: job.commands }));
      if (job.from) args.push("--in", job.from);
      if (job.params) {
        await writeFile(values, JSON.stringify(Object.fromEntries(Object.entries(job.params).map(([key, value]) => [key, String(value)]))));
        args.push("--params-file", values);
      }
      for (const file of outputs) args.push("--out", file);
      if (job.save) args.push("--save", job.save);
      if (outputs.some((file) => /\.(stl|3mf|obj)$/i.test(file))) {
        if (job.chord !== undefined) args.push("--chord", String(job.chord));
        if (job.compact ?? true) args.push("--flat-faces", "compact", "--curved-faces", "chord");
      }
      await launch(cli, args, job, report);
      const results = JSON.parse(await readFile(report, "utf8")) as unknown[];
      return { results: results.slice(job.skip), ms: performance.now() - started };
    } finally {
      await rm(folder, { recursive: true, force: true, maxRetries: 3 });
    }
  });

function launch(cli: string, args: string[], job: Job, report: string): Promise<void> {
  const timeout = job.timeoutMs ?? DEFAULT_TIMEOUT;
  return new Promise((resolve, reject) => {
    execFile(cli, args, { timeout, killSignal: "SIGKILL", windowsHide: true, maxBuffer: 64 * 1024 * 1024, ...(job.signal ? { signal: job.signal } : {}) }, (error, _stdout, stderr) => {
      if (!error) resolve();
      else if (job.signal?.aborted) reject(new SolidCraftError("aborted", "The SolidCraft run was cancelled.", { stderr }));
      else if (error.killed) reject(new SolidCraftError("timeout", `SolidCraft did not finish within ${timeout / 1000} seconds.`, { stderr }));
      else explain(job, report, stderr, error.message).then(reject, reject);
    });
  });
}

async function explain(job: Job, report: string, stderr: string, fallback: string): Promise<SolidCraftError> {
  const failure = await readFile(report, "utf8").then((text) => (JSON.parse(text) as { error?: { step: number; command: string; error: string } }).error).catch(() => undefined);
  if (!failure) return new SolidCraftError("failed", stderr.trim() || fallback, { stderr });
  // SolidCraft counts steps from 1.
  const index = failure.step - 1;
  const name = job.commands[index]?.params["name"];
  const feature = typeof name === "string" ? name : null;
  return new SolidCraftError("step", `Step ${failure.step} (${failure.command}${feature ? `, "${feature}"` : ""}) failed: ${failure.error}`, { step: { index, command: failure.command, feature }, stderr });
}

// ---------------------------------------------------------------- public functions

/** How much smaller the nudged parameter gets at each new attempt. */
const NUDGES = [1, 0.985, 0.96];

/** Builds a plan from scratch. */
export async function build(plan: BuildPlan, options: RunOptions = {}): Promise<RunResult> {
  const { nudge } = plan;
  for (let attempt = 0; ; attempt++) {
    const commands = attempt === 0 ? plan.commands : plan.commands.map((c): Command =>
      c.command === "parameters.add" && c.params["name"] === nudge?.param ? { ...c, params: { ...c.params, expression: `${NUDGES[attempt]} * (${String(c.params["expression"])})` } } : c);
    try {
      const result = await run({ ...options, commands: [...commands, ...(options.after ?? [])], skip: commands.length });
      return attempt === 0 ? result : { ...result, nudged: NUDGES[attempt]! };
    } catch (error) {
      const again = nudge && attempt + 1 < NUDGES.length && error instanceof SolidCraftError && error.step?.feature === nudge.feature;
      if (!again) throw error;
    }
  }
}

/**
 * Opens a saved .sc with other parameter values and exports it. The file itself is not changed. Much faster than `build`,
 * but only right when the plans' `structureKey`s are equal.
 */
export const rebuild = (scPath: string, params: Record<string, number>, options: RunOptions = {}): Promise<RunResult> =>
  run({ ...options, from: scPath, params, commands: options.after ?? [], skip: 0 });

/** Volume (mm3), extent and soundness of every body in a saved design. */
export async function measure(scPath: string, options: Pick<RunOptions, "timeoutMs" | "signal"> & { params?: Record<string, number> } = {}): Promise<BodyMeasure[]> {
  const { results } = await rebuild(scPath, options.params ?? {}, { ...options, after: [MEASURE] });
  return readMeasure(results[0]);
}

/** Add to `after` and pass its result to `readMeasure`. */
export const MEASURE: Command = { command: "inspect.measure", params: {} };

export function readMeasure(result: unknown): BodyMeasure[] {
  const { bodies } = result as { bodies: { name: string; closed: boolean; volume_mm3: number; bbox: { min: Vec3; max: Vec3 } }[] };
  return bodies.map(({ name, closed, volume_mm3, bbox }) => ({ name, closed, volume: volume_mm3, min: bbox.min, max: bbox.max }));
}
