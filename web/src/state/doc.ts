/** The document (a layout and the piece being worked on) with undo and redo. Pure. */
import { placeLayout, raisedJoints, suitableEnd, type EndRef } from "../../../shared/layout.ts";
import { endIds, MAX_PIECES, specFromPreset, type LayoutItem, type LayoutSpec, type PieceSpec } from "../../../shared/spec.ts";
import type { OptionValue } from "../../../shared/catalog.ts";

export interface Doc {
  layout: LayoutSpec;
  /** One stable id per piece, in the same order. */
  ids: string[];
  selected: number;
}

export interface History {
  past: Doc[];
  present: Doc;
  future: Doc[];
  /** Edits with the same tag in a row count as one step, such as one drag of a slider. */
  tag: string | null;
}

const LIMIT = 200;
let counter = 0;
const newId = (): string => `v${++counter}`;

export const docOf = (layout: LayoutSpec, selected = 0): Doc => ({ layout, ids: layout.pieces.map(newId), selected });
export const firstDoc = (): Doc => docOf({ version: 1, name: "My layout", pieces: [{ spec: specFromPreset("switch-large"), at: null }] });
export const start = (doc: Doc): History => ({ past: [], present: doc, future: [], tag: null });

export function edit(h: History, next: Doc, tag: string | null = null): History {
  if (next === h.present) return h;
  if (tag !== null && tag === h.tag) return { ...h, present: next, future: [] };
  return { past: [...h.past, h.present].slice(-LIMIT), present: next, future: [], tag };
}
/** The next edit starts a new step, whatever its tag. */
export const settle = (h: History): History => (h.tag === null ? h : { ...h, tag: null });

export function undo(h: History): History {
  const last = h.past.at(-1);
  return last ? { past: h.past.slice(0, -1), present: last, future: [h.present, ...h.future], tag: null } : h;
}
export function redo(h: History): History {
  const [next, ...rest] = h.future;
  return next ? { past: [...h.past, h.present], present: next, future: rest, tag: null } : h;
}
/** Choosing another piece is not a step to undo. */
export const select = (h: History, index: number): History =>
  index === h.present.selected || !h.present.layout.pieces[index] ? h : { ...h, present: { ...h.present, selected: index }, tag: null };

// ---------------------------------------------------------------- changes to a document

export const specs = (doc: Doc): PieceSpec[] => doc.layout.pieces.map((p) => p.spec);
export const current = (doc: Doc): PieceSpec => doc.layout.pieces[doc.selected]!.spec;
export const isFull = (doc: Doc): boolean => doc.layout.pieces.length >= MAX_PIECES;

/** A piece whose place is told by ids, so that pieces can come, go and change their order. */
interface Loose {
  id: string;
  spec: PieceSpec;
  at: { to: string; end: EndRef["end"]; own: EndRef["end"] | null } | null;
}
const loosen = (doc: Doc): Loose[] => doc.layout.pieces.map(({ spec, at }, i) => ({
  id: doc.ids[i]!, spec,
  at: at === null ? null : "under" in at ? { to: doc.ids[at.under.piece]!, end: at.under.end, own: null } : { to: doc.ids[at.piece]!, end: at.end, own: at.own },
}));

/** Puts pieces back into a document. Whatever a piece can no longer be joined to is let go: it then lies loose. */
function gather(doc: Doc, list: Loose[], selected: string): Doc {
  const byId = new Map(list.map((p) => [p.id, p]));
  const taken = new Set<string>();
  const take = (...keys: string[]) => {
    if (keys.some((k) => taken.has(k))) return false;
    for (const k of keys) taken.add(k);
    return true;
  };
  const sound = list.map((p): Loose => {
    const { at } = p;
    const other = at && byId.get(at.to);
    if (!at) return p;
    const support = p.spec.archetype === "support";
    const fits = other !== undefined && other !== null && other.id !== p.id && endIds(other.spec).includes(at.end) && (support ? at.own === null : at.own !== null && endIds(p.spec).includes(at.own));
    return fits && take(...(support ? [`under ${at.to}${at.end}`] : [`${at.to}${at.end}`, `${p.id}${at.own}`])) ? p : { ...p, at: null };
  });
  // Every piece comes after the one it is joined to. Going round in a circle is not possible: such a piece is let go.
  const order: Loose[] = [];
  const placed = new Set<string>();
  for (let left = sound; left.length > 0; ) {
    const ready = left.filter((p) => p.at === null || placed.has(p.at.to));
    if (ready.length === 0) {
      left = left.map((p, i) => (i === 0 ? { ...p, at: null } : p));
      continue;
    }
    // One at a time keeps the order as close to the old one as it can be.
    const next = ready[0]!;
    order.push(next);
    placed.add(next.id);
    left = left.filter((p) => p !== next);
  }
  const index = new Map(order.map((p, i) => [p.id, i]));
  const pieces = order.map(({ spec, at }): LayoutItem => ({ spec, at: at === null ? null : at.own === null ? { under: { piece: index.get(at.to)!, end: at.end } } : { piece: index.get(at.to)!, end: at.end, own: at.own } }));
  return { layout: { ...doc.layout, pieces }, ids: order.map((p) => p.id), selected: index.get(selected) ?? Math.min(doc.selected, order.length - 1) };
}

export function setPiece(doc: Doc, index: number, change: (spec: PieceSpec) => PieceSpec): Doc {
  const old = doc.layout.pieces[index]!.spec;
  const spec = change(old);
  // Sizes never change which ends there are.
  if (spec.archetype === old.archetype && endIds(spec).join() === endIds(old).join()) return { ...doc, layout: { ...doc.layout, pieces: doc.layout.pieces.map((p, i) => (i === index ? { ...p, spec } : p)) } };
  return gather(doc, loosen(doc).map((p, i) => (i === index ? { ...p, spec } : p)), doc.ids[doc.selected]!);
}
export const setParam = (doc: Doc, index: number, key: string, value: number): Doc => setPiece(doc, index, (v) => ({ ...v, params: { ...v.params, [key]: value } }));
export const setOption = (doc: Doc, index: number, key: string, value: OptionValue): Doc => setPiece(doc, index, (v) => ({ ...v, options: { ...v.options, [key]: value } }));
export const setColors = (doc: Doc, index: number, colors: Record<string, string>): Doc => setPiece(doc, index, (v) => ({ ...v, colors: { ...v.colors, ...colors } }));
export const renameLayout = (doc: Doc, name: string): Doc => ({ ...doc, layout: { ...doc.layout, name } });

/** Swaps the piece for another one, which is joined in the same way where that is possible. A new id, so that no old model stays on screen as if it were the new one. */
export function replacePiece(doc: Doc, index: number, spec: PieceSpec): Doc {
  const [old, id] = [doc.ids[index]!, newId()];
  const list = loosen(doc).map((p, i): Loose => {
    if (i !== index) return p.at?.to === old ? { ...p, at: { ...p.at, to: id } } : p;
    if (!p.at) return { ...p, id, spec };
    if (spec.archetype === "support") return { id, spec, at: { ...p.at, own: null } };
    const own = p.at.own !== null && endIds(spec).includes(p.at.own) ? p.at.own : endIds(spec)[0] ?? null;
    return { id, spec, at: { ...p.at, own } };
  });
  return gather(doc, list, index === doc.selected ? id : doc.ids[doc.selected]!);
}

/** Joins a new piece to an open end, or stands a support under it. Without a place it lies loose. */
export function addPiece(doc: Doc, spec: PieceSpec, to: EndRef | null): Doc {
  if (isFull(doc)) return doc;
  const id = newId();
  let at: Loose["at"] = null;
  if (to) {
    const place = { to: doc.ids[to.piece]!, end: to.end };
    const target = placeLayout(doc.layout).open.find((e) => e.piece === to.piece && e.end === to.end);
    const own = target ? suitableEnd(spec, target.join) : null;
    at = spec.archetype === "support" ? { ...place, own: null } : own ? { ...place, own } : null;
  }
  return gather(doc, [...loosen(doc), { id, spec, at }], id);
}
/** Puts a removed piece back where it was, if that place is still free. */
export function restorePiece(doc: Doc, before: Doc, id: string): Doc {
  if (isFull(doc) || doc.ids.includes(id)) return doc;
  const old = loosen(before);
  const back = old.find((p) => p.id === id)!;
  const now = loosen(doc);
  // Its neighbours come back to it, unless they were joined to something else meanwhile.
  const list = now.map((p) => {
    const was = old.find((o) => o.id === p.id)?.at;
    return was?.to === id ? { ...p, at: was } : p;
  });
  const at = Math.min(before.ids.indexOf(id), list.length);
  return gather(doc, list.toSpliced(at, 0, back), id);
}
/** Takes a piece out. What was joined to it moves up to its place, one chain of pieces at most; the rest lies loose. */
export function removePiece(doc: Doc, index: number): Doc {
  if (doc.layout.pieces.length === 1) return doc;
  const list = loosen(doc);
  const gone = list[index]!;
  let used = false;
  const rest = list.flatMap((p): Loose[] => {
    if (p === gone) return [];
    if (p.at?.to !== gone.id) return [p];
    if (used || !gone.at || gone.at.own === null || p.at.own === null) return [{ ...p, at: null }];
    used = true;
    return [{ ...p, at: { to: gone.at.to, end: gone.at.end, own: p.at.own } }];
  });
  // Supports that stood under the lost piece go with it.
  const kept = rest.filter((p) => !(p.spec.archetype === "support" && p.at === null && list.find((o) => o.id === p.id)!.at?.to === gone.id));
  const next = kept[Math.min(index, kept.length - 1)] ?? kept[0];
  if (!next) return doc;
  return gather(doc, kept, index === doc.selected ? (gone.at && kept.some((p) => p.id === gone.at!.to) ? gone.at.to : next.id) : doc.ids[doc.selected]!);
}
/** Joins a loose piece, with everything that hangs on it, to an open end. */
export function joinPiece(doc: Doc, index: number, to: EndRef): Doc {
  const target = placeLayout(doc.layout).open.find((e) => e.piece === to.piece && e.end === to.end);
  const spec = doc.layout.pieces[index]!.spec;
  if (!target || to.piece === index) return doc;
  const list = loosen(doc);
  const id = doc.ids[index]!;
  const free = openEnds(doc, index);
  const wanted = suitableEnd(spec, target.join);
  const own = wanted && free.includes(wanted) ? wanted : free[0] ?? null;
  if (own === null && spec.archetype !== "support") return doc;
  // A piece cannot hang on its own followers.
  for (let up: string | undefined = doc.ids[to.piece]!; up; up = list.find((p) => p.id === up)!.at?.to) if (up === id) return doc;
  return gather(doc, list.map((p) => (p.id === id ? { ...p, at: { to: doc.ids[to.piece]!, end: to.end, own: spec.archetype === "support" ? null : own } } : p)), id);
}
/** Uses the next free end of the piece for the joint to the one before it. */
export function turnPiece(doc: Doc, index: number): Doc {
  const { at, spec } = doc.layout.pieces[index]!;
  if (!at || "under" in at) return doc;
  const ids = endIds(spec);
  const free = [at.own, ...openEnds(doc, index)];
  for (let i = 1; i < ids.length; i++) {
    const next = ids[(ids.indexOf(at.own) + i) % ids.length]!;
    if (free.includes(next)) return { ...doc, layout: { ...doc.layout, pieces: doc.layout.pieces.map((p, k) => (k === index ? { ...p, at: { ...at, own: next } } : p)) } };
  }
  return doc;
}
export const canTurn = (doc: Doc, index: number): boolean => turnPiece(doc, index) !== doc;

/** Ends of a piece that no other piece is joined to. */
export function openEnds(doc: Doc, index: number): EndRef["end"][] {
  const used = new Set(doc.layout.pieces.flatMap(({ at }, i) => (!at || "under" in at ? [] : [...(at.piece === index ? [at.end] : []), ...(i === index ? [at.own] : [])])));
  return endIds(doc.layout.pieces[index]!.spec).filter((e) => !used.has(e));
}

/** Where the next piece goes: the end that was clicked, or the best open one. */
export function nextPlace(doc: Doc, spec: PieceSpec, wanted: { id: string; end: EndRef["end"] } | null): EndRef | null {
  const placed = placeLayout(doc.layout);
  const chosen = wanted ? { piece: doc.ids.indexOf(wanted.id), end: wanted.end } : null;
  if (spec.archetype === "support") {
    const raised = raisedJoints(doc.layout, placed);
    const same = (r: EndRef | null) => r !== null && chosen !== null && r.piece === chosen.piece && r.end === chosen.end;
    const free = raised.filter((r) => r.support === null);
    const found = free.find((r) => same(r.a) || same(r.b)) ?? free.find((r) => !r.carried) ?? free[0];
    return found ? { piece: found.a.piece, end: found.a.end } : null;
  }
  if (spec.archetype === "plug") return null;
  const { open } = placed;
  if (chosen && open.some((e) => e.piece === chosen.piece && e.end === chosen.end)) return chosen;
  // First the ends of the selected piece, pegs before sockets so that the track grows forwards, then the latest ones.
  const mine = open.filter((e) => e.piece === doc.selected);
  const list = [...mine.filter((e) => e.join === "peg"), ...mine.filter((e) => e.join !== "peg"), ...open.filter((e) => e.piece !== doc.selected).toReversed()];
  const suits = list.filter((e) => e.join !== "plain");
  const found = suits[0] ?? list[0];
  return found ? { piece: found.piece, end: found.end } : null;
}

/** The part of a spec that decides the shape. Names and colours do not need a new build. */
export const shapeKey = (spec: PieceSpec): string => JSON.stringify([spec.archetype, Object.entries(spec.params).sort(), Object.entries(spec.options).sort()]);
