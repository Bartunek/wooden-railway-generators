import type { PartResult } from "../api/types.ts";
import type { VehicleModel } from "../model3d/load.ts";
import * as app from "../state/app.ts";
import { showNumber } from "../state/fit.ts";
import { Icon } from "./icons.tsx";
import { cx } from "./words.ts";

const size = (p: PartResult) => [0, 1, 2].map((k) => showNumber(Number((p.bbox.max[k]! - p.bbox.min[k]!).toFixed(1)))).join(" × ");

export interface Buy {
  text: string;
  quantity: number;
}
/** What to buy for several vehicles, equal things added up. */
export function shoppingList(models: { parts: PartResult[] }[]): Buy[] {
  const sum = new Map<string, number>();
  for (const m of models) for (const p of m.parts) if (p.purchased) sum.set(p.purchase ?? p.label, (sum.get(p.purchase ?? p.label) ?? 0) + p.quantity);
  return [...sum].map(([text, quantity]) => ({ text, quantity }));
}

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
      <span className="part-text"><strong>{part.label}</strong><small>{part.purchased ? part.purchase : `${size(part)} mm`}</small></span>
      <span className="quantity" aria-label={`${part.quantity} pieces`}>{part.quantity}&times;</span>
      <button type="button" className={cx("icon-button small", only && "on")} aria-pressed={only} title={only ? "Show all parts" : "Show only this part"} aria-label={only ? "Show all parts" : `Show only ${part.label}`} onFocus={() => light(true)} onBlur={() => light(false)} onClick={() => put(new Set(only ? [] : others))}><Icon name="only" size={16} /></button>
      <button type="button" className={cx("icon-button small", off && "on")} aria-pressed={off} title={off ? "Show" : "Hide"} aria-label={`${off ? "Show" : "Hide"} ${part.label}`} onFocus={() => light(true)} onBlur={() => light(false)}
        onClick={() => { const next = new Set(hidden); for (const b of part.bodies) if (off) next.delete(b); else next.add(b); put(next); }}><Icon name={off ? "hide" : "eye"} size={16} /></button>
    </li>
  );
}

export function PartsPanel({ model, colors, hidden, models }: { model: VehicleModel | null; colors: Record<string, string>; hidden: ReadonlySet<string>; models: (VehicleModel | null)[] }) {
  if (!model) return <p className="quiet">The parts appear here when the model is ready.</p>;
  const make = model.parts.filter((p) => p.printable);
  const buy = model.parts.filter((p) => p.purchased);
  const pieces = (list: PartResult[]) => list.reduce((n, p) => n + p.quantity, 0);
  const all = models.filter((m): m is VehicleModel => m !== null);
  const list = shoppingList(all);
  return (
    <div className="parts">
      {hidden.size > 0 && <button type="button" className="button wide" onClick={() => app.set({ hidden: new Set() })}>Show all parts again</button>}
      {model.warnings.map((w) => <div key={w} className="note warn"><Icon name="warn" size={16} /><p>{w}</p></div>)}
      <h3>To make <span className="count">{pieces(make)}</span></h3>
      <ul>{make.map((p) => <Row key={p.body} part={p} colors={colors} hidden={hidden} />)}</ul>
      <h3>To buy <span className="count">{pieces(buy)}</span></h3>
      <ul>{buy.map((p) => <Row key={p.body} part={p} colors={colors} hidden={hidden} />)}</ul>
      {models.length > 1 && (
        <>
          <h3>To buy for the whole train</h3>
          {all.length < models.length && <p className="quiet">Some vehicles are still being built and are not counted yet.</p>}
          <ul className="shopping">{list.map((b) => <li key={b.text}><span className="quantity">{b.quantity}&times;</span> {b.text}</li>)}</ul>
        </>
      )}
      <button type="button" className="text-button" onClick={() => void navigator.clipboard.writeText(list.map((b) => `${b.quantity} x ${b.text}`).join("\n")).then(() => app.notify("info", "Shopping list copied."), () => app.notify("error", "The browser did not allow copying."))}>Copy the shopping list</button>
    </div>
  );
}
