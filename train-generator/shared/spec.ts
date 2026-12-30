/** The vehicle and train documents: types, creation, strict validation and JSON. Nothing is ever clamped silently. */
import { COMPAT } from "./compat.ts";
import {
  ALL_PRESETS, CATALOG, couplerRounding, isArchetypeId, KEEL_EXTRA, MAGNET_COVER, MIN_WALL, PLUG_REACH, PLUG_SLOT, WHEEL_ROOM,
  type Archetype, type ArchetypeId, type KitOption, type KitParam, type OptionDef, type OptionValue,
} from "./catalog.ts";

/** Kit keys are always present after validation; the other keys depend on the archetype. */
export type SpecParams = Record<KitParam, number> & Record<string, number>;
export type SpecOptions = Record<KitOption, OptionValue> & Record<string, OptionValue>;

export interface TrainSpec {
  version: 1;
  name: string;
  archetype: ArchetypeId;
  params: SpecParams;
  options: SpecOptions;
  /** Slot key to "#rrggbb", lower case or upper case. */
  colors: Record<string, string>;
}

/** Vehicles in order; the first one leads, facing +X. */
export interface ConsistSpec {
  version: 1;
  name: string;
  vehicles: TrainSpec[];
}

export interface SpecIssue {
  /** For example "params.wheelbase" or "vehicles[2].colors.roof". Empty for the document itself. */
  path: string;
  code: "type" | "missing" | "unknown" | "forbidden" | "range" | "enum" | "color" | "name" | "version" | "json" | "size" | "geometry";
  message: string;
}
export type Result<T> = { ok: true; value: T } | { ok: false; errors: SpecIssue[] };

export const MAX_NAME_LENGTH = 60;
export const MAX_VEHICLES = 20;
export const MAX_JSON_LENGTH = 500_000;

// ---------------------------------------------------------------- creation

export interface SpecOverrides {
  name?: string;
  params?: Record<string, number>;
  options?: Record<string, OptionValue>;
  colors?: Record<string, string>;
}

/** A complete spec from a preset (the archetype's first one if none is named) plus overrides. Not validated. */
export function createSpec(archetype: ArchetypeId, presetId?: string, overrides: SpecOverrides = {}): TrainSpec {
  const presets = CATALOG[archetype].presets;
  const preset = presetId === undefined ? presets[0] : presets.find((p) => p.id === presetId);
  if (!preset) throw new Error(`Unknown preset "${presetId}" for ${archetype}`);
  return {
    version: 1,
    name: overrides.name ?? preset.name,
    archetype,
    params: { ...preset.params, ...overrides.params } as SpecParams,
    options: { ...preset.options, ...overrides.options } as SpecOptions,
    colors: { ...preset.colors, ...overrides.colors },
  };
}

export function specFromPreset(presetId: string): TrainSpec {
  const found = ALL_PRESETS.find((p) => p.preset.id === presetId);
  if (!found) throw new Error(`Unknown preset "${presetId}"`);
  return createSpec(found.archetype, presetId);
}

// ---------------------------------------------------------------- structural validation

const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);
type Plain = Record<string, unknown>;

/** A label safe to put in a message: never the raw key, which may be huge or contain control characters. */
const show = (value: unknown): string => {
  const text = typeof value === "string" ? value : String(typeof value === "object" ? (value === null ? "null" : Array.isArray(value) ? "a list" : "an object") : value);
  const clean = text.replace(/[^\x20-\x7e\u00a0-\ud7ff]/g, "?");
  return clean.length > 40 ? `${clean.slice(0, 40)}...` : clean;
};

class Issues {
  readonly list: SpecIssue[] = [];
  readonly prefix: string;
  constructor(prefix = "") {
    this.prefix = prefix;
  }
  add(path: string, code: SpecIssue["code"], message: string): void {
    if (this.list.length < 100) this.list.push({ path: this.prefix + path, code, message });
  }
}

function asPlain(value: unknown, path: string, what: string, issues: Issues): Plain | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    issues.add(path, "type", `${what} must be an object, not ${show(value)}.`);
    return null;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    issues.add(path, "type", `${what} must be a plain object.`);
    return null;
  }
  return value as Plain;
}

/** Reports forbidden, unknown and missing keys. Returns the known keys that are present. */
function checkKeys(object: Plain, known: readonly string[], path: string, what: string, issues: Issues): Set<string> {
  const present = new Set<string>();
  for (const key of Reflect.ownKeys(object)) {
    const at = path ? `${path}.${show(String(key))}` : show(String(key));
    if (typeof key === "symbol" || FORBIDDEN.has(key)) issues.add(at, "forbidden", `The key "${show(String(key))}" is not allowed.`);
    else if (!known.includes(key)) issues.add(at, "unknown", `Unknown ${what} "${show(key)}".`);
    else present.add(key);
  }
  for (const key of known) if (!present.has(key)) issues.add(path ? `${path}.${key}` : key, "missing", `The ${what} "${key}" is missing.`);
  return present;
}

function checkName(value: unknown, issues: Issues): value is string {
  if (typeof value !== "string") issues.add("name", "type", "The name must be text.");
  else if (value.trim() === "") issues.add("name", "name", "Give it a name.");
  else if (value.length > MAX_NAME_LENGTH) issues.add("name", "name", `The name is too long: ${value.length} characters, at most ${MAX_NAME_LENGTH}.`);
  else if (/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(value)) issues.add("name", "name", "The name contains characters that cannot be shown.");
  else return true;
  return false;
}

function checkVersion(value: unknown, issues: Issues): void {
  if (value !== 1) issues.add("version", "version", `Unsupported version ${show(value)}; this app reads version 1.`);
}

function checkOption(def: OptionDef, value: unknown, issues: Issues): value is OptionValue {
  const path = `options.${def.key}`;
  switch (def.type) {
    case "boolean":
      if (typeof value === "boolean") return true;
      issues.add(path, "type", `${def.label} must be true or false.`);
      return false;
    case "integer":
      if (typeof value !== "number" || !Number.isInteger(value)) issues.add(path, "type", `${def.label} must be a whole number.`);
      else if (value < def.min || value > def.max) issues.add(path, "range", `${def.label} must be between ${def.min} and ${def.max}, not ${value}.`);
      else return true;
      return false;
    case "enum":
      if (def.values.some((v) => v.value === value)) return true;
      issues.add(path, "enum", `${def.label} must be one of ${def.values.map((v) => v.value).join(", ")}, not "${show(value)}".`);
      return false;
  }
}

function readSpec(input: unknown, issues: Issues): TrainSpec | null {
  const doc = asPlain(input, "", "A vehicle", issues);
  if (!doc) return null;
  const top = checkKeys(doc, ["version", "name", "archetype", "params", "options", "colors"], "", "field", issues);
  if (top.has("version")) checkVersion(doc["version"], issues);
  if (top.has("name")) checkName(doc["name"], issues);
  if (!top.has("archetype")) return null;
  const id = doc["archetype"];
  if (!isArchetypeId(id)) {
    issues.add("archetype", "enum", `Unknown vehicle type "${show(id)}".`);
    return null;
  }
  const type = CATALOG[id];

  const params: Record<string, number> = {};
  const rawParams = top.has("params") ? asPlain(doc["params"], "params", "The parameters", issues) : null;
  if (rawParams) {
    const present = checkKeys(rawParams, type.params.map((d) => d.key), "params", "parameter", issues);
    for (const def of type.params) {
      if (!present.has(def.key)) continue;
      const value = rawParams[def.key];
      const path = `params.${def.key}`;
      const unit = def.unit === "deg" ? "degrees" : "mm";
      if (typeof value !== "number") issues.add(path, "type", `${def.label} must be a number, not ${show(value)}.`);
      else if (!Number.isFinite(value)) issues.add(path, "type", `${def.label} must be a finite number.`);
      else if (value < def.min || value > def.max) issues.add(path, "range", `${def.label} must be between ${def.min} and ${def.max} ${unit}, not ${value}.`);
      else params[def.key] = value;
    }
  }

  const options: Record<string, OptionValue> = {};
  const rawOptions = top.has("options") ? asPlain(doc["options"], "options", "The options", issues) : null;
  if (rawOptions) {
    const present = checkKeys(rawOptions, type.options.map((d) => d.key), "options", "option", issues);
    for (const def of type.options) {
      const value = rawOptions[def.key];
      if (present.has(def.key) && checkOption(def, value, issues)) options[def.key] = value;
    }
  }

  const colors: Record<string, string> = {};
  const rawColors = top.has("colors") ? asPlain(doc["colors"], "colors", "The colours", issues) : null;
  if (rawColors) {
    const present = checkKeys(rawColors, type.colors.map((d) => d.key), "colors", "colour", issues);
    for (const def of type.colors) {
      if (!present.has(def.key)) continue;
      const value = rawColors[def.key];
      if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) colors[def.key] = value;
      else issues.add(`colors.${def.key}`, "color", `${def.label} must be a colour like #2f7d5b, not "${show(value)}".`);
    }
  }

  if (issues.list.length > 0) return null;
  const spec: TrainSpec = { version: 1, name: doc["name"] as string, archetype: id, params: params as SpecParams, options: options as SpecOptions, colors };
  for (const issue of geometryIssues(spec, type)) issues.add(issue.path, issue.code, issue.message);
  return issues.list.length > 0 ? null : spec;
}

// ---------------------------------------------------------------- impossible geometry

const EPS = 1e-6;
/** Smallest ring magnet that hides the head of an M3 countersunk screw. */
const RING_MAGNET = { diameter: 8, thickness: 2 };
/** Thinnest axle keeper that holds a countersunk M3 screw. */
const KEEPER = 2;

/** Everything but the wheels stays this far above the track top. This app's choice: room for joints and dirt. */
export const TRACK_CLEARANCE = 1;
const LEAST_ABOVE_FLOOR = COMPAT.grooveDepth.nominal + TRACK_CLEARANCE;

export interface LowestPoints {
  /** Lowest point of each, above the groove floor. `coupler` is null without couplers. */
  coupler: number | null;
  hub: number;
  undercarriage: number;
  /** The lowest of them all, and the parameter that moves it. */
  lowest: { z: number; param: string };
}
type Shape = Pick<TrainSpec, "params" | "options">;

const couplerRadius = (p: TrainSpec["params"]): number => (p.magnetDiameter + p.magnetClearance) / 2 + p.couplerWall;

/** The lowest points of a vehicle apart from the treads, which run in the grooves. The track top is at `COMPAT.grooveDepth`. */
export function lowestPoints({ params: p, options: o }: Shape): LowestPoints {
  // The square part around a magnet plug is a little larger than the round coupler.
  const coupler = o.coupler === "none" ? null : p.couplerHeight - couplerRadius(p) - (o.coupler === "magnet-press" ? KEEL_EXTRA : 0);
  const hub = (p.wheelDiameter - p.hubDiameter) / 2;
  const undercarriage = p.underbodyHeight;
  const all = [{ z: undercarriage, param: "underbodyHeight" }, { z: hub, param: "hubDiameter" }, ...(coupler === null ? [] : [{ z: coupler, param: "couplerHeight" }])];
  return { coupler, hub, undercarriage, lowest: all.reduce((a, b) => (b.z < a.z ? b : a)) };
}

export interface ProfilePoint {
  part: "coupler" | "undercarriage";
  /** Distance from the middle of the vehicle along the track. Both ends are the same. */
  x: number;
  /** Height above the groove floor. */
  z: number;
}

/**
 * The points of the underside that can touch a hollow in the track first, such as the foot of a ramp: the undercarriage from
 * its middle to its end, then the coupler's lower front edge with its rounding. All of it follows from the parameters, so
 * another magnet height or wheelbase needs no other change.
 */
export function undersideProfile({ params: p, options: o }: Shape): ProfilePoint[] {
  const half = p.bodyLength / 2;
  const points: ProfilePoint[] = [{ part: "undercarriage", x: 0, z: p.underbodyHeight }, { part: "undercarriage", x: half - 1, z: p.underbodyHeight }];
  if (o.coupler === "none") return points;
  const end = half + p.couplerProtrusion;
  const r = couplerRounding(p.couplerWall);
  const bottom = p.couplerHeight - couplerRadius(p);
  if (o.coupler === "magnet-press") points.push({ part: "coupler", x: end - MAGNET_COVER - p.magnetThickness + MIN_WALL, z: bottom - KEEL_EXTRA });
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    points.push({ part: "coupler", x: end - r + r * Math.sin(a), z: bottom + r - r * Math.cos(a) });
  }
  return points;
}

function geometryIssues(spec: TrainSpec, type: Archetype): SpecIssue[] {
  const p = spec.params;
  const o = spec.options;
  const out: SpecIssue[] = [];
  const need = (ok: boolean, key: string, message: string) => {
    const group = type.params.some((d) => d.key === key) ? "params" : "options";
    if (!ok) out.push({ path: `${group}.${key}`, code: "geometry", message });
  };
  const n = (value: number) => String(Math.round(value * 100) / 100);

  const wheelR = p.wheelDiameter / 2;
  const boreR = (p.axleDiameter + p.axleClearance) / 2;

  const longest = p.bodyLength - p.wheelDiameter - 3;
  need(p.wheelbase <= longest + EPS, "wheelbase", `The wheels stick out past the ends of the body. The wheelbase can be at most ${n(longest)} mm here.`);
  need(p.wheelbase >= p.wheelDiameter + 2 - EPS, "wheelbase", `The front and rear wheels touch. The wheelbase must be at least ${n(p.wheelDiameter + 2)} mm.`);
  const wheelsWide = p.gauge + Math.max(p.hubWidth, p.wheelWidth);
  need(p.bodyWidth >= wheelsWide - EPS, "bodyWidth", `The wheels stick out at the sides. The body must be at least ${n(wheelsWide)} mm wide.`);
  const lowestDeck = p.wheelDiameter + WHEEL_ROOM + MIN_WALL;
  need(p.deckHeight >= lowestDeck - EPS, "deckHeight", `The wheels cut through the deck. It must be at least ${n(lowestDeck)} mm high.`);

  need(p.hubWidth >= p.wheelWidth - EPS, "hubWidth", "The wheel cannot be narrower at the hub than at the tread.");
  const leastHub = p.axleDiameter + 2 * MIN_WALL + (o.assembly === "printed-axle" ? 2 * p.printClearance : 0);
  need(p.hubDiameter >= leastHub - EPS, "hubDiameter", `The hub is too thin around the axle. It must be at least ${n(leastHub)} mm.`);
  const low = lowestPoints(spec);
  const widestHub = p.wheelDiameter - 2 * LEAST_ABOVE_FLOOR;
  need(p.hubDiameter <= widestHub + EPS, "hubDiameter", `The hub is too large for the wheel: it would touch the track. It can be at most ${n(widestHub)} mm.`);
  need(2 * p.wheelEdgeRadius <= p.wheelWidth - 0.5 + EPS, "wheelEdgeRadius", "The rounded edges leave no flat tread.");
  const spokedHub = p.wheelDiameter - 2 * Math.max(1.8, p.wheelEdgeRadius + 0.6) - 4;
  need(o.wheelStyle !== "spoked" || p.hubDiameter <= spokedHub + EPS, "hubDiameter", `The spokes are too short. With spoked wheels the hub can be at most ${n(spokedHub)} mm.`);
  const room = p.gauge - p.hubWidth - p.chassisWidth;
  need(room >= 0.2 - EPS, "chassisWidth", `The wheel hubs rub on the undercarriage. It can be at most ${n(p.gauge - p.hubWidth - 0.2)} mm wide.`);
  need(wheelR - boreR - p.underbodyHeight >= MIN_WALL - EPS, "underbodyHeight", `Less than ${MIN_WALL} mm of material is left under the axle.`);

  const keeper = wheelR - boreR - p.underbodyHeight;
  need(o.assembly !== "bought-wheels" || keeper >= KEEPER - EPS, "underbodyHeight", `The keeper that holds bought wheel sets is too thin for its screw. The underbody can be at most ${n(wheelR - boreR - KEEPER)} mm high.`);

  if (o.coupler !== "none") {
    const housingR = (p.magnetDiameter + p.magnetClearance) / 2 + p.couplerWall;
    const highest = p.deckHeight - housingR - 0.3;
    need(p.couplerHeight <= highest + EPS, "couplerHeight", `The coupler reaches above the deck. The magnet centre can be at most ${n(highest)} mm high.`);
    need(housingR <= p.chassisWidth / 2 - 0.3 + EPS, "chassisWidth", `The couplers are wider than the undercarriage and would rub on the wheels. It must be at least ${n(2 * housingR + 0.6)} mm wide.`);
    const lift = Math.max(LEAST_ABOVE_FLOOR - low.coupler!, p.underbodyHeight - 2 - (p.couplerHeight - housingR));
    need(lift <= EPS, "couplerHeight", `The coupler hangs too low and would touch the track. The magnet centre must be at least ${n(p.couplerHeight + lift)} mm high.`);
    const slot = Math.max(p.magnetThickness + PLUG_SLOT.play, PLUG_SLOT.least + 2 * p.printClearance);
    const least = o.coupler === "magnet-press" ? MAGNET_COVER + p.magnetThickness + slot - PLUG_REACH : p.magnetThickness + MIN_WALL;
    need(p.couplerProtrusion >= least - EPS, "couplerProtrusion", `The coupler is too short to hold the magnet. It must stand out at least ${n(least)} mm.`);
    // The head of an M3 countersunk screw sits inside the magnet.
    if (o.coupler === "magnet-screw") {
      need(p.magnetDiameter >= RING_MAGNET.diameter - EPS, "magnetDiameter", `A countersunk ring magnet for an M3 screw must be at least ${RING_MAGNET.diameter} mm.`);
      need(p.magnetThickness >= RING_MAGNET.thickness - EPS, "magnetThickness", `A countersunk ring magnet for an M3 screw must be at least ${RING_MAGNET.thickness} mm thick.`);
    }
  }

  for (const found of type.problems(p, o)) need(false, found.param, found.message);
  return out;
}

// ---------------------------------------------------------------- public validation and JSON

/** Validates untrusted input. On success the value is a fresh, complete copy with only known keys. */
export function validateSpec(input: unknown): Result<TrainSpec> {
  const issues = new Issues();
  const value = readSpec(input, issues);
  return value ? { ok: true, value } : { ok: false, errors: issues.list };
}

export function validateConsist(input: unknown): Result<ConsistSpec> {
  const issues = new Issues();
  const doc = asPlain(input, "", "A train", issues);
  if (!doc) return { ok: false, errors: issues.list };
  const top = checkKeys(doc, ["version", "name", "vehicles"], "", "field", issues);
  if (top.has("version")) checkVersion(doc["version"], issues);
  if (top.has("name")) checkName(doc["name"], issues);
  const vehicles: TrainSpec[] = [];
  if (top.has("vehicles")) {
    const raw = doc["vehicles"];
    if (!Array.isArray(raw)) issues.add("vehicles", "type", "The vehicles must be a list.");
    else if (raw.length < 1 || raw.length > MAX_VEHICLES) issues.add("vehicles", "size", `A train needs 1 to ${MAX_VEHICLES} vehicles, not ${raw.length}.`);
    else
      for (let i = 0; i < raw.length; i++) {
        const sub = new Issues(`vehicles[${i}].`);
        const value = readSpec(raw[i], sub);
        if (value) vehicles.push(value);
        for (const issue of sub.list) issues.add(issue.path.replace(/\.$/, ""), issue.code, issue.message);
      }
  }
  if (issues.list.length > 0) return { ok: false, errors: issues.list };
  return { ok: true, value: { version: 1, name: doc["name"] as string, vehicles } };
}

function parseJson(text: string): Result<unknown> {
  if (text.length > MAX_JSON_LENGTH) return { ok: false, errors: [{ path: "", code: "size", message: "The file is too large to be a train." }] };
  try {
    return { ok: true, value: JSON.parse(text.replace(/^\ufeff/, "")) as unknown };
  } catch {
    return { ok: false, errors: [{ path: "", code: "json", message: "The file is not valid JSON." }] };
  }
}

export function parseSpec(text: string): Result<TrainSpec> {
  const json = parseJson(text);
  return json.ok ? validateSpec(json.value) : json;
}

export function parseConsist(text: string): Result<ConsistSpec> {
  const json = parseJson(text);
  return json.ok ? validateConsist(json.value) : json;
}

/** Key order follows the catalog, so equal specs give equal text. Useful as a cache key. */
function ordered(spec: TrainSpec): TrainSpec {
  const type = CATALOG[spec.archetype];
  const by = <T>(defs: { key: string }[], from: Record<string, T>) => Object.fromEntries(defs.map((d) => [d.key, from[d.key]!]));
  return {
    version: 1, name: spec.name, archetype: spec.archetype,
    params: by(type.params, spec.params) as SpecParams, options: by(type.options, spec.options) as SpecOptions, colors: by(type.colors, spec.colors),
  };
}

export const serializeSpec = (spec: TrainSpec): string => JSON.stringify(ordered(spec), null, 2);
export const serializeConsist = (train: ConsistSpec): string =>
  JSON.stringify({ version: 1, name: train.name, vehicles: train.vehicles.map(ordered) }, null, 2);

/** A file name (without extension) made from a display name: ASCII letters, digits and dashes only. */
export function safeFileName(name: string, fallback = "train"): string {
  const slug = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, MAX_NAME_LENGTH).replace(/-+$/, "");
  return !slug || /^(con|prn|aux|nul|com\d|lpt\d)$/.test(slug) ? fallback : slug;
}
