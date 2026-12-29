import { expect, test } from "vitest";
import { readDrawing } from "./drawing.ts";
import { modelled, run, sharedService, spec, unzip } from "./helpers.ts";

const service = await sharedService();

test.concurrent.for(modelled)("every CNC target works for %s", async (id) => {
  for (const target of ["cnc-profiles", "cnc-layers", "cnc-lathe"]) {
    const files = unzip((await run(service, spec(id), target)).data);
    for (const [name, data] of Object.entries(files)) if (name.endsWith(".dxf")) {
      const d = readDrawing(data);
      expect(d.loops.length + d.circles.length, `${id} ${target} ${name}`).toBeGreaterThan(0);
    }
  }
});
