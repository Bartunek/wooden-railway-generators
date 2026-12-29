/** Names for states and confidence, used everywhere in the same way. */
import type { Confidence } from "../../../shared/compat.ts";
import type { Hint, Severity } from "../../../shared/hints.ts";
import type { Verdict } from "../state/fit.ts";
import type { IconName } from "./icons.tsx";

export const SEVERITY: Record<Severity, { icon: IconName; word: string }> = {
  match: { icon: "match", word: "Usual value" },
  near: { icon: "near", word: "Near a usual value" },
  ok: { icon: "ok", word: "Fine" },
  warn: { icon: "warn", word: "Check" },
  bad: { icon: "bad", word: "Will not fit" },
};
/** Green is only for what several good sources agree on; other usual values stay neutral. */
export const toneOf = (hint: Pick<Hint, "severity" | "kind">): string => (hint.severity === "match" && hint.kind !== "standard") || (hint.severity === "ok" && hint.kind) ? "plain" : hint.severity;

export const VERDICT: Record<Verdict, { icon: IconName; word: string; state: Severity }> = {
  fits: { icon: "ok", word: "Should fit bought track", state: "match" },
  warn: { icon: "warn", word: "Check before making", state: "warn" },
  bad: { icon: "bad", word: "Will not fit", state: "bad" },
  impossible: { icon: "bad", word: "Cannot be built", state: "bad" },
};
export const CONFIDENCE: Record<Confidence, string> = {
  high: "Well documented", medium: "Some sources agree", "medium-low": "Uncertain, sources differ", low: "A rough estimate", none: "Our advice, no source",
};
export const cx = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(" ");
