import { join } from "node:path";
import { defineConfig } from "vitest/config";

/** `npm run test:server`: the server and all exporters with the real SolidCraft. Files run side by side. */
export default defineConfig({
  root: join(import.meta.dirname, "../.."),
  test: { include: ["tests/server/**/*.test.ts"], environment: "node", globalSetup: [join(import.meta.dirname, "announce.ts")], testTimeout: 400_000, hookTimeout: 180_000, maxWorkers: 4, maxConcurrency: 3 },
});
