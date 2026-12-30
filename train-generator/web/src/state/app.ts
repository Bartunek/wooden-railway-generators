/** The one store of the app: document, view settings, models and messages. */
import { useSyncExternalStore } from "react";
import { MAX_JSON_LENGTH, MAX_VEHICLES, safeFileName, serializeConsist, specFromPreset, type ConsistSpec, type TrainSpec } from "../../../shared/spec.ts";
import { download, getExports, getHealth } from "../api/client.ts";
import { Builds, type VehicleState } from "../api/builds.ts";
import type { ExportTarget, Health } from "../api/types.ts";
import { loadVehicle, type VehicleModel } from "../model3d/load.ts";
import type { DrawStyle, SectionAxis, ViewInput } from "../view/input.ts";
import type { TrackShape } from "../view/layout.ts";
import type { MoodName } from "../view/moods.ts";
import * as doc from "./doc.ts";
import { bringIntoRange, outOfRange, parseDraft } from "./draft.ts";
import { check, raiseDeck } from "./fit.ts";
import { known, rereadMeasured } from "./measured.ts";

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

export interface Rescued {
  text: string;
  /** Read with these changes, or not read at all because of these errors. */
  read: boolean;
  details: string[];
  /** The browser would not keep the copy, so nothing may be written over the original. */
  unsafe: boolean;
}
/** What the button in a message takes back: that change alone, whatever happened since. */
interface Undo {
  after: doc.Doc;
  revert(d: doc.Doc): doc.Doc;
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
  /** Another tab saved a different train. Nothing is saved here until the user chooses. */
  conflict: boolean;
  notice: { id: number; kind: "info" | "error"; text: string; details: string[]; undo?: Undo } | null;
  /** The text of a stored train that could not be read, or only with changes. It is kept until the user lets go of it. */
  rescued: Rescued | null;
}

const STORE_KEY = "train-generator.train";
const VIEW_KEY = "train-generator.view";
const RESCUE_KEY = "train-generator.unreadable-train";

const firstView: ViewSettings = { mode: "realistic", scope: "vehicle", shape: "straight", style: "shaded", dimensions: true, clearance: false, section: null, explode: 0, mood: "studio", track: true };

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    // Private window or full disk: the app still works.
    return false;
  }
}

function savedTrain(): doc.Doc {
  const text = read(STORE_KEY);
  const train = text ? parseDraft(text) : null;
  if (text && train && (!train.ok || train.changes.length > 0)) rescued = keepCopy(text, train);
  return train?.ok ? doc.docOf(train.value) : doc.firstDoc();
}

/** Before anything can be written over it, a train that this version cannot read in full goes to a place of its own. */
function keepCopy(text: string, train: ReturnType<typeof parseDraft>): Rescued {
  const copy = { text, read: train.ok, details: (train.ok ? train.changes : train.errors.map((e) => (e.path ? `${e.path}: ${e.message}` : e.message))).slice(0, 8) };
  const older = read(RESCUE_KEY);
  // An older copy that nobody has looked at yet must not be lost either.
  if (older !== null && !older.includes(JSON.stringify(text))) write(`${RESCUE_KEY}.${Date.now()}`, older);
  return { ...copy, unsafe: !write(RESCUE_KEY, JSON.stringify(copy)) };
}
/** A copy from an earlier visit. */
function keptCopy(): Rescued | null {
  try {
    const copy = JSON.parse(read(RESCUE_KEY) ?? "null") as Rescued | null;
    return copy && typeof copy.text === "string" ? { text: copy.text, read: copy.read === true, details: Array.isArray(copy.details) ? copy.details.map(String) : [], unsafe: false } : null;
  } catch {
    return null;
  }
}
let rescued: Rescued | null = null;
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
  hidden: new Set(), highlight: new Set(), link: { status: "waiting", health: null }, exports: null, models: 0, conflict: false, notice: null, rescued: rescued ?? keptCopy(),
};
const listeners = new Set<() => void>();

export const getState = (): AppState => state;
export function useApp<T>(pick: (s: AppState) => T): T {
  return useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => pick(state));
}

const builds = new Builds<VehicleModel>({ build: loadVehicle, dispose: (m) => m.dispose(), keep: 10, onChange: () => set({ models: state.models + 1 }) });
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
    saveTimer = state.conflict ? undefined : setTimeout(save, 300);
  }
  if (state.history.present !== before.history.present || state.live !== before.live || state.link.status !== before.link.status) request();
  for (const f of listeners) f();
}

/** Drafts are kept as they are, also with impossible values: a reload brings back the same train and the same notes. */
function save(): void {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  if (!state.conflict && !state.rescued?.unsafe) write(STORE_KEY, serializeConsist(state.history.present.train));
}

/** Call once, when the app starts. */
export function watchStorage(): void {
  // An edit just before the page closes must not get lost.
  const flush = () => { if (saveTimer !== undefined) save(); };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
  // Only other tabs cause this event.
  window.addEventListener("storage", (e) => {
    if (rereadMeasured()) set({});
    if (e.key !== STORE_KEY || e.newValue === null) return;
    if (e.newValue === serializeConsist(state.history.present.train)) {
      if (state.conflict) set({ conflict: false });
      return;
    }
    clearTimeout(saveTimer);
    saveTimer = undefined;
    if (!state.conflict) set({ conflict: true });
  });
}
export function settleConflict(use: "other" | "this"): void {
  const text = use === "other" ? read(STORE_KEY) : null;
  const train = text === null ? null : parseDraft(text);
  set({ conflict: false, ...(text !== null && train && (!train.ok || train.changes.length > 0) ? { rescued: keepCopy(text, train) } : {}) });
  if (train?.ok) change(() => doc.docOf(train.value));
  save();
}

export function downloadRescued(): void {
  if (!state.rescued) return;
  download(new Blob([state.rescued.text], { type: "application/json" }), "saved-train-original.json");
  // The user has it now.
  if (state.rescued.unsafe) set({ rescued: { ...state.rescued, unsafe: false } });
}
export function forgetRescued(): void {
  try {
    localStorage.removeItem(RESCUE_KEY);
  } catch { /* nothing was kept */ }
  set({ rescued: null });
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

/** A vehicle to add. If the user measured the magnets of their wagons, it gets that height at once. */
export function newVehicle(presetId: string): TrainSpec {
  const spec = specFromPreset(presetId);
  const { magnetHeight } = known();
  if (magnetHeight === undefined || spec.options.coupler === "none") return spec;
  const measured = { ...spec, params: { ...spec.params, couplerHeight: magnetHeight } };
  if (check(measured).issues.length === 0) return measured;
  // High magnets need a higher deck to sit under.
  return raiseDeck(measured) ?? measured;
}
export const newTrain = (): doc.Doc => doc.docOf({ version: 1, name: "My train", vehicles: [newVehicle("steam-fern")] });

/** Moves every value of the train that lies outside the present limits to the closest allowed one. */
export function repairTrain(): void {
  const { train, ids } = present();
  const found = train.vehicles.flatMap((v, i) => outOfRange(v).map((o) => `Vehicle ${i + 1}: ${o.label} from ${o.value} to ${o.to}`));
  if (found.length === 0) return;
  const old = new Map(ids.map((id, i) => [id, train.vehicles[i]!]));
  change((d) => ({ ...d, train: { ...d.train, vehicles: d.train.vehicles.map(bringIntoRange) } }));
  notify("info", found.length === 1 ? "Brought one value into range." : `Brought ${found.length} values into range.`, found.slice(0, 8), (d) => ({
    ...d,
    train: { ...d.train, vehicles: d.train.vehicles.map((v, i) => {
      const before = old.get(d.ids[i]!);
      return before ? outOfRange(before).reduce((s, o) => { const [group, key] = o.path.split(".") as ["params" | "options", string]; return { ...s, [group]: { ...s[group], [key]: o.value } }; }, v) : v;
    }) },
  }));
}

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
/** Call it right after the change that `revert` takes back. */
export function notify(kind: "info" | "error", text: string, details: string[] = [], revert?: (d: doc.Doc) => doc.Doc): void {
  const id = ++notices;
  set({ notice: { id, kind, text, details, ...(revert ? { undo: { after: present(), revert } } : {}) } });
  if (kind === "info") setTimeout(() => state.notice?.id === id && set({ notice: null }), revert || details.length > 0 ? 20_000 : 7000);
}

/** The button in a message. */
export function undoNotice(): void {
  const { undo: back } = state.notice ?? {};
  set({ notice: null });
  if (!back) return;
  // Nothing happened since: take the step back. Otherwise undo only this one, as a new step.
  if (present() === back.after) return undo();
  const before = present();
  change(back.revert);
  if (present() === before) notify("error", `There is no room for it: a train holds at most ${MAX_VEHICLES} vehicles.`);
}

export function removeSelected(): void {
  const { train, ids, selected } = present();
  const [spec, id] = [train.vehicles[selected]!, ids[selected]!];
  change((d) => doc.removeVehicle(d, d.selected));
  notify("info", `Removed ${spec.name || "a vehicle without a name"}.`, [], (d) => doc.restoreVehicle(d, selected, spec, id));
}

// ---------------------------------------------------------------- files

/** Which vehicles still need work, in words. */
const unfinished = (train: ConsistSpec): string[] => train.vehicles.flatMap((v, i) => {
  const c = check(v);
  return [...c.issues.map((issue) => `Vehicle ${i + 1}: ${issue.message}`), ...(c.unnamed ? [`Vehicle ${i + 1} has no name.`] : [])];
});

export function saveFile(): void {
  const { train } = present();
  const name = `${safeFileName(train.name)}.train.json`;
  download(new Blob([serializeConsist(train)], { type: "application/json" }), name);
  const open = unfinished(train);
  if (open.length > 0) notify("info", `Saved ${name} as a draft. It still needs some work.`, open.slice(0, 4));
}

export function openTrain(train: ConsistSpec, text: string, changes: string[] = []): void {
  const before = present();
  change(() => doc.docOf(train));
  set({ view: { ...state.view, scope: train.vehicles.length > 1 ? "train" : "vehicle" }, dialog: null });
  const details = [...changes, ...unfinished(train)];
  notify("info", text, details.length > 6 ? [...details.slice(0, 6), `And ${details.length - 6} more.`] : details, () => before);
}

export async function openFile(file: File): Promise<void> {
  if (file.size > MAX_JSON_LENGTH * 4) return notify("error", `${file.name} is too large to be a train.`);
  const train = parseDraft(await file.text());
  if (train.ok) return openTrain(train.value, `Opened ${train.value.name.trim() || "a train without a name"}.`, train.changes);
  notify("error", `${file.name} could not be opened. Your train is unchanged.`, train.errors.slice(0, 6).map((e) => (e.path ? `${e.path}: ${e.message}` : e.message)));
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
