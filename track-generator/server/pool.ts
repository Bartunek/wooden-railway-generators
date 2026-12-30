/** Keeps a few warm SolidCraft sessions and picks the one that can show a design soonest. */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SolidCraftError } from "../model/solidcraft.ts";
import type { Command } from "../model/types.ts";
import type { FolderCache } from "./files.ts";
import { changes, looseKey, Session } from "./session.ts";

/** Undo history and SolidCraft's own caches grow with every change, so sessions are replaced after this many. */
const MAX_USES = 300;

const QUIET_MS = 3000;

interface Slot {
  session: Session;
  busy: boolean;
  lastUsed: number;
  /** The kind of design it works on while it is busy. */
  target: string | null;
  quiet?: NodeJS.Timeout;
  /** The request it is made for was cancelled. It goes on, because the next request usually wants the same kind of design. */
  orphan: boolean;
}

const newSlot = (): Slot => ({ session: new Session(), busy: false, lastUsed: 0, target: null, orphan: false });

export class SessionPool {
  readonly #slots: Slot[] = [];
  readonly #size: number;
  readonly #waiting: { resolve: () => void }[] = [];
  /** Saved designs to start from, one per kind of design. */
  readonly #templates: FolderCache;
  readonly #version: string;
  readonly #templated = new Set<string>();
  #closed = false;

  constructor(templates: FolderCache, version: string, size: number) {
    this.#templates = templates;
    this.#version = version;
    this.#size = size;
  }

  /** Opens the first session ahead of the first request. */
  warmUp(): void {
    if (this.#slots.length === 0) this.#slots.push(newSlot());
  }

  /** Lends a session that shows the result of `commands`. It is given back when `work` is done. */
  async use<T>(commands: Command[], signal: AbortSignal, work: (session: Session) => Promise<T>): Promise<T> {
    const key = looseKey(commands);
    const slot = await this.#take(commands, key, signal);
    const abandon = () => { slot.orphan = true; };
    signal.addEventListener("abort", abandon);
    try {
      await this.#show(slot, commands, key);
      signal.throwIfAborted();
      return await work(slot.session);
    } catch (e) {
      if (signal.aborted) throw new SolidCraftError("aborted", "The build was cancelled.");
      slot.session.kill();
      throw e;
    } finally {
      signal.removeEventListener("abort", abandon);
      this.#release(slot);
    }
  }

  close(): void {
    this.#closed = true;
    for (const { session, quiet } of this.#slots) {
      clearTimeout(quiet);
      session.kill();
    }
    this.#slots.length = 0;
  }

  async #show(slot: Slot, commands: Command[], key: string): Promise<void> {
    if (slot.session.key === key) return slot.session.change(commands, key);
    const folder = await this.#templates.find(this.#templateId(key));
    if (folder) {
      const saved = JSON.parse(await readFile(join(folder, "commands.json"), "utf8")) as Command[];
      this.#templated.add(key);
      return slot.session.open(join(folder, "design.sc"), saved, commands, key);
    }
    await slot.session.create(commands, key);
  }

  #templateId = (key: string): string => createHash("sha256").update(`${this.#version}\n${key}`).digest("hex").slice(0, 24);

  /** Saves the open design as a template. Takes up to a second, so it waits for a quiet moment. */
  async #saveTemplate(slot: Slot): Promise<void> {
    const { key, commands } = slot.session;
    if (slot.busy || slot.session.dead || !key || !commands || (await this.#templates.find(this.#templateId(key))) || slot.busy) return;
    slot.busy = true;
    slot.target = key;
    // Only a shortcut for later builds: a failure does no harm.
    await this.#templates.add(this.#templateId(key), async (folder) => {
      await slot.session.save(join(folder, "design.sc"));
      await writeFile(join(folder, "commands.json"), JSON.stringify(commands));
    }).then(() => this.#templated.add(key), () => {});
    this.#release(slot);
  }

  async #take(commands: Command[], key: string, signal: AbortSignal): Promise<Slot> {
    for (;;) {
      if (signal.aborted) throw new SolidCraftError("aborted", "The build was cancelled.");
      if (this.#closed) throw new SolidCraftError("aborted", "The server is shutting down.");
      const slot = this.#best(commands, key);
      if (slot) {
        slot.busy = true;
        slot.target = key;
        slot.lastUsed = Date.now();
        clearTimeout(slot.quiet);
        return slot;
      }
      await new Promise<void>((resolve) => {
        const entry = { resolve: () => { signal.removeEventListener("abort", entry.resolve); resolve(); } };
        this.#waiting.push(entry);
        signal.addEventListener("abort", entry.resolve, { once: true });
      });
    }
  }

  #best(commands: Command[], key: string): Slot | null {
    const idle = this.#slots.filter((s) => !s.busy);
    const same = idle.filter((s) => s.session.key === key);
    if (same.length) {
      const distance = (s: Slot) => changes(s.session.commands!, commands).parameters.length;
      return same.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    }
    // Without a template to open, a change of that design will be quicker than making it a second time.
    if (!this.#templated.has(key) && this.#slots.some((s) => s.busy && s.target === key)) return null;
    const empty = idle.find((s) => s.session.key === null);
    if (empty) return empty;
    if (this.#slots.length < this.#size) {
      const slot = newSlot();
      this.#slots.push(slot);
      return slot;
    }
    if (idle.length) return idle.reduce((a, b) => (b.lastUsed < a.lastUsed ? b : a));
    // Nobody waits for this one any more. Its own request gives the place back.
    this.#slots.find((s) => s.orphan)?.session.kill();
    return null;
  }

  #release(slot: Slot): void {
    slot.busy = slot.orphan = false;
    slot.target = null;
    if (slot.session.dead || slot.session.uses >= MAX_USES) {
      slot.session.kill();
      const at = this.#slots.indexOf(slot);
      if (at >= 0) this.#slots.splice(at, 1);
    } else if (!this.#closed) slot.quiet = setTimeout(() => void this.#saveTemplate(slot), QUIET_MS).unref();
    // Entries whose request was cancelled resolve harmlessly, so wake everyone and let them look again.
    for (const { resolve } of this.#waiting.splice(0)) resolve();
  }
}
