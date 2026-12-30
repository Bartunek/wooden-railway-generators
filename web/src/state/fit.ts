/** What the hints add up to, and ways out of impossible values. Pure. */
import { CATALOG, type OptionValue } from "../../../shared/catalog.ts";
import { evaluate, evaluateLayout, evaluateIn, paramSeverity, type LayoutReport, type Hint, type Known, type Severity } from "../../../shared/hints.ts";
import { outOfRange, shapeIssues, withName } from "./draft.ts";
import { known } from "./measured.ts";
import { validateSpec, type LayoutSpec, type SpecIssue, type PieceSpec } from "../../../shared/spec.ts";

export type Verdict = "impossible" | "bad" | "warn" | "fits";

export interface Check {
  spec: PieceSpec;
  /** Empty when the piece can be built. */
  issues: SpecIssue[];
  hints: Hint[];
  /** The shape is fine, but it still needs a name before it can be exported. */
  unnamed: boolean;
  verdict: Verdict;
}

export const verdictOf = (hints: { severity: Severity }[]): Verdict => (hints.some((h) => h.severity === "bad") ? "bad" : hints.some((h) => h.severity === "warn") ? "warn" : "fits");

const checked = new WeakMap<PieceSpec, { check: Check; known: Known }>();
export function check(spec: PieceSpec): Check {
  const found = checked.get(spec);
  if (found?.known === known()) return found.check;
  const issues = shapeIssues(spec);
  const hints = issues.length === 0 ? evaluate(spec, known()) : [];
  const result: Check = { spec, issues, hints, unnamed: spec.name.trim() === "", verdict: issues.length === 0 ? verdictOf(hints) : "impossible" };
  checked.set(spec, { check: result, known: known() });
  return result;
}

const inLayout = new WeakMap<LayoutSpec, { report: LayoutReport | null; known: Known; pieces: Map<number, Check> }>();
function layoutOf(layout: LayoutSpec) {
  let found = inLayout.get(layout);
  if (found?.known !== known()) {
    const possible = layout.pieces.length > 0 && layout.pieces.every((v) => check(v).issues.length === 0);
    inLayout.set(layout, (found = { report: possible ? evaluateLayout(layout, known()) : null, known: known(), pieces: new Map() }));
  }
  return found!;
}
/** How the pieces fit each other, or null while one of them cannot be built. */
export const checkLayout = (layout: LayoutSpec): LayoutReport | null => layoutOf(layout).report;
/** Like check(), but without fixes that would spoil something else in the layout. */
export function checkIn(layout: LayoutSpec, index: number): Check {
  const alone = check(layout.pieces[index]!);
  const { report, pieces } = layoutOf(layout);
  if (!report || layout.pieces.length < 2) return alone;
  let found = pieces.get(index);
  if (!found) pieces.set(index, (found = { ...alone, hints: evaluateIn(layout, index, known()) }));
  return found;
}

/** What the owner can only find out by trying. */
export const toTry = (hints: Pick<Hint, "severity" | "badge">[]): number => hints.filter((h) => h.severity === "ok" && h.badge).length;

export const severityOf = (c: Check, key: string): Severity | null => paramSeverity(c.hints, key);

/** The value of one parameter or option, closest to the present one, that makes the piece buildable. */
export function nearestValid(spec: PieceSpec, path: string): { path: string; value: number } | null {
  const [group, key] = path.split(".") as [string, string];
  const type = CATALOG[spec.archetype];
  const def = group === "params" ? type.params.find((d) => d.key === key) : type.options.find((d) => d.key === key && d.type === "integer");
  if (!def || !("min" in def)) return null;
  const out = outOfRange(spec).find((o) => o.path === path);
  if (out) return { path, value: out.to };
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

/**
 * The same piece with a deck high enough for its magnets, and a body that rises with it where that is needed. Null if
 * that does not help.
 */
export function raiseDeck(spec: PieceSpec): PieceSpec | null {
  const works = (s: PieceSpec) => validateSpec(withName(s)).ok;
  const up = (value: number, lift: number, step: number) => Number((Math.ceil((value + lift) / step - 1e-6) * step).toFixed(4));
  for (let lift = 0.1; lift < 8; lift += 0.1) {
    const deck = { ...spec, params: { ...spec.params, deckHeight: up(spec.params.deckHeight, lift, 0.1) } };
    const body = { ...deck, params: { ...deck.params, height: up(spec.params.height, lift, 0.5) } };
    const found = [deck, body].find(works);
    if (found) return found;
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
