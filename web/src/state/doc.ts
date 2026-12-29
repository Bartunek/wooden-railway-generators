/** The document (a train and the vehicle being worked on) with undo and redo. Pure. */
import { MAX_VEHICLES, specFromPreset, type ConsistSpec, type TrainSpec } from "../../../shared/spec.ts";
import type { OptionValue } from "../../../shared/catalog.ts";

export interface Doc {
  train: ConsistSpec;
  /** One stable id per vehicle, in the same order. */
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

export const docOf = (train: ConsistSpec, selected = 0): Doc => ({ train, ids: train.vehicles.map(newId), selected });
export const firstDoc = (): Doc => docOf({ version: 1, name: "My train", vehicles: [specFromPreset("steam-fern")] });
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
/** Choosing another vehicle is not a step to undo. */
export const select = (h: History, index: number): History =>
  index === h.present.selected || !h.present.train.vehicles[index] ? h : { ...h, present: { ...h.present, selected: index }, tag: null };

// ---------------------------------------------------------------- changes to a document

const withVehicles = (doc: Doc, vehicles: TrainSpec[], ids: string[], selected: number): Doc => ({ train: { ...doc.train, vehicles }, ids, selected: Math.max(0, Math.min(selected, vehicles.length - 1)) });

export const current = (doc: Doc): TrainSpec => doc.train.vehicles[doc.selected]!;
export const isFull = (doc: Doc): boolean => doc.train.vehicles.length >= MAX_VEHICLES;

export const setVehicle = (doc: Doc, index: number, change: (spec: TrainSpec) => TrainSpec): Doc => ({
  ...doc,
  train: { ...doc.train, vehicles: doc.train.vehicles.map((v, i) => (i === index ? change(v) : v)) },
});
export const setParam = (doc: Doc, index: number, key: string, value: number): Doc => setVehicle(doc, index, (v) => ({ ...v, params: { ...v.params, [key]: value } }));
export const setOption = (doc: Doc, index: number, key: string, value: OptionValue): Doc => setVehicle(doc, index, (v) => ({ ...v, options: { ...v.options, [key]: value } }));
export const setColors = (doc: Doc, index: number, colors: Record<string, string>): Doc => setVehicle(doc, index, (v) => ({ ...v, colors: { ...v.colors, ...colors } }));
export const renameTrain = (doc: Doc, name: string): Doc => ({ ...doc, train: { ...doc.train, name } });

/** Swaps the vehicle for another one. A new id, so that no old model stays on screen as if it were the new one. */
export const replaceVehicle = (doc: Doc, index: number, spec: TrainSpec): Doc => ({
  ...setVehicle(doc, index, () => spec),
  ids: doc.ids.map((id, i) => (i === index ? newId() : id)),
});

export function insertVehicle(doc: Doc, at: number, spec: TrainSpec): Doc {
  if (isFull(doc)) return doc;
  return withVehicles(doc, doc.train.vehicles.toSpliced(at, 0, spec), doc.ids.toSpliced(at, 0, newId()), at);
}
export const duplicateVehicle = (doc: Doc, index: number): Doc => insertVehicle(doc, index + 1, structuredClone(doc.train.vehicles[index]!));
/** Puts a removed vehicle back, close to where it was. */
export function restoreVehicle(doc: Doc, at: number, spec: TrainSpec, id: string): Doc {
  if (isFull(doc)) return doc;
  const place = Math.min(at, doc.ids.length);
  return withVehicles(doc, doc.train.vehicles.toSpliced(place, 0, spec), doc.ids.toSpliced(place, 0, id), place);
}
export function removeVehicle(doc: Doc, index: number): Doc {
  if (doc.train.vehicles.length === 1) return doc;
  return withVehicles(doc, doc.train.vehicles.toSpliced(index, 1), doc.ids.toSpliced(index, 1), doc.selected > index ? doc.selected - 1 : doc.selected);
}
export function moveVehicle(doc: Doc, from: number, to: number): Doc {
  const count = doc.train.vehicles.length;
  if (from === to || to < 0 || to >= count) return doc;
  const order = doc.ids.map((_, i) => i);
  order.splice(to, 0, ...order.splice(from, 1));
  return withVehicles(doc, order.map((i) => doc.train.vehicles[i]!), order.map((i) => doc.ids[i]!), order.indexOf(doc.selected));
}

/** The part of a spec that decides the shape. Names and colours do not need a new build. */
export const shapeKey = (spec: TrainSpec): string => JSON.stringify([spec.archetype, Object.entries(spec.params).sort(), Object.entries(spec.options).sort()]);
