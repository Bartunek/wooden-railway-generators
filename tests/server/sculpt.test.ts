import { execFile } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, test } from "vitest";
import { specFromPreset } from "../../shared/spec.ts";
import { checkStl } from "../model/helpers.ts";
import { run, sharedService, tempFolder, unzip } from "./helpers.ts";
import { needPython } from "./python.ts";

const service = await sharedService();
const folder = tempFolder();

describe.for(["blender42", "blender53"])("%s", (name) => {
  test.concurrent.for(["coach-heritage", "electric-alpine", "tram-old-town", "gondola-quarry", "streamliner-comet", "boxcar-orchard"])("%s: both modifiers give closed STL files", async (id, context) => {
    const python = needPython(context, name);
    const at = join(folder, `${name}-${id}`);
    mkdirSync(join(at, "out"), { recursive: true });
    for (const [file, data] of Object.entries(unzip((await run(service, specFromPreset(id), "blender")).data))) writeFileSync(join(at, file), data);
    const { stdout, stderr } = await promisify(execFile)(python, [join(import.meta.dirname, "check_sculpt.py"), at, join(at, "out/result.json")], { timeout: 300_000, maxBuffer: 1e8 });
    const result = JSON.parse(readFileSync(join(at, "out/result.json"), "utf8")) as { parts: number; holed: string };
    expect(result.parts).toBeGreaterThan(1);
    const messages = (stdout + stderr).split("\n").filter((l) => l.includes("STL files written"));
    expect(messages.length).toBe(3);
    const volumes = (kind: string) => Object.fromEntries(readdirSync(join(at, "out", kind)).map((file) => {
      const mesh = checkStl(readFileSync(join(at, "out", kind, file)));
      return [file, mesh];
    }));
    const [even, soft] = [volumes("remesh"), volumes("bevel")];
    for (const [i, set] of [even, soft].entries()) {
      const bad = Object.entries(set).filter(([, m]) => m.badEdges).map(([file, m]) => `${file}: ${m.badEdges}`);
      // Every file is closed. A part that is not must be named by the export.
      if (i === 0) expect(bad).toEqual([]);
      else expect(bad.length > 0).toBe(messages[1]!.includes("NOT PRINTABLE"));
    }
    // A mesh with a real hole is named, not passed off as good.
    expect(messages[2]).toMatch(new RegExp(`NOT PRINTABLE.*${result.holed}`));
  });
});
