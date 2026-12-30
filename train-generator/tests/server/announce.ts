import { missing } from "./python.ts";

/** Runs once before all tests. */
export default function announce(): void {
  for (const { tests, name } of missing()) console.warn(`\nSKIPPED: all tests with ${tests}, because .venv/${name} is missing. Set it up with: npm run setup:python\n`);
}
