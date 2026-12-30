import type { PartResult } from "../api/types.ts";
import type { PieceModel } from "../model3d/load.ts";
import { CATALOG } from "../../../shared/catalog.ts";
import type { LayoutSpec } from "../../../shared/spec.ts";
import * as app from "../state/app.ts";
import { shapeKey } from "../state/doc.ts";
import { showSize } from "../state/fit.ts";
import { Icon } from "./icons.tsx";
import { cx } from "./words.ts";

const size = (p: PartResult) => [0, 1, 2].map((k) => showSize(p.bbox.max[k]! - p.bbox.min[k]!)).join(" × ");

function Row({ part, colors, hidden }: { part: PartResult; colors: Record<string, string>; hidden: ReadonlySet<string> }) {
  const off = part.bodies.every((b) => hidden.has(b));
  const all = app.buildOf(app.present().ids[app.present().selected]!).model?.bodies.map((b) => b.name) ?? [];
  const others = all.filter((b) => !part.bodies.includes(b));
  const only = !off && others.length > 0 && others.every((b) => hidden.has(b));
  const light = (on: boolean) => app.set({ highlight: new Set(on ? part.bodies : []) });
  const put = (next: Set<string>) => app.set({ hidden: next });
  return (
    <li className={cx("part", off && "off")} onPointerEnter={() => light(true)} onPointerLeave={() => light(false)} data-part={part.label}>
      <i className="chip" style={{ background: colors[part.slot] }} aria-hidden="true" />
      <span className="part-text"><strong>{part.label}</strong><small>{size(part)} mm, {part.print.supports === "none" ? "no supports" : "small supports"}</small></span>
      <span className="quantity" aria-label={`${part.quantity} pieces`}>{part.quantity}&times;</span>
      <button type="button" className={cx("icon-button small", only && "on")} aria-pressed={only} title={only ? "Show all parts" : "Show only this part"} aria-label={only ? "Show all parts" : `Show only ${part.label}`} onFocus={() => light(true)} onBlur={() => light(false)} onClick={() => put(new Set(only ? [] : others))}><Icon name="only" size={16} /></button>
      <button type="button" className={cx("icon-button small", off && "on")} aria-pressed={off} title={off ? "Show" : "Hide"} aria-label={`${off ? "Show" : "Hide"} ${part.label}`} onFocus={() => light(true)} onBlur={() => light(false)}
        onClick={() => { const next = new Set(hidden); for (const b of part.bodies) if (off) next.delete(b); else next.add(b); put(next); }}><Icon name={off ? "hide" : "eye"} size={16} /></button>
    </li>
  );
}

/** Which different pieces a layout needs. A right curve with grooves on both sides is a left one turned over. */
export function partsList(layout: LayoutSpec): { text: string; quantity: number }[] {
  const sum = new Map<string, { text: string; quantity: number }>();
  for (const { spec } of layout.pieces) {
    const twin = spec.options["both"] === true && "hand" in spec.options ? { ...spec, options: { ...spec.options, hand: "either way up" } } : spec;
    const key = shapeKey(twin) + JSON.stringify(spec.colors);
    const found = sum.get(key);
    if (found) found.quantity++;
    else sum.set(key, { text: spec.name || CATALOG[spec.archetype].label, quantity: 1 });
  }
  return [...sum.values()].sort((a, b) => b.quantity - a.quantity);
}

export function PartsPanel({ model, colors, hidden, layout }: { model: PieceModel | null; colors: Record<string, string>; hidden: ReadonlySet<string>; layout: LayoutSpec }) {
  if (!model) return <p className="quiet">The parts appear here when the model is ready.</p>;
  const list = partsList(layout);
  const volume = model.parts.reduce((sum, p) => sum + p.volume_mm3 * p.quantity, 0) / 1000;
  return (
    <div className="parts">
      {hidden.size > 0 && <button type="button" className="button wide" onClick={() => app.set({ hidden: new Set() })}>Show all parts again</button>}
      {model.warnings.map((w) => <div key={w} className="note warn"><Icon name="warn" size={16} /><p>{w}</p></div>)}
      <h3>Parts of this piece <span className="count">{model.parts.reduce((n, p) => n + p.quantity, 0)}</span></h3>
      <ul>{model.parts.map((p) => <Row key={p.body} part={p} colors={colors} hidden={hidden} />)}</ul>
      <p className="quiet">{showSize(volume)} cm³ of material when solid.</p>
      {layout.pieces.length > 1 && (
        <>
          <h3>For the whole layout <span className="count">{layout.pieces.length}</span></h3>
          <ul className="shopping" data-testid="layout-parts">{list.map((b, i) => <li key={i}><span className="quantity">{b.quantity}&times;</span> {b.text}</li>)}</ul>
          <p className="quiet">Left and right versions count as one where the grooves are on both sides: turn the piece over.</p>
          <button type="button" className="text-button" onClick={() => void navigator.clipboard.writeText(list.map((b) => `${b.quantity} x ${b.text}`).join("\n")).then(() => app.notify("info", "List copied."), () => app.notify("error", "The browser did not allow copying."))}>Copy the list</button>
        </>
      )}
    </div>
  );
}
