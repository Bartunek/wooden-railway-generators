import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { OptionDef, ParamDef } from "../../../shared/catalog.ts";
import { paramTicks, snap, type Hint, type Severity } from "../../../shared/hints.ts";
import type { SpecIssue, TrainSpec } from "../../../shared/spec.ts";
import * as app from "../state/app.ts";
import * as doc from "../state/doc.ts";
import { nearestValid, raiseDeck, readNumber, showNumber } from "../state/fit.ts";
import { Icon } from "./icons.tsx";
import { known } from "../state/measured.ts";
import { whyUnused } from "../state/unused.ts";
import { cx, SEVERITY, toneOf } from "./words.ts";

const RANK: Severity[] = ["ok", "match", "near", "warn", "bad"];
export const worst = (hints: Hint[]): Hint | null => hints.reduce<Hint | null>((a, h) => (a === null || RANK.indexOf(h.severity) > RANK.indexOf(a.severity) ? h : a), null);

let altDown = false;
for (const type of ["keydown", "keyup", "pointerdown", "pointermove"] as const) window.addEventListener(type, (e) => { altDown = (e as globalThis.KeyboardEvent | PointerEvent).altKey; }, { capture: true, passive: true });

const unitOf = (def: ParamDef) => (def.unit === "deg" ? "°" : "mm");
const onStep = (def: ParamDef, value: number) => Math.min(def.max, Math.max(def.min, Number((Math.round(value / def.step) * def.step).toFixed(4))));

export function applyFix(path: string, value: number): void {
  const [group, key] = path.split(".") as [string, string];
  if (group === "options") app.change((d) => doc.setOption(d, d.selected, key, value));
  else app.setParam(key, value);
}

/** Why something cannot be built, with a way out if there is one. */
export function IssueNote({ spec, issue }: { spec: TrainSpec; issue: SpecIssue }) {
  // A measured height is right by definition, so the deck has to make room for it.
  const measured = issue.path === "params.couplerHeight" && issue.code === "geometry" && spec.params.couplerHeight === known().magnetHeight;
  const raised = measured ? raiseDeck(spec) : null;
  const way = measured ? null : nearestValid(spec, issue.path);
  return (
    <div className="note bad" role="alert">
      <Icon name="bad" size={16} />
      <p>{issue.message}</p>
      {way && <button type="button" className="fix" onClick={() => applyFix(way.path, way.value)}>Use {showNumber(way.value)}</button>}
      {raised && <button type="button" className="fix" onClick={() => app.change((d) => doc.setVehicle(d, d.selected, () => raised))}>Raise the deck to {showNumber(raised.params.deckHeight)}</button>}
    </div>
  );
}

function NumberBox({ def, value, invalid, disabled, describedBy, onError }: { def: ParamDef; value: number; invalid: boolean; disabled: boolean; describedBy: string; onError(text: string | null): void }) {
  const [text, setText] = useState<string | null>(null);
  const skip = useRef(false);
  useEffect(() => { setText(null); onError(null); }, [value]);
  const commit = () => {
    if (text === null) return;
    const number = readNumber(text);
    if (number === null) return onError(`Type a number between ${def.min} and ${def.max}.`);
    if (number < def.min || number > def.max) return onError(`${def.label} must be between ${def.min} and ${def.max} ${unitOf(def)}. The model keeps ${showNumber(value)}.`);
    onError(null);
    setText(null);
    if (number !== value) app.setParam(def.key, number);
  };
  return (
    <span className={cx("number", invalid && "invalid")}>
      <input
        type="text" inputMode="decimal" autoComplete="off" disabled={disabled} value={text ?? showNumber(value)} aria-label={`${def.label} in ${def.unit === "deg" ? "degrees" : "millimetres"}`} aria-invalid={invalid} aria-describedby={describedBy}
        onChange={(e) => setText(e.target.value)} onFocus={(e) => { e.target.select(); app.set({ param: def.key }); }}
        onBlur={() => { if (!skip.current) commit(); skip.current = false; app.set({ param: null }); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          else if (e.key === "Escape") { skip.current = true; setText(null); onError(null); e.currentTarget.blur(); }
        }}
      />
      <span aria-hidden="true">{unitOf(def)}</span>
    </span>
  );
}

function Slider({ def, value, spec, tone, disabled, describedBy }: { def: ParamDef; value: number; spec: TrainSpec; tone: string | null; disabled: boolean; describedBy: string }) {
  const dragging = useRef(false);
  const ticks = disabled ? [] : paramTicks(spec.archetype, def.key, spec, known());
  const share = (v: number) => (v - def.min) / (def.max - def.min);
  const stop = () => {
    if (!dragging.current) return;
    dragging.current = false;
    app.setLive(null);
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    const step = def.step * (e.shiftKey ? 10 : 1);
    const to: Record<string, number> = { ArrowRight: value + step, ArrowUp: value + step, ArrowLeft: value - step, ArrowDown: value - step, PageUp: value + 10 * def.step, PageDown: value - 10 * def.step, Home: def.min, End: def.max };
    const next = to[e.key];
    if (next === undefined) return;
    e.preventDefault();
    app.setParam(def.key, e.key === "Home" || e.key === "End" ? next : onStep(def, next), true);
  };
  return (
    <div className={cx("slider", tone && `is-${tone}`)}>
      <div className="ticks">
        {ticks.map((t) => (
          <button key={`${t.value}${t.label}`} type="button" tabIndex={-1} aria-hidden="true" className={cx("tick", t.snap ? "snap" : "info", Math.abs(t.value - value) < 1e-3 && "on")} style={{ left: `calc(9px + ${share(t.value)} * (100% - 18px))` }}
            title={`${showNumber(t.value)}: ${t.label}`} onClick={() => app.setParam(def.key, t.value)} />
        ))}
      </div>
      <input
        type="range" min={def.min} max={def.max} step="any" disabled={disabled} value={value} aria-label={def.label} aria-valuetext={`${showNumber(value)} ${def.unit === "deg" ? "degrees" : "millimetres"}`} aria-describedby={describedBy}
        style={{ "--share": share(Math.min(def.max, Math.max(def.min, value))) } as React.CSSProperties}
        onPointerDown={() => { dragging.current = true; app.setLive(def.key); }} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
        onFocus={() => app.set({ param: def.key })} onBlur={() => { stop(); app.set({ param: null, history: doc.settle(app.getState().history) }); }}
        onKeyDown={keys}
        onChange={(e) => {
          const raw = Number(e.target.value);
          const { value: next, tick } = snap(spec.archetype, def.key, raw, { disabled: altDown, spec, known: known() });
          app.setParam(def.key, tick ? next : onStep(def, raw), true);
        }}
      />
    </div>
  );
}

export function ParamRow({ def, spec, start, hints, issues }: { def: ParamDef; spec: TrainSpec; start: number; hints: Hint[]; issues: SpecIssue[] }) {
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const value = spec.params[def.key]!;
  const mine = hints.filter((h) => h.param === def.key);
  const top = worst(mine);
  const problems = issues.filter((i) => i.path === `params.${def.key}`);
  // A setting that causes a problem must stay within reach, whatever else is true.
  const unused = problems.length === 0 ? whyUnused(spec, def.key) : null;
  const state: Severity | null = problems.length > 0 ? "bad" : unused ? null : (top?.severity ?? null);
  const tone = problems.length > 0 ? "bad" : unused || !top ? null : toneOf(top);
  const badge = problems.length > 0 ? "Impossible" : (top?.badge ?? (state && state !== "ok" ? SEVERITY[state].word : null));
  const advice = !unused && problems.length === 0 && top?.severity === "ok" && top.badge ? top : null;
  const loud = problems.length === 0 && top !== null && (top.severity === "near" || top.severity === "warn" || top.severity === "bad");
  const fixable = mine.find((h) => h.severity === top?.severity && h.fix?.param === def.key) ?? null;
  return (
    <div className={cx("param", unused && "unused")} data-param={def.key} id={`param-${def.key}`}>
      <div className="param-head">
        <button type="button" className="param-name" aria-expanded={open} onClick={() => setOpen(!open)} title="What is this?">{def.label}</button>
        {state && badge && <span className={cx("state", `is-${tone}`)} data-state={state}><Icon name={advice ? "ruler" : SEVERITY[state].icon} size={15} /><span>{badge}</span></span>}
        <span className="grow" />
        {value !== start && !unused && <button type="button" className="icon-button small" onClick={() => app.setParam(def.key, start)} title={`Back to ${showNumber(start)}`} aria-label={`Reset ${def.label} to ${showNumber(start)}`}><Icon name="reset" size={15} /></button>}
        <NumberBox def={def} value={value} invalid={error !== null || problems.length > 0} disabled={unused !== null} describedBy={id} onError={setError} />
      </div>
      <Slider def={def} value={value} spec={spec} tone={tone} disabled={unused !== null} describedBy={id} />
      <div id={id}>
        {error && <div className="note bad" role="alert"><Icon name="bad" size={16} /><p>{error}</p></div>}
        {problems.map((i) => <IssueNote key={i.message} spec={spec} issue={i} />)}
        {unused && <p className="help">{unused}</p>}
        {advice && <div className="note plain"><Icon name="ruler" size={16} /><p>{advice.title}. {open && advice.detail}</p></div>}
        {loud && !unused && top && (
          <div className={cx("note", top.severity)}>
            <Icon name={SEVERITY[top.severity].icon} size={16} />
            <p>{top.title}. {open && top.detail}</p>
            {fixable?.fix && <button type="button" className="fix" onClick={() => app.setParam(def.key, fixable.fix!.value)}>Use {showNumber(fixable.fix.value)}</button>}
          </div>
        )}
        {open && <p className="help">{def.help} From {def.min} to {def.max} {unitOf(def)}.{!loud && top?.severity === "match" ? ` ${top.detail}` : ""}</p>}
      </div>
    </div>
  );
}

export function OptionRow({ def, spec, hints, issues }: { def: OptionDef; spec: TrainSpec; hints: Hint[]; issues: SpecIssue[] }) {
  const id = useId();
  const value = spec.options[def.key]!;
  const put = (next: string | number | boolean) => app.change((d) => doc.setOption(d, d.selected, def.key, next));
  const problems = issues.filter((i) => i.path === `options.${def.key}`);
  const unused = problems.length === 0 ? whyUnused(spec, def.key) : null;
  return (
    <div className={cx("param option", unused && "unused")} data-param={def.key} id={`param-${def.key}`}>
      <div className="param-head" title={def.help}>
        <label className="param-name" htmlFor={id}>{def.label}</label>
        <span className="grow" />
        {def.type === "boolean" && <input id={id} type="checkbox" role="switch" className="switch" disabled={unused !== null} checked={Boolean(value)} onChange={(e) => put(e.target.checked)} />}
        {def.type === "integer" && (
          <span className="stepper">
            <button type="button" aria-label={`Fewer: ${def.label}`} disabled={unused !== null || Number(value) <= def.min} onClick={() => put(Number(value) - 1)}>&minus;</button>
            <input id={id} type="text" inputMode="numeric" disabled={unused !== null} value={String(value)} onChange={(e) => { const n = Number(e.target.value); if (/^\d+$/.test(e.target.value) && n >= def.min && n <= def.max) put(n); }} onFocus={(e) => e.target.select()} />
            <button type="button" aria-label={`More: ${def.label}`} disabled={unused !== null || Number(value) >= def.max} onClick={() => put(Number(value) + 1)}>+</button>
          </span>
        )}
        {def.type === "enum" && <select id={id} disabled={unused !== null} value={String(value)} onChange={(e) => put(e.target.value)}>{def.values.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}</select>}
      </div>
      {unused && <p className="help">{unused}</p>}
      {hints.filter((h) => h.option === def.key).map((h) => <div key={h.id} className="note plain"><Icon name="ruler" size={16} /><p>{h.title}. {h.badge}.</p></div>)}
      {problems.map((i) => <IssueNote key={i.message} spec={spec} issue={i} />)}
    </div>
  );
}
