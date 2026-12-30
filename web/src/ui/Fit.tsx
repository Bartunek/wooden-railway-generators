import { useState } from "react";
import { SOURCES, type Confidence, type SourceId } from "../../../shared/compat.ts";
import { CATALOG } from "../../../shared/catalog.ts";
import { measure, type Hint, type Known, type LayoutHint, type Severity } from "../../../shared/hints.ts";
import { linesOf } from "../../../shared/layout.ts";
import type { LayoutSpec, PieceSpec } from "../../../shared/spec.ts";
import * as app from "../state/app.ts";
import * as doc from "../state/doc.ts";
import { isMeasured, keepMeasured, known } from "../state/measured.ts";
import { check as checkSpec, checkLayout, readNumber, withOwnJoint, showNumber, showSize, verdictOf, type Check } from "../state/fit.ts";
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

function HintItem({ hint, spec }: { hint: Hint | LayoutHint; spec?: PieceSpec }) {
  const fix = "fix" in hint ? hint.fix : undefined;
  const param = hint.param && spec ? CATALOG[spec.archetype].params.find((p) => p.key === hint.param) : undefined;
  const label = fix ? `Set ${CATALOG[spec!.archetype].params.find((p) => p.key === fix.param)?.label.toLowerCase()} to ${showNumber(fix.value)}` : "";
  const first = "pieces" in hint ? hint.pieces.at(-1) : undefined;
  return (
    <li className={cx("hint", toneOf(hint))} data-hint={hint.id}>
      <Icon name={hint.severity === "ok" && hint.badge ? "ruler" : SEVERITY[hint.severity].icon} />
      <div>
        <h4>{hint.title}{hint.badge && <span className={cx("badge", `is-${toneOf(hint)}`)}>{hint.badge}</span>}</h4>
        <p>{hint.detail}</p>
        <div className="hint-actions">
          {fix && <button type="button" className="fix" onClick={() => app.change((d) => doc.setParam(d, d.selected, fix.param, fix.value))}>{label}</button>}
          {param && <button type="button" className="text-button" onClick={() => goToParam(param.key)}>Show {param.label.toLowerCase()}</button>}
          {first !== undefined && <button type="button" className="text-button" onClick={() => app.selectPiece(first)}>Select piece {first + 1}</button>}
        </div>
        {(hint.sourceIds.length > 0 || (hint.severity !== "ok" && hint.confidence === "none")) && <Sources confidence={hint.confidence} ids={hint.sourceIds} />}
      </div>
    </li>
  );
}

const FIELDS = [
  { key: "pegDiameter", side: "peg", label: "Peg head, across", mark: 1 }, { key: "pegNeck", side: "peg", label: "Peg neck, width", mark: 2 }, { key: "pegLength", side: "peg", label: "Peg, whole length", mark: 3 },
  { key: "socketDiameter", side: "socket", label: "Hole, across", mark: 4 }, { key: "slotWidth", side: "socket", label: "Slot, width", mark: 5 }, { key: "socketDepth", side: "socket", label: "Socket, whole depth", mark: 6 },
] as const;
type Field = (typeof FIELDS)[number]["key"];

/** The joint of the owner's own track: the least certain sizes of all, and how to settle them. */
function OwnJoint({ layout }: { layout: LayoutSpec }) {
  const { peg, socket } = known();
  const settled = isMeasured();
  const [text, setText] = useState<Record<Field, string>>({
    pegDiameter: peg ? String(peg.diameter) : "", pegNeck: peg ? String(peg.neck) : "", pegLength: peg ? showNumber(peg.reach + peg.diameter / 2) : "",
    socketDiameter: socket ? String(socket.diameter) : "", slotWidth: socket ? String(socket.slot) : "", socketDepth: socket ? showNumber(socket.reach + socket.diameter / 2) : "",
  });
  const v = Object.fromEntries(FIELDS.map((f) => [f.key, readNumber(text[f.key])])) as Record<Field, number | null>;
  const side = (diameter: number | null, narrow: number | null, long: number | null, words: string): { value: { diameter: number; narrow: number; reach: number } | null; error: string | null } => {
    if (diameter === null || narrow === null || long === null) return { value: null, error: null };
    const reach = Number((long - diameter / 2).toFixed(2));
    if (narrow >= diameter) return { value: null, error: `The ${words} must be narrower than the round part.` };
    if (diameter < 8 || diameter > 20 || reach < 7 || reach > 18) return { value: null, error: "These sizes are far from any published joint. Please measure again." };
    return { value: { diameter, narrow, reach }, error: null };
  };
  const [p, s] = [side(v.pegDiameter, v.pegNeck, v.pegLength, "neck"), side(v.socketDiameter, v.slotWidth, v.socketDepth, "slot")];
  const next: Known = { ...(p.value ? { peg: { diameter: p.value.diameter, neck: p.value.narrow, reach: p.value.reach } } : {}), ...(s.value ? { socket: { diameter: s.value.diameter, slot: s.value.narrow, reach: s.value.reach } } : {}) };
  const usable = p.value !== null || s.value !== null;
  return (
    <section className="measure" aria-labelledby="measure-title">
      <h3 id="measure-title"><Icon name="ruler" />{settled ? "The joint of your own track" : "Measure your own track first"}</h3>
      <p>{settled ? "Your measurement counts here instead of the published sizes. New pieces get a joint that suits it." : "BRIO publishes no sizes of its joints, and other sources disagree by up to 4 mm. Print the test piece and try it, or measure a bought piece. Either half will do."}</p>
      <svg viewBox="0 0 300 96" role="img" aria-label="A peg with its head 1, neck 2 and whole length 3, and a socket with its hole 4, slot 5 and whole depth 6.">
        <path className="wagon" d="M4 14h62v24h16.500a15 15 0 1 1 0 20H66v24H4z" />
        <path className="wagon" d="M296 14h-86v22h18.500a17 17 0 1 1 0 24H210v22h86z" />
        <path className="size" d="M95 33v30M92 36l3-3 3 3M92 60l3 3 3-3M72 38v20M69.500 40.500l2.500-2.500 2.500 2.500M69.500 55.500l2.500 2.500 2.500-2.500M66 90h43M66 84v9M109 70v23M241 31v34M238 34l3-3 3 3M238 62l3 3 3-3M218 36v24M215.500 38.500l2.500-2.500 2.500 2.500M215.500 57.500l2.500 2.500 2.500-2.500M210 90h48M210 84v9M258 70v23" />
        <text x="98" y="53">1</text><text x="76" y="53">2</text><text x="83" y="87">3</text><text x="245" y="53">4</text><text x="223" y="53">5</text><text x="230" y="87">6</text>
      </svg>
      <div className="measure-form own-joint">
        {FIELDS.map((f) => (
          <label key={f.key}><span><b>{f.mark}</b> {f.label}</span><span className="number"><input type="text" inputMode="decimal" data-field={f.key} value={text[f.key]} onChange={(e) => setText({ ...text, [f.key]: e.target.value })} /><span>mm</span></span></label>
        ))}
      </div>
      {[p.error, s.error].map((e) => e && <p key={e} className="error-text" role="alert">{e}</p>)}
      <button type="button" className="button" disabled={!usable} onClick={() => {
        const before = known();
        const old = new Map(layout.pieces.map((x, i) => [app.present().ids[i]!, x.spec.params]));
        const each = (d: doc.Doc, f: (spec: PieceSpec, id: string) => PieceSpec): doc.Doc => ({ ...d, layout: { ...d.layout, pieces: d.layout.pieces.map((x, i) => ({ ...x, spec: f(x.spec, d.ids[i]!) })) } });
        keepMeasured(next);
        app.change((d) => each(d, withOwnJoint));
        app.notify("info", `The joint of ${layout.pieces.length === 1 ? "this piece" : `all ${layout.pieces.length} pieces`} now suits your measurement.`, [], (d) => {
          keepMeasured(before);
          return each(d, (spec, id) => ({ ...spec, params: { ...spec.params, ...Object.fromEntries(Object.entries(old.get(id) ?? {}).filter(([key]) => /^(peg|socket|slot)/.test(key) && key in spec.params)) } }));
        });
      }}>{layout.pieces.length > 1 ? "Use for the whole layout" : "Use these sizes"}</button>
      {settled && <button type="button" className="text-button" onClick={() => { keepMeasured({}); app.change((d) => ({ ...d, layout: { ...d.layout } })); }}>Forget this measurement</button>}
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

function HintGroups({ hints, spec }: { hints: (Hint | LayoutHint)[]; spec?: PieceSpec }) {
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

/** Until someone measures real track. */
export const jointIsGuess = (spec: PieceSpec): boolean => !isMeasured() && (spec.archetype === "plug" || linesOf(spec).ends.some((e) => e.join !== "plain"));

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
  const guess = check.verdict !== "impossible" && jointIsGuess(check.spec);
  const inside = <><Icon name={icon} size={22} /><span><strong>{word}</strong><small>{alone}{guess && ". The joint is still a best guess"}</small></span></>;
  return onOpen ? <button type="button" className={cx("verdict", `is-${state}`)} data-verdict={check.verdict} onClick={onOpen}>{inside}<Icon name="right" size={16} /></button> : <div className={cx("verdict", `is-${state}`)} data-verdict={check.verdict}>{inside}</div>;
}

export function FitPanel({ spec, layout, check, pictured }: { spec: PieceSpec; layout: LayoutSpec; check: Check; pictured: boolean }) {
  const whole = layout.pieces.length > 1 ? checkLayout(layout) : null;
  const m = check.issues.length === 0 ? measure(spec) : null;
  return (
    <div className="fit">
      {check.issues.length > 0 && (
        <section>
          <h3>These values cannot be built</h3>
          <p className="quiet">{pictured ? "The picture shows the last piece that could." : "There is no picture until they can."}</p>
          {check.issues.map((i) => <IssueNote key={i.path + i.message} spec={spec} issue={i} />)}
        </section>
      )}
      {jointIsGuess(spec) || isMeasured() ? <OwnJoint layout={layout} /> : null}
      {m && (
        <dl className="sizes">
          <div><dt>Length</dt><dd>{showSize(m.size[0])}</dd></div>
          <div><dt>Width</dt><dd>{showSize(m.size[1])}</dd></div>
          <div><dt>Height</dt><dd>{showSize(m.size[2])}</dd></div>
          {m.trackLength > 0 && <div><dt>Track</dt><dd>{showSize(m.trackLength)}</dd></div>}
        </dl>
      )}
      {m && <p className="quiet">In mm{m.trackLength > 0 && ", with pegs. Track is the length along its middle, without pegs"}.</p>}
      {whole && <section><h3>In this layout</h3><HintGroups hints={whole.hints} /></section>}
      {whole && check.hints.length > 0 && <h3>{spec.name || "This piece"}</h3>}
      <HintGroups hints={check.hints} spec={spec} />
    </div>
  );
}

export const layoutVerdict = (layout: LayoutSpec) => {
  const checks = layout.pieces.map((p) => checkSpec(p.spec));
  if (checks.some((c) => c.verdict === "impossible")) return "impossible" as const;
  return verdictOf([...checks.flatMap((c) => c.hints), ...checkLayout(layout)!.hints]);
};
