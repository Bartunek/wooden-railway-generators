/** Settings that do nothing with the present choices, and why. Pure. */
import { linesOf } from "../../../shared/layout.ts";
import type { PieceSpec } from "../../../shared/spec.ts";

export function whyUnused(spec: PieceSpec, key: string): string | null {
  const joined = (kind: "peg" | "socket") => spec.archetype === "plug" || linesOf(spec).ends.some((e) => e.join === kind);
  switch (key) {
    case "pegDiameter": case "pegNeck": case "pegReach": return joined("peg") ? null : "This piece has no peg.";
    case "socketDiameter": case "slotWidth": case "socketReach": return joined("socket") ? null : "This piece has no socket.";
    case "length": case "endD": return spec.archetype === "wye" && spec.options["middle"] === false ? "There is no middle track." : null;
    default: return null;
  }
}
