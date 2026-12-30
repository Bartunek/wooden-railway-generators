import { useState } from "react";
import { COMPAT, SOURCES, type Confidence, type SourceId } from "../../../shared/compat.ts";
import { CATALOG } from "../../../shared/catalog.ts";
import { MAGNET_CENTRE_RANGE, measure, type ConsistHint, type Hint, type Severity } from "../../../shared/hints.ts";
import type { ConsistSpec, TrainSpec } from "../../../shared/spec.ts";
import * as app from "../state/app.ts";
import * as doc from "../state/doc.ts";
import { keepMeasured, known } from "../state/measured.ts";
import { check as checkSpec, checkTrain, readNumber, showNumber, showSize, verdictOf, type Check } from "../state/fit.ts";
import { Icon } from "./icons.tsx";
import { IssueNote } from "./Param.tsx";
import { CONFIDENCE, cx, headline, SEVERITY, toneOf } from "./words.ts";

/** Shows a parameter in the customiser and puts the focus there. */
export function goToParam(key: string): void {
  app.set({ tab: "shape" });
  requestAnimationFrame(() => {
    let row = document.getElementById(`param-${key}`);
    const reveal = () => {
      row = document.getElementById(`param-${key}`);
      row?.closest("details")?.setAttribute("open", "");
      row?.scrollIntoView({ block: "center" });
      row?.querySelector<HTMLElement>("input,select")?.focus({ preventScroll: true });
    };
    if (row) return reveal();
    // It is folded away with the advanced settings.
    for (const b of document.querySelectorAll<HTMLButtonElement>('.group .text-button[aria-expanded="false"]')) b.click();
    requestAnimationFrame(reveal);
  });
}

export function Sources({ confidence, ids }: { confidence: Confidence; ids: SourceId[] }) {
  const list = ids.map((id) => ({ id, ...SOURCES[id] }));
  return (
    <p className="sources">
      <span className={cx("confidence", `c-${confidence}`)}>{CONFIDENCE[confidence]}</span>
      {list.map((s) => (s.url ? <a key={s.id} href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : <span key={s.id}>{s.title}</span>))}
    </p>
  );
}

function HintItem({ hint, spec }: { hint: Hint | ConsistHint; spec?: TrainSpec }) {
  const single = !("vehicles" in hint);
  const fix = hint.fix;
  const param = hint.param && spec ? CATALOG[spec.archetype].params.find((p) => p.key === hint.param) : undefined;
  const label = fix && "vehicle" in fix ? `Set vehicle ${fix.vehicle + 1} to ${showNumber(fix.value)}` : fix ? `Set ${CATALOG[spec!.archetype].params.find((p) => p.key === fix.param)?.label.toLowerCase()} to ${showNumber(fix.value)}` : "";
  return (
    <li className={cx("hint", toneOf(hint))} data-hint={hint.id}>
      <Icon name={hint.severity === "ok" && hint.badge ? "ruler" : SEVERITY[hint.severity].icon} />
      <div>
        <h4>{hint.title}{hint.badge && <span className={cx("badge", `is-${toneOf(hint)}`)}>{hint.badge}</span>}</h4>
        <p>{hint.detail}</p>
        <div className="hint-actions">
          {fix && <button type="button" className="fix" onClick={() => app.change((d) => doc.setParam(d, "vehicle" in fix ? fix.vehicle : d.selected, fix.param, fix.value))}>{label}</button>}
          {single && param && <button type="button" className="text-button" onClick={() => goToParam(param.key)}>Show {param.label.toLowerCase()}</button>}
        </div>
        {(hint.sourceIds.length > 0 || (hint.severity !== "ok" && hint.confidence === "none")) && <Sources confidence={hint.confidence} ids={hint.sourceIds} />}
      </div>
    </li>
  );
}

/** The least certain number of all, and how to settle it. */
function MagnetHeight({ spec, train }: { spec: TrainSpec; train: ConsistSpec }) {
  const [low, setLow] = useState("");
  const [high, setHigh] = useState("");
  const q = COMPAT.magnetCentreAboveGrooveFloor;
  const def = CATALOG[spec.archetype].params.find((p) => p.key === "couplerHeight")!;
  const [a, b] = [readNumber(low), readNumber(high)];
  const centre = a !== null && b !== null && b > a ? Math.round((a + b) * 5) / 10 : null;
  const usable = centre !== null && centre >= def.min && centre <= def.max;
  const couplers = train.vehicles.filter((v) => v.options.coupler !== "none").length;
  if (spec.options.coupler === "none") return null;
  const { magnetHeight } = known();
  const settled = magnetHeight !== undefined;
  return (
    <section className="measure" aria-labelledby="measure-title">
      <h3 id="measure-title"><Icon name="ruler" />{settled ? "Your measured magnet height" : "Measure the magnet height first"}</h3>
      {settled && <p>You measured <strong>{showNumber(magnetHeight)} mm</strong> on a bought wagon, and that counts. New vehicles get it at once. This one has <strong>{showNumber(spec.params.couplerHeight)} mm</strong>.</p>}
      <p>{settled ? "For comparison: sources" : "Nobody has published this size. Sources"} put it anywhere from {showNumber(MAGNET_CENTRE_RANGE.min)} to {showNumber(MAGNET_CENTRE_RANGE.max)} mm above the groove floor, which is where the wheels stand, like the table below.{!settled && <> This app starts at {showNumber(q.nominal)}. If it is wrong, your train may not couple with bought wagons. Now: <strong>{showNumber(spec.params.couplerHeight)} mm</strong>.</>}</p>
      <svg viewBox="0 0 300 104" role="img" aria-label="A bought wagon on a flat table. Measure from the table to the lower and the upper edge of the magnet.">
        <path className="table" d="M6 88h288" />
        <path className="wagon" d="M14 28h176v36H14zM34 64h150v6H34z" />
        <circle className="wagon" cx="58" cy="69" r="19" /><circle className="wagon" cx="150" cy="69" r="19" /><circle className="wagon" cx="58" cy="69" r="3" /><circle className="wagon" cx="150" cy="69" r="3" />
        <path className="wagon" d="M190 51h13v18h-13z" /><path className="magnet" d="M203 50h6v20h-6z" />
        <path className="size" d="M212 70h24M212 50h60M229 70v18M265 50v38M226 75l3-5 3 5M226 83l3 5 3-5M262 55l3-5 3 5M262 83l3 5 3-5" />
        <text x="236" y="83">1</text><text x="272" y="74">2</text>
      </svg>
      <ol>
        <li>Put a bought wagon on a flat table, not on track.</li>
        <li>Measure from the table to the lower edge (1) and the upper edge (2) of its magnet.</li>
      </ol>
      <div className="measure-form">
        <label>Lower edge <span className="number"><input type="text" inputMode="decimal" value={low} onChange={(e) => setLow(e.target.value)} /><span>mm</span></span></label>
        <label>Upper edge <span className="number"><input type="text" inputMode="decimal" value={high} onChange={(e) => setHigh(e.target.value)} /><span>mm</span></span></label>
        <button type="button" className="button" disabled={!usable} onClick={() => {
          const before = known().magnetHeight ?? null;
          const old = new Map(train.vehicles.map((v, i) => [app.present().ids[i]!, v.params.couplerHeight]));
          keepMeasured(centre!);
          app.change((d) => ({ ...d, train: { ...d.train, vehicles: d.train.vehicles.map((v) => (v.options.coupler === "none" ? v : { ...v, params: { ...v.params, couplerHeight: centre! } })) } }));
          app.notify("info", `Magnet centre set to ${showNumber(centre!)} mm on ${couplers === 1 ? "this vehicle" : `all ${couplers} vehicles`}.`, [], (d) => {
            keepMeasured(before);
            return { ...d, train: { ...d.train, vehicles: d.train.vehicles.map((v, i) => ({ ...v, params: { ...v.params, couplerHeight: old.get(d.ids[i]!) ?? v.params.couplerHeight } })) } };
          });
        }}>{usable ? `Use ${showNumber(centre)} mm${couplers > 1 ? " for the whole train" : ""}` : "Use this height"}</button>
      </div>
      {a !== null && b !== null && b <= a && <p className="error-text" role="alert">The upper edge must be higher than the lower one.</p>}
      {centre !== null && !usable && <p className="error-text" role="alert">That gives {showNumber(centre)} mm. Only {def.min} to {def.max} mm can be built, so please measure again.</p>}
      {settled && <button type="button" className="text-button" onClick={() => { keepMeasured(null); app.change((d) => ({ ...d, train: { ...d.train } })); }}>Forget this measurement</button>}
      <Sources confidence={q.confidence} ids={q.sources} />
    </section>
  );
}

const ORDER: { severity: Severity; title: string; open: boolean }[] = [
  { severity: "bad", title: "Will not fit", open: true },
  { severity: "warn", title: "Check these", open: true },
  { severity: "near", title: "One step from a usual value", open: true },
  { severity: "match", title: "On a usual value", open: false },
  { severity: "ok", title: "Good to know", open: false },
];

function HintGroups({ hints, spec }: { hints: (Hint | ConsistHint)[]; spec?: TrainSpec }) {
  const advice = hints.filter((h) => h.severity === "ok" && h.badge);
  return <>{advice.length > 0 && (
    <details className="hints" open>
      <summary>Advice<span className="count">{advice.length}</span><Icon name="chevron" size={16} /></summary>
      <ul>{advice.map((h) => <HintItem key={h.id} hint={h} {...(spec ? { spec } : {})} />)}</ul>
    </details>
  )}{ORDER.map(({ severity, title, open }) => {
    const list = hints.filter((h) => h.severity === severity && !(h.severity === "ok" && h.badge));
    return list.length > 0 && (
      <details key={severity} className={cx("hints", severity)} open={open}>
        <summary>{title}<span className="count">{list.length}</span><Icon name="chevron" size={16} /></summary>
        <ul>{list.map((h) => <HintItem key={h.id} hint={h} {...(spec ? { spec } : {})} />)}</ul>
      </details>
    );
  })}</>;
}

/** Until someone measures a real wagon. */
export const magnetIsGuess = (spec: TrainSpec): boolean => spec.options.coupler !== "none" && known().magnetHeight === undefined;

export function Verdict({ check, onOpen }: { check: Check; onOpen?: () => void }) {
  const { icon, word, state, open } = headline(check);
  const count = (s: Severity) => check.hints.filter((h) => h.severity === s).length;
  const [bad, warn, near] = [count("bad"), count("warn"), count("near")];
  const text = check.verdict === "impossible" ? check.issues[0]!.message
    : [bad && `${bad} ${bad === 1 ? "problem" : "problems"}`, warn && `${warn} to check`, near && `${near} close to a usual value`].filter(Boolean).join(", ")
      || (open > 0 ? `${open} ${open === 1 ? "thing" : "things"} to try on your own track` : "Not tried on real track yet");
  // The one thing to know, if there is only one.
  const only = check.hints.filter((h) => h.severity === "warn" || h.severity === "bad");
  const alone = check.verdict !== "impossible" && only.length === 1 ? only[0]!.title : text;
  const guess = check.verdict !== "impossible" && magnetIsGuess(check.spec);
  const inside = <><Icon name={icon} size={22} /><span><strong>{word}</strong><small>{alone}{guess && ". Magnet height is still a guess"}</small></span></>;
  return onOpen ? <button type="button" className={cx("verdict", `is-${state}`)} data-verdict={check.verdict} onClick={onOpen}>{inside}<Icon name="right" size={16} /></button> : <div className={cx("verdict", `is-${state}`)} data-verdict={check.verdict}>{inside}</div>;
}

export function FitPanel({ spec, train, check, pictured }: { spec: TrainSpec; train: ConsistSpec; check: Check; pictured: boolean }) {
  const whole = train.vehicles.length > 1 ? checkTrain(train) : null;
  const m = check.issues.length === 0 ? measure(spec) : null;
  return (
    <div className="fit">
      {check.issues.length > 0 && (
        <section>
          <h3>These values cannot be built</h3>
          <p className="quiet">{pictured ? "The picture shows the last vehicle that could." : "There is no picture until they can."}</p>
          {check.issues.map((i) => <IssueNote key={i.path + i.message} spec={spec} issue={i} />)}
        </section>
      )}
      <MagnetHeight spec={spec} train={train} />
      {m && (
        <dl className="sizes">
          <div><dt>Length</dt><dd>{showSize(m.totalLength)}</dd></div>
          <div><dt>Width</dt><dd>{showSize(spec.params.bodyWidth)}</dd></div>
          <div><dt>Height</dt><dd>{showSize(m.overallHeight)}</dd></div>
          <div><dt>Axle height</dt><dd>{showSize(m.axleHeight)}</dd></div>
        </dl>
      )}
      {m && <p className="quiet">In mm. Heights count from the bottom of the track groove, where the wheels run.</p>}
      {whole && <section><h3>In this train</h3><HintGroups hints={whole.hints} /></section>}
      {whole && check.hints.length > 0 && <h3>{spec.name || "This vehicle"}</h3>}
      <HintGroups hints={check.hints} spec={spec} />
    </div>
  );
}

export const trainVerdict = (train: ConsistSpec) => {
  const checks = train.vehicles.map(checkSpec);
  if (checks.some((c) => c.verdict === "impossible")) return "impossible" as const;
  return verdictOf([...checks.flatMap((c) => c.hints), ...checkTrain(train)!.hints]);
};
