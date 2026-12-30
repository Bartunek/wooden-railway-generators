/** The joint of the user's own bought track, kept in this browser. It beats every published figure. */
import type { Known } from "../../../shared/hints.ts";

const KEY = "track-generator.own-joint";
const positive = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v < 100;
const read = (): Known => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Known;
    const { peg, socket } = v;
    return {
      ...(peg && positive(peg.diameter) && positive(peg.neck) && positive(peg.reach) ? { peg: { diameter: peg.diameter, neck: peg.neck, reach: peg.reach } } : {}),
      ...(socket && positive(socket.diameter) && positive(socket.slot) && positive(socket.reach) ? { socket: { diameter: socket.diameter, slot: socket.slot, reach: socket.reach } } : {}),
    };
  } catch {
    return {};
  }
};
let now: Known = read();

/** The same object until the measurement changes, so that it can be part of a cache. */
export const known = (): Known => now;
export const isMeasured = (): boolean => now.peg !== undefined || now.socket !== undefined;

export function keepMeasured(value: Known): void {
  now = value;
  try {
    if (value.peg || value.socket) localStorage.setItem(KEY, JSON.stringify(value));
    else localStorage.removeItem(KEY);
  } catch { /* it still counts until the page is closed */ }
}
/** Another tab has a new measurement. */
export function rereadMeasured(): boolean {
  const before = JSON.stringify(now);
  const next = read();
  if (JSON.stringify(next) === before) return false;
  now = next;
  return true;
}
