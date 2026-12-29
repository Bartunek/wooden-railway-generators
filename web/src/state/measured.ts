/** The magnet height the user measured on a bought wagon, kept in this browser. */
const KEY = "train-generator.magnet-height";
export function measuredHeight(): number | null {
  try {
    const v = Number(localStorage.getItem(KEY));
    return v > 0 ? v : null;
  } catch {
    return null;
  }
}
export function keepMeasured(value: number): void {
  try {
    localStorage.setItem(KEY, String(value));
  } catch { /* only a reminder is lost */ }
}
