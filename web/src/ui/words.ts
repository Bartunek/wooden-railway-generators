/** Names for states and confidence, used everywhere in the same way. */
import type { Confidence } from "../../../shared/compat.ts";
import type { Severity } from "../../../shared/hints.ts";
import type { Verdict } from "../state/fit.ts";
import type { IconName } from "./icons.tsx";

export const SEVERITY: Record<Severity, { icon: IconName; word: string }> = {
  match: { icon: "match", word: "Standard" },
  near: { icon: "near", word: "Nearly standard" },
  ok: { icon: "ok", word: "Fine" },
  warn: { icon: "warn", word: "Check" },
  bad: { icon: "bad", word: "Will not fit" },
};
export const VERDICT: Record<Verdict, { icon: IconName; word: string; state: Severity }> = {
  fits: { icon: "ok", word: "Fits bought track", state: "match" },
  warn: { icon: "warn", word: "Check before making", state: "warn" },
  bad: { icon: "bad", word: "Will not fit", state: "bad" },
  impossible: { icon: "bad", word: "Cannot be built", state: "bad" },
};
export const CONFIDENCE: Record<Confidence, string> = {
  high: "Well documented", medium: "Some sources agree", "medium-low": "Uncertain, sources differ", low: "A rough estimate", none: "Our advice, no source",
};
export const cx = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(" ");
