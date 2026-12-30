/** The document (a layout and the piece being worked on) with undo and redo. Pure. */
import { MAX_PIECES, specFromPreset, type LayoutSpec, type PieceSpec } from "../../../shared/spec.ts";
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
export const firstDoc = (): Doc => docOf({ version: 1, name: "My layout", pieces: [specFromPreset("steam-fern")] });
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

const withPieces = (doc: Doc, pieces: PieceSpec[], ids: string[], selected: number): Doc => ({ layout: { ...doc.layout, pieces }, ids, selected: Math.max(0, Math.min(selected, pieces.length - 1)) });

export const current = (doc: Doc): PieceSpec => doc.layout.pieces[doc.selected]!;
export const isFull = (doc: Doc): boolean => doc.layout.pieces.length >= MAX_PIECES;

export const setPiece = (doc: Doc, index: number, change: (spec: PieceSpec) => PieceSpec): Doc => ({
  ...doc,
  layout: { ...doc.layout, pieces: doc.layout.pieces.map((v, i) => (i === index ? change(v) : v)) },
});
export const setParam = (doc: Doc, index: number, key: string, value: number): Doc => setPiece(doc, index, (v) => ({ ...v, params: { ...v.params, [key]: value } }));
export const setOption = (doc: Doc, index: number, key: string, value: OptionValue): Doc => setPiece(doc, index, (v) => ({ ...v, options: { ...v.options, [key]: value } }));
export const setColors = (doc: Doc, index: number, colors: Record<string, string>): Doc => setPiece(doc, index, (v) => ({ ...v, colors: { ...v.colors, ...colors } }));
export const renameLayout = (doc: Doc, name: string): Doc => ({ ...doc, layout: { ...doc.layout, name } });

/** Swaps the piece for another one. A new id, so that no old model stays on screen as if it were the new one. */
export const replacePiece = (doc: Doc, index: number, spec: PieceSpec): Doc => ({
  ...setPiece(doc, index, () => spec),
  ids: doc.ids.map((id, i) => (i === index ? newId() : id)),
});

export function insertPiece(doc: Doc, at: number, spec: PieceSpec): Doc {
  if (isFull(doc)) return doc;
  return withPieces(doc, doc.layout.pieces.toSpliced(at, 0, spec), doc.ids.toSpliced(at, 0, newId()), at);
}
export const duplicatePiece = (doc: Doc, index: number): Doc => insertPiece(doc, index + 1, structuredClone(doc.layout.pieces[index]!));
/** Puts a removed piece back, close to where it was. */
export function restorePiece(doc: Doc, at: number, spec: PieceSpec, id: string): Doc {
  if (isFull(doc)) return doc;
  const place = Math.min(at, doc.ids.length);
  return withPieces(doc, doc.layout.pieces.toSpliced(place, 0, spec), doc.ids.toSpliced(place, 0, id), place);
}
export function removePiece(doc: Doc, index: number): Doc {
  if (doc.layout.pieces.length === 1) return doc;
  return withPieces(doc, doc.layout.pieces.toSpliced(index, 1), doc.ids.toSpliced(index, 1), doc.selected > index ? doc.selected - 1 : doc.selected);
}
export function movePiece(doc: Doc, from: number, to: number): Doc {
  const count = doc.layout.pieces.length;
  if (from === to || to < 0 || to >= count) return doc;
  const order = doc.ids.map((_, i) => i);
  order.splice(to, 0, ...order.splice(from, 1));
  return withPieces(doc, order.map((i) => doc.layout.pieces[i]!), order.map((i) => doc.ids[i]!), order.indexOf(doc.selected));
}

/** The part of a spec that decides the shape. Names and colours do not need a new build. */
export const shapeKey = (spec: PieceSpec): string => JSON.stringify([spec.archetype, Object.entries(spec.params).sort(), Object.entries(spec.options).sort()]);
