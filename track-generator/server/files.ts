/** A size-capped cache of folders. */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, rename, rm, stat, utimes } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

export function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // Not allowed to signal it: then it exists.
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Entries used this recently are never removed: a browser may still be loading them. */
const GRACE_MS = 10 * 60_000;

/**
 * Finished results, one folder per id. A folder appears whole or not at all, because it is filled under another name first.
 * When the cache grows past its limit, the folders that were not used for the longest time go.
 */
export class FolderCache {
  readonly #root: string;
  readonly #limit: number;
  #pruning: Promise<void> | null = null;

  constructor(root: string, limitBytes: number) {
    this.#root = root;
    this.#limit = limitBytes;
  }

  path(id: string): string {
    if (!/^[0-9a-f]{24}$/.test(id)) throw new Error("bad cache id");
    return join(this.#root, id);
  }

  #temporary = (): string => join(this.#root, `tmp-${process.pid}-${randomBytes(6).toString("hex")}`);

  /** The folder of a finished entry, marked as used now. */
  async find(id: string): Promise<string | null> {
    const folder = this.path(id);
    if (!existsSync(folder)) return null;
    const now = new Date();
    await utimes(folder, now, now).catch(() => {});
    return folder;
  }

  /** Lets `fill` write into a new folder and keeps it when that succeeds. */
  async add(id: string, fill: (folder: string) => Promise<void>): Promise<string> {
    const folder = this.path(id);
    const draft = this.#temporary();
    await mkdir(draft, { recursive: true });
    try {
      await fill(draft);
      for (let attempt = 1; ; attempt++)
        try {
          await rename(draft, folder);
          break;
        } catch (e) {
          // Another server with the same cache finished this entry first. Entries appear whole, so it is as good as ours.
          if (existsSync(folder)) break;
          // Windows refuses while anything holds a file or the folder open, such as a virus scanner or the other server's clean-up.
          if (attempt === 14) throw e;
          await sleep(20 * attempt);
        }
    } finally {
      await rm(draft, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    }
    void this.prune();
    return folder;
  }

  /** Removes what servers that no longer run left unfinished. */
  async clean(): Promise<void> {
    for (const name of await readdir(this.#root).catch(() => [])) {
      const pid = /^tmp-(\d+)-/.exec(name)?.[1];
      if (pid && !isRunning(Number(pid))) await rm(join(this.#root, name), { recursive: true, force: true }).catch(() => {});
    }
  }

  prune(grace = GRACE_MS): Promise<void> {
    this.#pruning ??= this.#prune(grace).catch(() => {}).finally(() => { this.#pruning = null; });
    return this.#pruning;
  }

  async #prune(grace: number): Promise<void> {
    const entries = await Promise.all((await readdir(this.#root)).map(async (name) => {
      const folder = join(this.#root, name);
      const files = await readdir(folder);
      const sizes = await Promise.all(files.map((f) => stat(join(folder, f)).then((s) => s.size)));
      return { folder, name, used: (await stat(folder)).mtimeMs, size: sizes.reduce((a, b) => a + b, 0) };
    }).map((p) => p.catch(() => null)));
    const found = entries.filter((e) => e !== null).sort((a, b) => a.used - b.used);
    let total = found.reduce((sum, e) => sum + e.size, 0);
    for (const e of found) {
      const old = Date.now() - e.used > grace;
      // Leftovers of a server that was stopped in the middle of a build.
      const abandoned = e.name.startsWith("tmp-") && old;
      if (!abandoned && (total <= this.#limit || !old || e.name.startsWith("tmp-"))) continue;
      // Renamed first, so that nobody finds an entry with half of its files gone.
      const doomed = abandoned ? e.folder : this.#temporary();
      if (!abandoned && !(await rename(e.folder, doomed).then(() => true, () => false))) continue;
      await rm(doomed, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
      total -= e.size;
    }
  }
}
