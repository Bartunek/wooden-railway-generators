/** The one store of the app: document, view settings, models and messages. */
import { useSyncExternalStore } from "react";
import { MAX_JSON_LENGTH, parseConsist, parseSpec, safeFileName, serializeConsist, type ConsistSpec, type SpecIssue, type TrainSpec } from "../../../shared/spec.ts";
import { download, getExports, getHealth } from "../api/client.ts";
import { Builds, type VehicleState } from "../api/builds.ts";
import type { ExportTarget, Health } from "../api/types.ts";
import { loadVehicle, type VehicleModel } from "../model3d/load.ts";
import type { DrawStyle, SectionAxis, ViewInput } from "../view/input.ts";
import type { TrackShape } from "../view/layout.ts";
import type { MoodName } from "../view/moods.ts";
import * as doc from "./doc.ts";
import { check } from "./fit.ts";

export type Tab = "shape" | "fit" | "parts";
export type Dialog = "export" | "picture" | "new" | null;

export interface ViewSettings {
  mode: ViewInput["mode"];
  scope: ViewInput["scope"];
  shape: TrackShape;
  style: DrawStyle;
  dimensions: boolean;
  clearance: boolean;
  section: { axis: SectionAxis; at: number } | null;
  explode: number;
  mood: MoodName;
  track: boolean;
}

export interface AppState {
  history: doc.History;
  /** The parameter being dragged. */
  live: string | null;
  param: string | null;
  view: ViewSettings;
  tab: Tab;
  dialog: Dialog;
  catalogOpen: boolean;
  hidden: ReadonlySet<string>;
  highlight: ReadonlySet<string>;
  link: { status: "waiting" | "ready" | "offline" | "no-solidcraft"; health: Health | null };
  exports: ExportTarget[] | null;
  /** Counts up when a model arrives. */
  models: number;
  notice: { id: number; kind: "info" | "error"; text: string; details: string[]; undo?: boolean } | null;
}

const STORE_KEY = "train-generator.train";
const VIEW_KEY = "train-generator.view";

const firstView: ViewSettings = { mode: "realistic", scope: "vehicle", shape: "straight", style: "shaded", dimensions: true, clearance: false, section: null, explode: 0, mood: "studio", track: true };

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch { /* private window or full disk: the app still works */ }
}

function savedTrain(): doc.Doc {
  const text = read(STORE_KEY);
  const train = text ? parseConsist(text) : null;
  return train?.ok ? doc.docOf(train.value) : doc.firstDoc();
}
function savedView(): ViewSettings {
  try {
    const v = JSON.parse(read(VIEW_KEY) ?? "{}") as Partial<ViewSettings>;
    return {
      ...firstView,
      ...(v.mode === "technical" ? { mode: v.mode } : {}),
      ...(["shaded", "lines", "hidden"].includes(v.style as string) ? { style: v.style! } : {}),
      ...(["studio", "morning", "lamp"].includes(v.mood as string) ? { mood: v.mood! } : {}),
    };
  } catch {
    return firstView;
  }
}

let state: AppState = {
  history: doc.start(savedTrain()), live: null, param: null, view: savedView(), tab: "shape", dialog: null, catalogOpen: false,
  hidden: new Set(), highlight: new Set(), link: { status: "waiting", health: null }, exports: null, models: 0, notice: null,
};
const listeners = new Set<() => void>();

export const getState = (): AppState => state;
export function useApp<T>(pick: (s: AppState) => T): T {
  return useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => pick(state));
}

const builds = new Builds<VehicleModel>({ build: loadVehicle, dispose: (m) => m.dispose(), onChange: () => set({ models: state.models + 1 }) });
export const buildOf = (id: string): VehicleState<VehicleModel> => builds.get(id);

/** Each vehicle as it was when it was added or opened, to go back to. */
const starts = new Map<string, TrainSpec>();
function remember(): void {
  const { train, ids } = state.history.present;
  for (const [i, id] of ids.entries()) if (!starts.has(id)) starts.set(id, train.vehicles[i]!);
}
remember();
export const startOf = (id: string): TrainSpec => starts.get(id)!;

let saveTimer: ReturnType<typeof setTimeout> | undefined;

export function set(change: Partial<AppState>): void {
  const before = state;
  state = { ...state, ...change };
  if (state.view !== before.view) write(VIEW_KEY, JSON.stringify(state.view));
  if (state.history.present !== before.history.present) {
    remember();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 300);
  }
  if (state.history.present !== before.history.present || state.live !== before.live || state.link.status !== before.link.status) request();
  for (const f of listeners) f();
}

/** Only trains that can be opened again are kept. */
function save(): void {
  const { train } = state.history.present;
  if (train.vehicles.every((v) => check(v).issues.length === 0) && train.name.trim() !== "") write(STORE_KEY, serializeConsist(train));
}

function wanted() {
  const { train, ids, selected } = state.history.present;
  return train.vehicles.map((spec, i) => ({ id: ids[i]!, spec, live: i === selected && state.live !== null, valid: check(spec).issues.length === 0 }));
}
function request(): void {
  if (state.link.status === "ready") builds.want(wanted());
}
export const retryBuilds = (): void => builds.retry(wanted());

// ---------------------------------------------------------------- editing

export const present = (): doc.Doc => state.history.present;

export function change(next: (d: doc.Doc) => doc.Doc, tag: string | null = null): void {
  const before = present();
  const history = doc.edit(state.history, next(before), tag);
  const now = history.present;
  const other = now.ids[now.selected] !== before.ids[before.selected];
  set({ history, ...(other ? fresh() : {}) });
}
/** Settings that belong to one vehicle's parts. */
const fresh = (): Partial<AppState> => ({ hidden: new Set(), highlight: new Set(), param: null, view: { ...state.view, section: null, explode: 0 } });

export const setParam = (key: string, value: number, dragging = false): void => change((d) => doc.setParam(d, d.selected, key, value), dragging ? `param:${key}` : null);
export const setLive = (key: string | null): void => set({ live: key, ...(key === null ? { history: doc.settle(state.history) } : {}) });
export const undo = (): void => step(doc.undo);
export const redo = (): void => step(doc.redo);
function step(f: (h: doc.History) => doc.History): void {
  const history = f(state.history);
  if (history !== state.history) set({ history, live: null });
}
export function selectVehicle(index: number): void {
  const history = doc.select(state.history, index);
  if (history !== state.history) set({ history, ...fresh() });
}
export const setView = (view: Partial<ViewSettings>): void => set({ view: { ...state.view, ...view } });

let notices = 0;
export function notify(kind: "info" | "error", text: string, details: string[] = [], undoable = false): void {
  const id = ++notices;
  set({ notice: { id, kind, text, details, ...(undoable ? { undo: true } : {}) } });
  if (kind === "info") setTimeout(() => state.notice?.id === id && set({ notice: null }), 7000);
}

// ---------------------------------------------------------------- files

export function saveFile(): void {
  const { train } = present();
  const bad = train.vehicles.findIndex((v) => check(v).issues.length > 0);
  if (bad >= 0) return notify("error", `Vehicle ${bad + 1} cannot be built yet. Fix it before you save.`, check(train.vehicles[bad]!).issues.map((i) => i.message));
  if (train.name.trim() === "") return notify("error", "Give the train a name before you save it.");
  download(new Blob([serializeConsist(train)], { type: "application/json" }), `${safeFileName(train.name)}.train.json`);
}

export function openTrain(train: ConsistSpec, text: string): void {
  change(() => doc.docOf(train));
  set({ view: { ...state.view, scope: train.vehicles.length > 1 ? "train" : "vehicle" }, dialog: null });
  notify("info", text, [], true);
}

const read1 = (issue: SpecIssue): string => (issue.path ? `${issue.path}: ${issue.message}` : issue.message);

export async function openFile(file: File): Promise<void> {
  if (file.size > MAX_JSON_LENGTH * 4) return notify("error", `${file.name} is too large to be a train.`);
  const text = await file.text();
  const train = parseConsist(text);
  if (train.ok) return openTrain(train.value, `Opened ${train.value.name}.`);
  // A single vehicle is welcome too.
  const one = parseSpec(text);
  if (one.ok) return openTrain({ version: 1, name: one.value.name, vehicles: [one.value] }, `Opened ${one.value.name}.`);
  const single = /"archetype"/.test(text) && !/"vehicles"/.test(text);
  notify("error", `${file.name} could not be opened. Your train is unchanged.`, (single ? one.errors : train.errors).slice(0, 6).map(read1));
}

// ---------------------------------------------------------------- connection to the local server

export async function connect(): Promise<void> {
  try {
    const health = await getHealth();
    if (!health.solidcraft.found) return set({ link: { status: "no-solidcraft", health } });
    set({ link: { status: "ready", health } });
    if (!state.exports) void getExports().then((exports) => set({ exports }), () => undefined);
  } catch {
    set({ link: { status: "offline", health: null } });
  }
}
