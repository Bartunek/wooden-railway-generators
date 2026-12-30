/**
 * One warm SolidCraft: a headless `solidcraft-cli mcp` child process that keeps a design open between requests, so that
 * a parameter change recomputes only the features it touches. It talks JSON-RPC over the child's own pipes: no port is
 * opened, and the user's SolidCraft window is never involved.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { findCli, SolidCraftError } from "../model/solidcraft.ts";
import type { Command } from "../model/types.ts";

interface Reply {
  id?: number;
  result?: { isError?: boolean; content?: { text?: string }[]; structuredContent?: { result?: unknown } };
  error?: { message: string };
}

const CALL_TIMEOUT = 120_000;

/** Steps in a different order or of a different kind need a new design; the values left out here can be changed in place. */
export function looseKey(commands: Command[]): string {
  return JSON.stringify(commands.map(({ command, params: p }) => {
    if (command === "parameters.add") return [command, p["name"], p["unit"]];
    if (command === "appearance.assign") return [command, p["bodies"]];
    // Picks are given as points and followed by SolidCraft when the model changes.
    if (command === "solid.fillet" || command === "solid.chamfer") return [command, { ...p, edges: Array.isArray(p["edges"]) ? p["edges"].length : p["edges"] }];
    if (command === "body.print_face") return [command, p["body"]];
    return [command, p];
  }));
}

/** The commands that turn the design of `from` into that of `to`. Both must have the same `looseKey`. */
export function changes(from: Command[], to: Command[]): { parameters: Command[]; looks: Command[] } {
  const parameters: Command[] = [];
  const looks: Command[] = [];
  for (const [i, { command, params }] of to.entries()) {
    const before = from[i]!.params;
    if (command === "parameters.add" && params["expression"] !== before["expression"])
      parameters.push({ command: "parameters.change", params: { name: params["name"], expression: params["expression"] } });
    if (command === "appearance.assign" && JSON.stringify(params) !== JSON.stringify(before)) looks.push({ command, params });
  }
  return { parameters, looks };
}

export class Session {
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #waiting = new Map<number, (reply: Reply | Error) => void>();
  #id = 0;
  #ready: Promise<void>;
  #stderr = "";
  dead = false;
  /** The design that is open now. */
  commands: Command[] | null = null;
  key: string | null = null;
  uses = 0;

  constructor() {
    this.#child = spawn(findCli(), ["mcp", "--headless", "--allow-any-path", "--structured", "--compact"], { windowsHide: true, stdio: "pipe" });
    this.#child.on("error", (e) => this.#fail(new SolidCraftError("failed", `SolidCraft could not be started: ${e.message}`)));
    this.#child.on("exit", () => this.#fail(new SolidCraftError("failed", `SolidCraft stopped unexpectedly. ${this.#stderr.slice(-500)}`.trim())));
    this.#child.stdin.on("error", () => {});
    this.#child.stderr.setEncoding("utf8").on("data", (text: string) => { this.#stderr = (this.#stderr + text).slice(-4000); });
    let buffer = "";
    this.#child.stdout.setEncoding("utf8").on("data", (text: string) => {
      buffer += text;
      for (let end; (end = buffer.indexOf("\n")) >= 0; buffer = buffer.slice(end + 1)) this.#receive(buffer.slice(0, end));
    });
    this.#ready = this.#open();
    this.#ready.catch(() => {});
  }

  #receive(line: string): void {
    let reply: Reply;
    try {
      reply = JSON.parse(line) as Reply;
    } catch {
      return;
    }
    if (reply.id === undefined) return;
    this.#waiting.get(reply.id)?.(reply);
    this.#waiting.delete(reply.id);
  }

  #fail(error: Error): void {
    this.dead = true;
    for (const settle of this.#waiting.values()) settle(error);
    this.#waiting.clear();
  }

  #send(message: object): void {
    this.#child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  }

  #request(method: string, params: object): Promise<Reply> {
    if (this.dead) return Promise.reject(new SolidCraftError("failed", "This SolidCraft session has ended."));
    return new Promise((resolve, reject) => {
      const id = ++this.#id;
      const timer = setTimeout(() => {
        this.#waiting.delete(id);
        this.kill();
        reject(new SolidCraftError("timeout", `SolidCraft did not answer within ${CALL_TIMEOUT / 1000} seconds.`));
      }, CALL_TIMEOUT);
      this.#waiting.set(id, (reply) => {
        clearTimeout(timer);
        if (reply instanceof Error) reject(reply);
        else resolve(reply);
      });
      this.#send({ id, method, params });
    });
  }

  async #open(): Promise<void> {
    await this.#request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "train-generator", version: "1" } });
    this.#send({ method: "notifications/initialized" });
    // Drafts skip the kernel's full check of every feature. Exports are always built with it.
    await this.#call("call_command", { id: "diagnostics.validation", params: { mode: "off" } });
  }

  async #call(name: string, args: object): Promise<unknown> {
    const { result, error } = await this.#request("tools/call", { name, arguments: args });
    const text = result?.content?.map((c) => c.text ?? "").join("\n") ?? "";
    if (error || !result || result.isError) throw new SolidCraftError("step", error?.message ?? (text || "SolidCraft gave no answer."));
    return result.structuredContent?.result;
  }

  async run(command: string, params: object): Promise<unknown> {
    await this.#ready;
    return this.#call("call_command", { id: command, params });
  }

  async #batch(commands: Command[]): Promise<void> {
    if (!commands.length) return;
    const reply = (await this.#call("batch", { commands, coalesce_parameters: true, verbose: false })) as { ok?: boolean; completed?: number; results?: { errors?: unknown[] }[] } | undefined;
    if (!reply?.ok || reply.completed !== commands.length) throw new SolidCraftError("step", `SolidCraft refused a step: ${JSON.stringify(reply).slice(0, 500)}`);
    const errors = (reply.results ?? []).flatMap((r) => r?.errors ?? []);
    if (errors.length) throw new SolidCraftError("step", `A feature failed: ${JSON.stringify(errors[0]).slice(0, 500)}`);
  }

  /** Any failure leaves the design in an unknown state: throw the session away. */
  async #changing(commands: Command[], key: string, work: () => Promise<void>): Promise<void> {
    await this.#ready;
    this.commands = this.key = null;
    this.uses++;
    try {
      await work();
    } catch (e) {
      this.kill();
      throw e;
    }
    this.commands = commands;
    this.key = key;
  }

  create(commands: Command[], key: string): Promise<void> {
    return this.#changing(commands, key, async () => {
      await this.#call("new_design", {});
      await this.#batch(commands);
    });
  }

  /** Opens a design saved by `save` and changes it to `commands`. */
  async open(path: string, saved: Command[], commands: Command[], key: string): Promise<void> {
    await this.#changing(commands, key, async () => {
      await this.#call("open", { path });
      await this.#apply(saved, commands);
    });
  }

  async change(commands: Command[], key: string): Promise<void> {
    const from = this.commands!;
    await this.#changing(commands, key, () => this.#apply(from, commands));
  }

  async #apply(from: Command[], to: Command[]): Promise<void> {
    const { parameters, looks } = changes(from, to);
    await this.#batch(parameters);
    await this.#batch(looks);
  }

  async save(path: string): Promise<void> {
    await this.#call("save", { path });
  }

  kill(): void {
    this.dead = true;
    this.#child.kill("SIGKILL");
  }
}
