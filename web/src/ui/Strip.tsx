import { useEffect, useRef } from "react";
import { evaluateConsist } from "../../../shared/hints.ts";
import { MAX_VEHICLES } from "../../../shared/spec.ts";
import * as app from "../state/app.ts";
import * as doc from "../state/doc.ts";
import { check, showSize, verdictOf } from "../state/fit.ts";
import { layOut } from "../view/layout.ts";
import { Glyph } from "./Catalogue.tsx";
import { Icon } from "./icons.tsx";
import { cx, SEVERITY, VERDICT } from "./words.ts";

export function Strip({ thumbs }: { thumbs: Record<string, string> }) {
  const { train, ids, selected } = app.useApp((s) => s.history.present);
  const { scope, shape } = app.useApp((s) => s.view);
  const from = useRef<number | null>(null);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const item = list.current!.children[selected] as HTMLElement;
    // Not scrollIntoView: that would also move the page.
    const [left, right] = [item.offsetLeft - list.current!.offsetLeft, item.offsetLeft - list.current!.offsetLeft + item.offsetWidth];
    if (left < list.current!.scrollLeft) list.current!.scrollLeft = left - 20;
    else if (right > list.current!.scrollLeft + list.current!.clientWidth) list.current!.scrollLeft = right - list.current!.clientWidth + 20;
  }, [selected, ids]);
  const possible = train.vehicles.every((v) => check(v).issues.length === 0);
  const report = possible ? evaluateConsist(train) : null;
  // In a curve the couplers meet at an angle, so the same train covers a different length of track.
  const curved = report && scope === "train" && shape !== "straight" ? layOut(train.vehicles, shape).length : null;
  const move = (to: number) => app.change((d) => doc.moveVehicle(d, d.selected, to));
  const coupling = (i: number) => {
    const hints = report?.hints.filter((h) => h.vehicles[0] === i) ?? [];
    const verdict = verdictOf(hints);
    return { verdict, title: hints.filter((h) => h.severity === "warn" || h.severity === "bad").map((h) => h.title).join(". ") || "These two couple well" };
  };
  return (
    <section className="strip" aria-label="Your train">
      <ol ref={list}>
        {train.vehicles.map((v, i) => {
          const verdict = VERDICT[check(v).verdict];
          const joint = i > 0 ? coupling(i - 1) : null;
          return (
            <li key={ids[i]} className={cx("wagon-item", i === selected && "on")}>
              {joint && (
                <button type="button" className={cx("joint", joint.verdict !== "fits" && `is-${joint.verdict === "bad" ? "bad" : "warn"}`)} title={joint.title} aria-label={`Coupling ${i} to ${i + 1}: ${joint.title}`} onClick={() => app.set({ tab: "fit" })}>
                  {joint.verdict === "fits" ? <span className="link-line" /> : <Icon name={SEVERITY[joint.verdict === "bad" ? "bad" : "warn"].icon} size={16} />}
                </button>
              )}
              <button type="button" className="wagon-button" draggable aria-pressed={i === selected} data-vehicle={i} onClick={() => app.selectVehicle(i)}
                onDragStart={(e) => { from.current = i; e.dataTransfer.setData("text/x-vehicle", String(i)); e.dataTransfer.effectAllowed = "move"; }}
                onDragOver={(e) => { if (from.current !== null) e.preventDefault(); }}
                onDrop={(e) => { if (from.current === null) return; e.preventDefault(); e.stopPropagation(); const start = from.current; from.current = null; app.change((d) => doc.moveVehicle(d, start, i)); }}
                onDragEnd={() => { from.current = null; }}
                onKeyDown={(e) => { if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight") && i === selected) { e.preventDefault(); move(i + (e.key === "ArrowLeft" ? -1 : 1)); } }}>
                {thumbs[ids[i]!] ? <img src={thumbs[ids[i]!]} alt="" draggable={false} /> : <Glyph archetype={v.archetype} color={Object.values(v.colors)[0]!} />}
                <span className="wagon-label"><b>{i + 1}</b>{" "}<span>{v.name || "No name"}</span><i className={cx("dot", `is-${verdict.state}`)}><Icon name={verdict.icon} size={13} /><em className="sr">{verdict.word}</em></i></span>
              </button>
            </li>
          );
        })}
        <li><button type="button" className="add-vehicle" disabled={train.vehicles.length >= MAX_VEHICLES} onClick={() => { app.change((d) => doc.duplicateVehicle(d, d.selected)); app.setView({ scope: "train" }); }}><Icon name="copy" /><span>Duplicate</span></button></li>
      </ol>
      <div className="strip-tools">
        <span className="train-length">{report ? `${showSize(report.totalLength)} mm` : ""}{curved !== null && <small>{showSize(curved)} mm of track in this curve</small>}<small>{train.vehicles.length} of {MAX_VEHICLES} vehicles</small></span>
        <div role="group" aria-label="Selected vehicle">
          <button type="button" className="icon-button" disabled={selected === 0} title="Move forward" aria-label="Move forward in the train" onClick={() => move(selected - 1)}><Icon name="left" /></button>
          <button type="button" className="icon-button" disabled={selected === train.vehicles.length - 1} title="Move back" aria-label="Move back in the train" onClick={() => move(selected + 1)}><Icon name="right" /></button>
          <button type="button" className="icon-button" disabled={train.vehicles.length === 1} title={train.vehicles.length === 1 ? "A train needs at least one vehicle" : "Remove"} aria-label="Remove from the train" onClick={() => { const { name } = train.vehicles[selected]!; app.change((d) => doc.removeVehicle(d, d.selected)); app.notify("info", `Removed ${name}.`, [], true); }}><Icon name="bin" /></button>
        </div>
      </div>
    </section>
  );
}
