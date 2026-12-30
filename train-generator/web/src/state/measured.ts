/** The magnet height the user measured on a bought wagon, kept in this browser. It beats every published figure. */
import type { Known } from "../../../shared/hints.ts";

const KEY = "train-generator.magnet-height";
const read = (): Known => {
  try {
    const v = Number(localStorage.getItem(KEY));
    return v > 0 ? { magnetHeight: v } : {};
  } catch {
    return {};
  }
};
let now: Known = read();

/** The same object until the measurement changes, so that it can be part of a cache. */
export const known = (): Known => now;

/** null forgets the measurement. */
export function keepMeasured(value: number | null): void {
  now = value === null ? {} : { magnetHeight: value };
  try {
    if (value === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(value));
  } catch { /* it still counts until the page is closed */ }
}
/** Another tab has a new measurement. */
export function rereadMeasured(): boolean {
  const before = now.magnetHeight;
  now = read();
  return now.magnetHeight !== before;
}
