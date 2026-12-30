/** Gives this server its own folder for temporary files, and removes those of servers that were stopped the hard way. */
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isRunning } from "./files.ts";

/** Folders that earlier versions made directly in the system's temporary folder. No run lasts anywhere near this long. */
const OLD = /^track-(export|generator|library)-[A-Za-z0-9]{6}$/;
const OLD_MS = 6 * 3_600_000;

/** Call before anything else runs. SolidCraft inherits the folder too. */
export function useOwnTempFolder(): void {
  const system = tmpdir();
  const remove = (path: string) => {
    try {
      rmSync(path, { recursive: true, force: true, maxRetries: 2 });
    } catch {
      // A file is still open. The next start tries again.
    }
  };
  for (const name of readdirSync(system)) {
    const path = join(system, name);
    const pid = /^track-server-(\d+)$/.exec(name)?.[1];
    if (pid ? Number(pid) === process.pid || !isRunning(Number(pid)) : OLD.test(name) && isOlder(path, OLD_MS)) remove(path);
  }
  const own = join(system, `track-server-${process.pid}`);
  mkdirSync(own, { recursive: true });
  for (const name of ["TEMP", "TMP", "TMPDIR"]) process.env[name] = own;
  process.on("exit", () => remove(own));
}

function isOlder(path: string, ms: number): boolean {
  try {
    return Date.now() - statSync(path).mtimeMs > ms;
  } catch {
    return false;
  }
}
