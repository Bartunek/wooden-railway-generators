/** The one store of the app: document, view settings, models and messages. */
import { useSyncExternalStore } from "react";
import { MAX_JSON_LENGTH, MAX_PIECES, safeFileName, serializeLayout, specFromPreset, type LayoutSpec, type PieceSpec } from "../../../shared/spec.ts";
import { download, getExports, getHealth } from "../api/client.ts";
import { Builds, type PieceState } from "../api/builds.ts";
import type { ExportTarget, Health } from "../api/types.ts";
import { loadPiece, type PieceModel } from "../model3d/load.ts";
import type { DrawStyle, SectionAxis, ViewInput } from "../view/input.ts";
import type { MoodName } from "../view/moods.ts";
import { placeLayout, raisedJoints, type EndRef } from "../../../shared/layout.ts";
import * as doc from "./doc.ts";
import { bringIntoRange, outOfRange, parseDraft } from "./draft.ts";
import { check, withOwnJoint } from "./fit.ts";
import { rereadMeasured } from "./measured.ts";

export type Tab = "shape" | "fit" | "parts";
export type Dialog = "export" | "picture" | "new" | null;

export interface ViewSettings {
  mode: ViewInput["mode"];
  scope: ViewInput["scope"];
  /** A toy train on the track. */
  train: boolean;
  style: DrawStyle;
  dimensions: boolean;
  clearance: boolean;
  section: { axis: SectionAxis; at: number } | null;
  explode: number;
  mood: MoodName;
  /** Bought track at the open ends. */
  neighbours: boolean;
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
  /** The open end that was clicked: the next piece goes there. */
  target: { id: string; end: EndRef["end"] } | null;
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
  /** Another tab saved a different layout. Nothing is saved here until the user chooses. */
  conflict: boolean;
  notice: { id: number; kind: "info" | "error"; text: string; details: string[]; undo?: Undo } | null;
  /** The text of a stored layout that could not be read, or only with changes. It is kept until the user lets go of it. */
  rescued: Rescued | null;
}

const STORE_KEY = "track-generator.layout";
const VIEW_KEY = "track-generator.view";
const RESCUE_KEY = "track-generator.unreadable-layout";

const firstView: ViewSettings = { mode: "realistic", scope: "piece", train: false, style: "shaded", dimensions: true, clearance: false, section: null, explode: 0, mood: "studio", neighbours: false };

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

function savedLayout(): doc.Doc {
  const text = read(STORE_KEY);
  const layout = text ? parseDraft(text) : null;
  if (text && layout && (!layout.ok || layout.changes.length > 0)) rescued = keepCopy(text, layout);
  return layout?.ok ? doc.docOf(layout.value) : doc.firstDoc();
}

/** Before anything can be written over it, a layout that this version cannot read in full goes to a place of its own. */
function keepCopy(text: string, layout: ReturnType<typeof parseDraft>): Rescued {
  const copy = { text, read: layout.ok, details: (layout.ok ? layout.changes : layout.errors.map((e) => (e.path ? `${e.path}: ${e.message}` : e.message))).slice(0, 8) };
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
  history: doc.start(savedLayout()), live: null, param: null, target: null, view: savedView(), tab: "shape", dialog: null, catalogOpen: false,
  hidden: new Set(), highlight: new Set(), link: { status: "waiting", health: null }, exports: null, models: 0, conflict: false, notice: null, rescued: rescued ?? keptCopy(),
};
const listeners = new Set<() => void>();

export const getState = (): AppState => state;
export function useApp<T>(pick: (s: AppState) => T): T {
  return useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => pick(state));
}

const builds = new Builds<PieceModel>({ build: loadPiece, dispose: (m) => m.dispose(), keep: 10, onChange: () => set({ models: state.models + 1 }) });
export const buildOf = (id: string): PieceState<PieceModel> => builds.get(id);

/** Each piece as it was when it was added or opened, to go back to. */
const starts = new Map<string, PieceSpec>();
function remember(): void {
  const { layout, ids } = state.history.present;
  for (const [i, id] of ids.entries()) if (!starts.has(id)) starts.set(id, layout.pieces[i]!.spec);
}
remember();
export const startOf = (id: string): PieceSpec => starts.get(id)!;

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

/** Drafts are kept as they are, also with impossible values: a reload brings back the same layout and the same notes. */
function save(): void {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  if (!state.conflict && !state.rescued?.unsafe) write(STORE_KEY, serializeLayout(state.history.present.layout));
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
    if (e.newValue === serializeLayout(state.history.present.layout)) {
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
  const layout = text === null ? null : parseDraft(text);
  set({ conflict: false, ...(text !== null && layout && (!layout.ok || layout.changes.length > 0) ? { rescued: keepCopy(text, layout) } : {}) });
  if (layout?.ok) change(() => doc.docOf(layout.value));
  save();
}

export function downloadRescued(): void {
  if (!state.rescued) return;
  download(new Blob([state.rescued.text], { type: "application/json" }), "saved-layout-original.json");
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
  const { layout, ids, selected } = state.history.present;
  return layout.pieces.map(({ spec }, i) => ({ id: ids[i]!, spec, live: i === selected && state.live !== null, valid: check(spec).issues.length === 0 }));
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
/** Settings that belong to one piece's parts. */
const fresh = (): Partial<AppState> => ({ hidden: new Set(), highlight: new Set(), param: null, view: { ...state.view, section: null, explode: 0 } });

/** A piece to add. If the user measured their own track, it gets that joint at once. */
export const newPiece = (presetId: string): PieceSpec => withOwnJoint(specFromPreset(presetId));
export const newLayout = (): doc.Doc => doc.docOf({ version: 1, name: "My layout", pieces: [{ spec: newPiece("switch-large"), at: null }] });

/** Joins a new piece to the chosen end, or to the best open one. A support gets the height that is needed there. */
export function addPiece(spec: PieceSpec): void {
  const before = present();
  if (doc.isFull(before)) return;
  const to = doc.nextPlace(before, spec, state.target);
  let made = spec;
  if (to && spec.archetype === "support") {
    const joint = raisedJoints(before.layout, placeLayout(before.layout)).find((r) => (r.a.piece === to.piece && r.a.end === to.end) || (r.b?.piece === to.piece && r.b.end === to.end));
    const fitted = joint ? { ...spec, params: { ...spec.params, height: Math.round(joint.height * 2) / 2 } } : spec;
    if (check(fitted).issues.length === 0) made = fitted;
  }
  change((d) => doc.addPiece(d, made, to));
  set({ target: null, view: { ...state.view, scope: "layout" } });
  if (!to) notify("info", spec.archetype === "support" ? "No raised joint needs a support, so it stands beside the track." : spec.archetype === "plug" ? "The plug lies beside the track. It goes between two sockets." : "There is no open end, so the piece lies beside the track.");
}

/** Moves every value of the layout that lies outside the present limits to the closest allowed one. */
export function repairLayout(): void {
  const { layout, ids } = present();
  const found = layout.pieces.flatMap(({ spec }, i) => outOfRange(spec).map((o) => `Piece ${i + 1}: ${o.label} from ${o.value} to ${o.to}`));
  if (found.length === 0) return;
  const old = new Map(ids.map((id, i) => [id, layout.pieces[i]!.spec]));
  const each = (d: doc.Doc, f: (spec: PieceSpec, id: string) => PieceSpec): doc.Doc => ({ ...d, layout: { ...d.layout, pieces: d.layout.pieces.map((p, i) => ({ ...p, spec: f(p.spec, d.ids[i]!) })) } });
  change((d) => each(d, bringIntoRange));
  notify("info", found.length === 1 ? "Brought one value into range." : `Brought ${found.length} values into range.`, found.slice(0, 8), (d) => each(d, (v, id) => {
    const before = old.get(id);
    return before ? outOfRange(before).reduce((s, o) => { const [group, key] = o.path.split(".") as ["params" | "options", string]; return { ...s, [group]: { ...s[group], [key]: o.value } }; }, v) : v;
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
export function selectPiece(index: number): void {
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
  if (present() === before) notify("error", `There is no room for it: a layout holds at most ${MAX_PIECES} pieces.`);
}

export function removeSelected(): void {
  const before = present();
  const [spec, id] = [doc.current(before), before.ids[before.selected]!];
  change((d) => doc.removePiece(d, d.selected));
  set({ target: null });
  notify("info", `Removed ${spec.name || "a piece without a name"}.`, [], (d) => doc.restorePiece(d, before, id));
}
export function duplicateSelected(): void {
  addPiece(structuredClone(doc.current(present())));
}

// ---------------------------------------------------------------- files

/** Which pieces still need work, in words. */
const unfinished = (layout: LayoutSpec): string[] => layout.pieces.flatMap(({ spec }, i) => {
  const c = check(spec);
  return [...c.issues.map((issue) => `Piece ${i + 1}: ${issue.message}`), ...(c.unnamed ? [`Piece ${i + 1} has no name.`] : [])];
});

export function saveFile(): void {
  const { layout } = present();
  const name = `${safeFileName(layout.name)}.track.json`;
  download(new Blob([serializeLayout(layout)], { type: "application/json" }), name);
  const open = unfinished(layout);
  if (open.length > 0) notify("info", `Saved ${name} as a draft. It still needs some work.`, open.slice(0, 4));
}

export function openLayout(layout: LayoutSpec, text: string, changes: string[] = []): void {
  const before = present();
  change(() => doc.docOf(layout));
  set({ view: { ...state.view, scope: layout.pieces.length > 1 ? "layout" : "piece" }, dialog: null });
  const details = [...changes, ...unfinished(layout)];
  notify("info", text, details.length > 6 ? [...details.slice(0, 6), `And ${details.length - 6} more.`] : details, () => before);
}

export async function openFile(file: File): Promise<void> {
  if (file.size > MAX_JSON_LENGTH * 4) return notify("error", `${file.name} is too large to be a layout.`);
  const layout = parseDraft(await file.text());
  if (layout.ok) return openLayout(layout.value, `Opened ${layout.value.name.trim() || "a layout without a name"}.`, layout.changes);
  notify("error", `${file.name} could not be opened. Your layout is unchanged.`, layout.errors.slice(0, 6).map((e) => (e.path ? `${e.path}: ${e.message}` : e.message)));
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
