import { expect, test } from "vitest";
import { listExports } from "../../server/exports/index.ts";
import { checkStl } from "../model/helpers.ts";
import { readDrawing } from "./drawing.ts";
import { modelled, run, sharedService, spec, unzip } from "./helpers.ts";

const service = await sharedService();

test.concurrent.for(modelled)("every target works for %s", async (id) => {
  for (const { target, extension } of listExports()) {
    const file = await run(service, spec(id), target);
    const what = `${id} ${target}`;
    expect(file.name, what).toMatch(new RegExp(`^[a-z0-9-]+\\.${extension}$`));
    expect(file.data.length, what).toBeGreaterThan(1000);
    expect(file.warnings.filter((w) => /not closed|does not fit|need \d+ plates/.test(w)), what).toEqual([]);
    if (extension !== "zip") continue;
    const files = unzip(file.data);
    expect(files["README.txt"] ?? files["print-notes.txt"], what).toBeDefined();
    for (const [name, data] of Object.entries(files)) {
      if (name.endsWith(".dxf")) {
        const d = readDrawing(data);
        expect(d.loops.length + d.circles.length, `${what} ${name}`).toBeGreaterThan(0);
        for (const l of d.loops) expect(Math.abs(l.area), `${what} ${name}`).toBeGreaterThan(0.005);
      }
      if (name.endsWith(".stl")) expect(checkStl(data).badEdges, `${what} ${name}`).toBe(0);
    }
  }
});
