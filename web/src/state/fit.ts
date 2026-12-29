/** What the hints add up to, and ways out of impossible values. Pure. */
import { CATALOG, type OptionValue } from "../../../shared/catalog.ts";
import { evaluate, paramSeverity, type Hint, type Severity } from "../../../shared/hints.ts";
import { shapeIssues, withName } from "./draft.ts";
import { validateSpec, type SpecIssue, type TrainSpec } from "../../../shared/spec.ts";

export type Verdict = "impossible" | "bad" | "warn" | "fits";

export interface Check {
  spec: TrainSpec;
  /** Empty when the vehicle can be built. */
  issues: SpecIssue[];
  hints: Hint[];
  /** The shape is fine, but it still needs a name before it can be exported. */
  unnamed: boolean;
  verdict: Verdict;
}

export const verdictOf = (hints: { severity: Severity }[]): Verdict => (hints.some((h) => h.severity === "bad") ? "bad" : hints.some((h) => h.severity === "warn") ? "warn" : "fits");

const known = new WeakMap<TrainSpec, Check>();
export function check(spec: TrainSpec): Check {
  const found = known.get(spec);
  if (found) return found;
  const issues = shapeIssues(spec);
  const hints = issues.length === 0 ? evaluate(spec) : [];
  const result: Check = { spec, issues, hints, unnamed: spec.name.trim() === "", verdict: issues.length === 0 ? verdictOf(hints) : "impossible" };
  known.set(spec, result);
  return result;
}

export const severityOf = (c: Check, key: string): Severity | null => paramSeverity(c.hints, key);

/** The value of one parameter or option, closest to the present one, that makes the vehicle buildable. */
export function nearestValid(spec: TrainSpec, path: string): { path: string; value: number } | null {
  const [group, key] = path.split(".") as [string, string];
  const type = CATALOG[spec.archetype];
  const def = group === "params" ? type.params.find((d) => d.key === key) : type.options.find((d) => d.key === key && d.type === "integer");
  if (!def || !("min" in def)) return null;
  const step = "step" in def ? def.step : 1;
  const from = group === "params" ? spec.params[key]! : Number(spec.options[key]);
  const reach = Math.ceil((def.max - def.min) / step);
  const works = (value: number): boolean => {
    if (value < def.min - 1e-9 || value > def.max + 1e-9) return false;
    const next = group === "params" ? { ...spec, params: { ...spec.params, [key]: value } } : { ...spec, options: { ...spec.options, [key]: value as OptionValue } };
    return validateSpec(withName(next)).ok;
  };
  const base = Math.round(from / step);
  for (let i = 0; i <= reach; i++)
    for (const side of i === 0 ? [0] : [-i, i]) {
      const value = Number(((base + side) * step).toFixed(4));
      if (value !== from && works(value)) return { path, value };
    }
  return null;
}

/** Reads what someone typed: a decimal comma and a trailing unit are fine. */
export function readNumber(text: string): number | null {
  const clean = text.trim().replace(",", ".").replace(/\s*(mm|°|deg)$/i, "");
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(clean) ? Number(clean) : null;
}
export const showNumber = (value: number): string => String(Number(value.toFixed(2)));
/** Sizes of the finished thing: a tenth of a millimetre is as fine as anyone can make or measure it. */
export const showSize = (value: number): string => String(Number(value.toFixed(1)));
