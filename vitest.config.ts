import { defineConfig } from "vitest/config";

/** `npm test`: unit tests, plans and presets. `npm run test:model`: the full SolidCraft sweep (takes minutes). */
const sweep = "tests/model/sweep.test.ts";
export default defineConfig(({ mode }) => ({
  test: {
    include: mode === "model" ? [sweep] : ["tests/unit/**/*.test.ts", "tests/model/**/*.test.ts"],
    exclude: mode === "model" ? [] : [sweep],
    environment: "node",
    testTimeout: 180_000,
    maxConcurrency: 8,
  },
}));
