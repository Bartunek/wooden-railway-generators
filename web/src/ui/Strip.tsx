import { useEffect, useRef } from "react";
import { isUnder } from "../../../shared/layout.ts";
import { MAX_PIECES } from "../../../shared/spec.ts";
import * as app from "../state/app.ts";
import * as doc from "../state/doc.ts";
import { check, checkLayout, verdictOf } from "../state/fit.ts";
import { Glyph } from "./Catalogue.tsx";
import { Icon } from "./icons.tsx";
import { cx, headline, SEVERITY } from "./words.ts";

export function Strip({ thumbs }: { thumbs: Record<string, string> }) {
  const present = app.useApp((s) => s.history.present);
  const target = app.useApp((s) => s.target);
  const { layout, ids, selected } = present;
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const item = list.current!.children[selected] as HTMLElement;
    // Not scrollIntoView: that would also move the page.
    const [left, right] = [item.offsetLeft - list.current!.offsetLeft, item.offsetLeft - list.current!.offsetLeft + item.offsetWidth];
    if (left < list.current!.scrollLeft) list.current!.scrollLeft = left - 20;
    else if (right > list.current!.scrollLeft + list.current!.clientWidth) list.current!.scrollLeft = right - list.current!.clientWidth + 20;
  }, [selected, ids]);
  const report = checkLayout(layout);
  const place = (i: number): string => {
    const { at } = layout.pieces[i]!;
    if (!at) return i === 0 ? "First piece" : "Lies loose";
    return isUnder(at) ? `Under ${at.under.piece + 1}, end ${at.under.end}` : `Joined to ${at.piece + 1}, end ${at.end}`;
  };
  const trouble = (i: number) => {
    const hints = report?.hints.filter((h) => h.pieces.at(-1) === i && (h.severity === "warn" || h.severity === "bad") && h.id !== "supports") ?? [];
    return { verdict: verdictOf(hints), title: hints.map((h) => h.title).join(". ") };
  };
  const now = layout.pieces[selected]!;
  const to = target ? { piece: ids.indexOf(target.id), end: target.end } : null;
  const canJoin = to !== null && to.piece >= 0 && now.at === null && layout.pieces.length > 1 && doc.joinPiece(present, selected, to) !== present;
  const size = report ? `${Math.round(report.size[0] / 10)} × ${Math.round(report.size[1] / 10)} cm` : "";
  return (
    <section className="strip" aria-label="Your layout">
      <ol ref={list}>
        {layout.pieces.map(({ spec }, i) => {
          const verdict = headline(check(spec));
          const joint = trouble(i);
          return (
            <li key={ids[i]} className={cx("piece-item", i === selected && "on")}>
              <button type="button" className="piece-button" aria-pressed={i === selected} data-piece={i} onClick={() => app.selectPiece(i)} title={joint.title || place(i)}>
                {thumbs[ids[i]!] ? <img src={thumbs[ids[i]!]} alt="" draggable={false} /> : <Glyph archetype={spec.archetype} color={Object.values(spec.colors)[0]!} />}
                <span className="piece-label"><b>{i + 1}</b>{" "}<span>{spec.name || "No name"}</span><i className={cx("dot", `is-${verdict.state}`)}><Icon name={verdict.icon} size={13} /><em className="sr">{verdict.word}</em></i></span>
                <small className={cx("place", joint.verdict !== "fits" && `is-${joint.verdict === "bad" ? "bad" : "warn"}`)}>{joint.verdict !== "fits" && <Icon name={SEVERITY[joint.verdict === "bad" ? "bad" : "warn"].icon} size={12} />}{place(i)}</small>
              </button>
            </li>
          );
        })}
        <li><button type="button" className="add-piece" disabled={doc.isFull(present)} onClick={app.duplicateSelected}><Icon name="copy" /><span>One more</span></button></li>
      </ol>
      <div className="strip-tools">
        <span className="layout-length">{size}<small>{layout.pieces.length} of {MAX_PIECES} pieces{report && report.loops > 0 ? `, ${report.loops} ${report.loops === 1 ? "loop" : "loops"}` : ""}</small></span>
        <div role="group" aria-label="Selected piece">
          {canJoin && <button type="button" className="button" onClick={() => { app.change((d) => doc.joinPiece(d, d.selected, to!)); app.set({ target: null }); }}><Icon name="link" size={16} />Join here</button>}
          <button type="button" className="icon-button" disabled={!doc.canTurn(present, selected)} title="Turn round: join it by its next end" aria-label="Turn the piece round" onClick={() => app.change((d) => doc.turnPiece(d, d.selected))}><Icon name="turn" /></button>
          <button type="button" className="icon-button" disabled={layout.pieces.length === 1} title={layout.pieces.length === 1 ? "A layout needs at least one piece" : "Remove"} aria-label="Remove from the layout" onClick={app.removeSelected}><Icon name="bin" /></button>
        </div>
      </div>
    </section>
  );
}
