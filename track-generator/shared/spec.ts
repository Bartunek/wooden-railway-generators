/** The piece and layout documents: types, creation, strict validation and JSON. Nothing is ever clamped silently. */
import { ALL_PRESETS, CATALOG, isArchetypeId, type ArchetypeId, type OptionDef, type OptionValue } from "./catalog.ts";
import { routesOf, type EndId } from "./routes.ts";

/** Which keys there are depends on the kind of piece. After validation all of them are present. */
export type SpecParams = Record<string, number>;
export type SpecOptions = Record<string, OptionValue>;

export interface PieceSpec {
  version: 1;
  name: string;
  archetype: ArchetypeId;
  params: SpecParams;
  options: SpecOptions;
  /** Slot key to "#rrggbb", lower case or upper case. */
  colors: Record<string, string>;
}

/** How a piece is joined: its own end to an end of an earlier piece. */
export interface Joint {
  /** Index of the earlier piece. */
  piece: number;
  end: EndId;
  own: EndId;
}
/** A piece that stands under a joint: a bridge support. */
export interface Under {
  under: { piece: number; end: EndId };
}
export interface LayoutItem {
  spec: PieceSpec;
  /** Null: it lies loose beside the rest, or is the first piece. */
  at: Joint | Under | null;
}

/** Pieces in the order in which they were laid. */
export interface LayoutSpec {
  version: 1;
  name: string;
  pieces: LayoutItem[];
}

export interface SpecIssue {
  /** For example "params.wheelbase" or "pieces[2].spec.colors.track". Empty for the document itself. */
  path: string;
  code: "type" | "missing" | "unknown" | "forbidden" | "range" | "enum" | "color" | "name" | "version" | "json" | "size" | "geometry";
  message: string;
}
export type Result<T> = { ok: true; value: T } | { ok: false; errors: SpecIssue[] };

export const MAX_NAME_LENGTH = 60;
export const MAX_PIECES = 40;
export const MAX_JSON_LENGTH = 500_000;

// ---------------------------------------------------------------- creation

export interface SpecOverrides {
  name?: string;
  params?: Record<string, number>;
  options?: Record<string, OptionValue>;
  colors?: Record<string, string>;
}

/** A complete spec from a preset (the archetype's first one if none is named) plus overrides. Not validated. */
export function createSpec(archetype: ArchetypeId, presetId?: string, overrides: SpecOverrides = {}): PieceSpec {
  const presets = CATALOG[archetype].presets;
  const preset = presetId === undefined ? presets[0] : presets.find((p) => p.id === presetId);
  if (!preset) throw new Error(`Unknown preset "${presetId}" for ${archetype}`);
  return {
    version: 1,
    name: overrides.name ?? preset.name,
    archetype,
    params: { ...preset.params, ...overrides.params },
    options: { ...preset.options, ...overrides.options },
    colors: { ...preset.colors, ...overrides.colors },
  };
}

export function specFromPreset(presetId: string): PieceSpec {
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

function readSpec(input: unknown, issues: Issues): PieceSpec | null {
  const doc = asPlain(input, "", "A piece", issues);
  if (!doc) return null;
  const top = checkKeys(doc, ["version", "name", "archetype", "params", "options", "colors"], "", "field", issues);
  if (top.has("version")) checkVersion(doc["version"], issues);
  if (top.has("name")) checkName(doc["name"], issues);
  if (!top.has("archetype")) return null;
  const id = doc["archetype"];
  if (!isArchetypeId(id)) {
    issues.add("archetype", "enum", `Unknown kind of piece "${show(id)}".`);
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
  const spec: PieceSpec = { version: 1, name: doc["name"] as string, archetype: id, params, options, colors };
  for (const { param, message } of type.problems(params, options)) issues.add(`${param in params ? "params" : "options"}.${param}`, "geometry", message);
  return issues.list.length > 0 ? null : spec;
}

// ---------------------------------------------------------------- public validation and JSON

/** Validates untrusted input. On success the value is a fresh, complete copy with only known keys. */
export function validateSpec(input: unknown): Result<PieceSpec> {
  const issues = new Issues();
  const value = readSpec(input, issues);
  return value ? { ok: true, value } : { ok: false, errors: issues.list };
}

const END_IDS: readonly unknown[] = ["A", "B", "C", "D"];

/** A reference to an earlier piece and one of its ends. */
function readPlace(value: unknown, index: number, pieces: (PieceSpec | null)[], issues: Issues): LayoutItem["at"] | undefined {
  if (value === null) return null;
  const at = asPlain(value, "at", "The place", issues);
  if (!at) return undefined;
  const under = Object.hasOwn(at, "under");
  const target = under ? asPlain(at["under"], "at.under", "The place", issues) : at;
  if (!target) return undefined;
  const before = issues.list.length;
  if (under) checkKeys(at, ["under"], "at", "field", issues);
  const path = under ? "at.under" : "at";
  checkKeys(target, under ? ["piece", "end"] : ["piece", "end", "own"], path, "field", issues);
  if (issues.list.length > before) return undefined;
  const { piece, end, own } = target;
  if (typeof piece !== "number" || !Number.isInteger(piece) || piece < 0 || piece >= index) issues.add(`${path}.piece`, "range", "A piece can only be joined to an earlier one.");
  const has = (spec: PieceSpec | null | undefined, id: unknown) => END_IDS.includes(id) && (!spec || endIds(spec).includes(id as EndId));
  if (issues.list.length === before && !has(pieces[piece as number], end)) issues.add(`${path}.end`, "enum", `Piece ${Number(piece) + 1} has no end "${show(end)}".`);
  if (!under && !has(pieces[index], own)) issues.add("at.own", "enum", `This piece has no end "${show(own)}".`);
  const isSupport = pieces[index]?.archetype === "support";
  if (pieces[index] && under !== isSupport) issues.add("at", "geometry", under ? "Only a bridge support can stand under a joint." : "A bridge support is not joined to an end; it stands under one.");
  if (issues.list.length > before) return undefined;
  return under ? { under: { piece: piece as number, end: end as EndId } } : { piece: piece as number, end: end as EndId, own: own as EndId };
}

/** The ends other pieces can be joined to. */
export const endIds = (spec: PieceSpec): EndId[] => routesOf(spec).ends.filter((e) => !(spec.archetype === "buffer" && e.id === "B")).map((e) => e.id);

/** Two pieces cannot take the same place. */
function checkPlaces(items: LayoutItem[], issues: Issues): void {
  const taken = new Set<string>();
  const take = (key: string, i: number) => {
    if (taken.has(key)) issues.add(`pieces[${i}].at`, "geometry", `Piece ${i + 1} is joined where another one already is.`);
    taken.add(key);
  };
  items.forEach(({ at }, i) => {
    if (!at) return;
    if ("under" in at) return take(`under ${at.under.piece}${at.under.end}`, i);
    take(`${at.piece}${at.end}`, i);
    take(`${i}${at.own}`, i);
  });
}

export function validateLayout(input: unknown): Result<LayoutSpec> {
  const issues = new Issues();
  const doc = asPlain(input, "", "A layout", issues);
  if (!doc) return { ok: false, errors: issues.list };
  const top = checkKeys(doc, ["version", "name", "pieces"], "", "field", issues);
  if (top.has("version")) checkVersion(doc["version"], issues);
  if (top.has("name")) checkName(doc["name"], issues);
  const items: LayoutItem[] = [];
  if (top.has("pieces")) {
    const raw = doc["pieces"];
    if (!Array.isArray(raw)) issues.add("pieces", "type", "The pieces must be a list.");
    else if (raw.length < 1 || raw.length > MAX_PIECES) issues.add("pieces", "size", `A layout needs 1 to ${MAX_PIECES} pieces, not ${raw.length}.`);
    else {
      const specs: (PieceSpec | null)[] = [];
      for (let i = 0; i < raw.length; i++) {
        const sub = new Issues(`pieces[${i}].`);
        const item = asPlain(raw[i], "", "A piece of a layout", sub);
        const keys = item ? checkKeys(item, ["spec", "at"], "", "field", sub) : new Set<string>();
        const inner = new Issues("spec.");
        specs.push(keys.has("spec") ? readSpec(item!["spec"], inner) : null);
        for (const issue of inner.list) sub.add(issue.path.replace(/\.$/, ""), issue.code, issue.message);
        const at = keys.has("at") ? readPlace(item!["at"], i, specs, sub) : undefined;
        if (specs[i] && at !== undefined) items.push({ spec: specs[i]!, at });
        for (const issue of sub.list) issues.add(issue.path.replace(/\.$/, ""), issue.code, issue.message);
      }
      if (issues.list.length === 0) checkPlaces(items, issues);
    }
  }
  if (issues.list.length > 0) return { ok: false, errors: issues.list };
  return { ok: true, value: { version: 1, name: doc["name"] as string, pieces: items } };
}

function parseJson(text: string): Result<unknown> {
  if (text.length > MAX_JSON_LENGTH) return { ok: false, errors: [{ path: "", code: "size", message: "The file is too large to be a layout." }] };
  try {
    return { ok: true, value: JSON.parse(text.replace(/^\ufeff/, "")) as unknown };
  } catch {
    return { ok: false, errors: [{ path: "", code: "json", message: "The file is not valid JSON." }] };
  }
}

export function parseSpec(text: string): Result<PieceSpec> {
  const json = parseJson(text);
  return json.ok ? validateSpec(json.value) : json;
}

export function parseLayout(text: string): Result<LayoutSpec> {
  const json = parseJson(text);
  return json.ok ? validateLayout(json.value) : json;
}

/** Key order follows the catalog, so equal specs give equal text. Useful as a cache key. */
function ordered(spec: PieceSpec): PieceSpec {
  const type = CATALOG[spec.archetype];
  const by = <T>(defs: { key: string }[], from: Record<string, T>) => Object.fromEntries(defs.map((d) => [d.key, from[d.key]!]));
  return {
    version: 1, name: spec.name, archetype: spec.archetype,
    params: by(type.params, spec.params), options: by(type.options, spec.options), colors: by(type.colors, spec.colors),
  };
}

export const serializeSpec = (spec: PieceSpec): string => JSON.stringify(ordered(spec), null, 2);
export const serializeLayout = (layout: LayoutSpec): string =>
  JSON.stringify({ version: 1, name: layout.name, pieces: layout.pieces.map(({ spec, at }) => ({ spec: ordered(spec), at })) }, null, 2);

/** A file name (without extension) made from a display name: ASCII letters, digits and dashes only. */
export function safeFileName(name: string, fallback = "layout"): string {
  const slug = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, MAX_NAME_LENGTH).replace(/-+$/, "");
  return !slug || /^(con|prn|aux|nul|com\d|lpt\d)$/.test(slug) ? fallback : slug;
}
