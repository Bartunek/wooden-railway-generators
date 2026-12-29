/** Names for states and confidence, used everywhere in the same way. */
import type { Confidence } from "../../../shared/compat.ts";
import type { Hint, Severity } from "../../../shared/hints.ts";
import type { Verdict } from "../state/fit.ts";
import { toTry, type Check } from "../state/fit.ts";
import type { IconName } from "./icons.tsx";

export const SEVERITY: Record<Severity, { icon: IconName; word: string }> = {
  match: { icon: "match", word: "Usual value" },
  near: { icon: "near", word: "Near a usual value" },
  ok: { icon: "ok", word: "Fine" },
  warn: { icon: "warn", word: "Check" },
  bad: { icon: "bad", word: "Will not fit" },
};
/** Green is only for what several good sources agree on, or what the user measured; other usual values stay neutral. */
export const toneOf = (hint: Pick<Hint, "severity" | "kind">): string => (hint.severity === "match" && hint.kind !== "standard" && hint.kind !== "measured") || (hint.severity === "ok" && hint.kind) ? "plain" : hint.severity;

export const VERDICT: Record<Verdict, { icon: IconName; word: string; state: Severity }> = {
  fits: { icon: "ok", word: "Suits bought track by calculation", state: "match" },
  warn: { icon: "warn", word: "Check before making", state: "warn" },
  bad: { icon: "bad", word: "Will not fit", state: "bad" },
  impossible: { icon: "bad", word: "Cannot be built", state: "bad" },
};
/**
 * One line and a tone for a vehicle. It says no more than the hints below it: while something can only be found out on the
 * owner's own track, the word is about straight track, and the tone is not green.
 */
export function headline(check: Pick<Check, "verdict" | "hints">): { icon: IconName; word: string; state: Severity | "plain"; open: number } {
  const open = check.verdict === "fits" ? toTry(check.hints) : 0;
  return open > 0 ? { icon: "ruler", word: "Runs on straight track by calculation", state: "plain", open } : { ...VERDICT[check.verdict], open };
}
export const CONFIDENCE: Record<Confidence, string> = {
  high: "Well documented", medium: "Some sources agree", "medium-low": "Uncertain, sources differ", low: "A rough estimate", none: "Our advice, no source",
};
export const cx = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(" ");
