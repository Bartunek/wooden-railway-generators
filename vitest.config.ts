import { defineConfig } from "vitest/config";

/**
 * `npm test`: unit tests, plans and presets. `npm run test:model`: the full SolidCraft sweep (takes minutes), one file per
 * vehicle type, four at a time. For one type: `npm run test:model -- boxcar`.
 */
const sweep = "tests/model/sweep/*.test.ts";
export default defineConfig(({ mode }) => ({
  test: {
    include: mode === "model" ? [sweep] : ["tests/unit/**/*.test.ts", "tests/model/**/*.test.ts"],
    exclude: mode === "model" ? [] : [sweep],
    environment: "node",
    testTimeout: mode === "model" ? 400_000 : 180_000,
    // In the sweep a file runs no more tests at once than it has SolidCraft processes, so that waiting does not count as working.
    maxConcurrency: mode === "model" ? Number(process.env["SWEEP_JOBS"] ?? 3) : 8,
    ...(mode === "model" ? { maxWorkers: Number(process.env["SWEEP_FILES"] ?? 4) } : {}),
  },
}));
