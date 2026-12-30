/**
 * Reads layouts that are not finished, or that were made with another version of this app. Such a layout must never be lost:
 * - values out of range and impossible combinations stay as they are, and check() explains them;
 * - settings that are missing get their default, unknown ones are left out, and both are reported.
 * Only known keys are ever copied. What is no layout at all is refused. The server and the exports stay strict. Pure.
 */
import { CATALOG, isArchetypeId, type OptionDef, type OptionValue } from "../../../shared/catalog.ts";
import { MAX_JSON_LENGTH, MAX_NAME_LENGTH, MAX_PIECES, endIds, validateSpec, type LayoutSpec, type SpecIssue, type LayoutItem, type PieceSpec } from "../../../shared/spec.ts";

import type { EndId } from "../../../shared/routes.ts";

const PLACEHOLDER = "Unnamed";
type Plain = Record<string, unknown>;
const isObject = (v: unknown): v is Plain => typeof v === "object" && v !== null && !Array.isArray(v);
/** For the server, which wants a name. The shape does not depend on it. */
export const withName = (spec: PieceSpec): PieceSpec => (spec.name.trim() === "" ? { ...spec, name: PLACEHOLDER } : spec);

/** What is wrong with the shape alone. */
export function shapeIssues(spec: PieceSpec): SpecIssue[] {
  const result = validateSpec(withName(spec));
  return result.ok ? [] : result.errors;
}

export type DraftResult = { ok: true; value: LayoutSpec; /** What had to be left out or filled in, in words. */ changes: string[] } | { ok: false; errors: SpecIssue[] };

const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);
/** A key from a file, short and without odd characters. */
const show = (value: unknown): string => {
  const clean = String(value).replace(/[^\x20-\x7e\u00a0-\ud7ff]/g, "?");
  return clean.length > 40 ? `${clean.slice(0, 40)}...` : clean;
};
/** The same key may say something else on Object.prototype, so only own ones count. */
const own = (o: Plain, key: string): unknown => (Object.hasOwn(o, key) ? o[key] : undefined);

class Reader {
  readonly errors: SpecIssue[] = [];
  readonly changes: string[] = [];
  refuse(path: string, code: SpecIssue["code"], message: string): void {
    if (this.errors.length < 100) this.errors.push({ path, code, message });
  }
  change(text: string): void {
    if (this.changes.length < 100) this.changes.push(text);
  }

  keys(o: Plain, knownKeys: readonly string[], path: string, what: string, where: string): void {
    for (const key of Reflect.ownKeys(o)) {
      if (typeof key === "symbol" || FORBIDDEN.has(key)) this.refuse(path, "forbidden", `The key "${show(String(key))}" is not allowed.`);
      else if (!knownKeys.includes(key)) this.change(`${where}: left out the unknown ${what} "${show(key)}".`);
    }
  }

  name(o: Plain, path: string): string {
    const name = own(o, "name");
    if (name === undefined) return "";
    if (typeof name !== "string") this.refuse(path, "type", "The name must be text.");
    else if (name.length > MAX_NAME_LENGTH) this.refuse(path, "name", `The name is too long: ${name.length} characters, at most ${MAX_NAME_LENGTH}.`);
    else if (/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(name)) this.refuse(path, "name", "The name contains characters that cannot be shown.");
    else return name;
    return "";
  }

  group(o: Plain, key: string, path: string): Plain {
    const group = own(o, key);
    if (group === undefined) return {};
    if (isObject(group)) return group;
    this.refuse(`${path}${key}`, "type", `The ${key} must be an object.`);
    return {};
  }

  option(def: OptionDef, value: unknown, where: string): OptionValue {
    const fits = def.type === "boolean" ? typeof value === "boolean" : def.type === "integer" ? Number.isInteger(value) : def.values.some((v) => v.value === value);
    if (fits) return value as OptionValue;
    const name = def.type === "enum" ? def.values.find((v) => v.value === def.default)!.label : String(def.default);
    this.change(value === undefined ? `${where}: ${def.label} was missing and is now "${name}".` : `${where}: ${def.label} was "${show(value)}", which does not exist here, and is now "${name}".`);
    return def.default;
  }

  piece(input: unknown, path: string, where: string): PieceSpec | null {
    const at = path ? `${path}.` : "";
    const before = this.errors.length;
    if (!isObject(input)) {
      this.refuse(path, "type", "A piece must be an object.");
      return null;
    }
    const id = own(input, "archetype");
    if (!isArchetypeId(id)) {
      this.refuse(`${at}archetype`, "enum", `Unknown piece type "${show(id)}".`);
      return null;
    }
    this.version(input, `${at}version`);
    this.keys(input, ["version", "name", "archetype", "params", "options", "colors"], path, "field", where);
    const type = CATALOG[id];
    const [params, options, colors] = [this.group(input, "params", at), this.group(input, "options", at), this.group(input, "colors", at)];
    this.keys(params, type.params.map((d) => d.key), `${at}params`, "size", where);
    this.keys(options, type.options.map((d) => d.key), `${at}options`, "option", where);
    this.keys(colors, type.colors.map((d) => d.key), `${at}colors`, "colour", where);
    const spec: PieceSpec = { version: 1, name: this.name(input, `${at}name`), archetype: id, params: {}, options: {}, colors: {} };
    for (const def of type.params) {
      const value = own(params, def.key);
      if (value === undefined) {
        spec.params[def.key] = def.default;
        this.change(`${where}: ${def.label} was missing and is now ${def.default} ${def.unit === "deg" ? "degrees" : "mm"}.`);
      } else if (typeof value === "number" && Number.isFinite(value)) spec.params[def.key] = value;
      else this.refuse(`${at}params.${def.key}`, "type", typeof value === "string" ? `${def.label} is stored as text, not as a number. Remove the quotes around it.` : `${def.label} must be a number.`);
    }
    for (const def of type.options) spec.options[def.key] = this.option(def, own(options, def.key), where);
    for (const def of type.colors) {
      const value = own(colors, def.key);
      if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) spec.colors[def.key] = value;
      else if (value === undefined) {
        spec.colors[def.key] = def.default;
        this.change(`${where}: the colour of ${def.label.toLowerCase()} was missing and is now the usual one.`);
      } else this.refuse(`${at}colors.${def.key}`, "color", `${def.label} must be a colour like #2f7d5b.`);
    }
    return this.errors.length === before ? spec : null;
  }

  /** Places that make no sense any more are let go: the piece then lies loose. */
  places(items: { spec: PieceSpec; at: unknown }[]): LayoutItem[] {
    const taken = new Set<string>();
    const take = (...keys: string[]): boolean => !keys.some((k) => taken.has(k)) && keys.every((k) => taken.add(k));
    return items.map(({ spec, at }, i) => {
      if (at === null) return { spec, at };
      const sound = ((): LayoutItem["at"] => {
        if (!isObject(at)) return null;
        const under = own(at, "under");
        const target = isObject(under) ? under : at;
        const [piece, end, mine] = [own(target, "piece"), own(target, "end"), own(at, "own")] as [number, EndId, EndId];
        if (!Number.isInteger(piece) || piece < 0 || piece >= i || !endIds(items[piece]!.spec).includes(end) || isObject(under) !== (spec.archetype === "support")) return null;
        if (isObject(under)) return take(`under ${piece}${end}`) ? { under: { piece, end } } : null;
        return endIds(spec).includes(mine) && take(`${piece}${end}`, `${i}${mine}`) ? { piece, end, own: mine } : null;
      })();
      if (!sound) this.change(`Piece ${i + 1}: its place could not be read, so it lies loose.`);
      return { spec, at: sound };
    });
  }

  version(o: Plain, path: string): void {
    const version = own(o, "version");
    if (version !== 1) this.refuse(path, "version", `Unsupported version ${show(version)}; this app reads version 1.`);
  }

  layout(input: unknown): LayoutSpec | null {
    if (!isObject(input)) {
      this.refuse("", "type", "A layout must be an object.");
      return null;
    }
    // A file of one piece is welcome, too.
    if (Object.hasOwn(input, "archetype") && !Object.hasOwn(input, "pieces")) {
      const one = this.piece(input, "", "The piece");
      return one && { version: 1, name: one.name, pieces: [{ spec: one, at: null }] };
    }
    this.version(input, "version");
    this.keys(input, ["version", "name", "pieces"], "", "field", "The layout");
    const name = this.name(input, "name");
    const raw = own(input, "pieces");
    if (!Array.isArray(raw)) this.refuse("pieces", "type", "The pieces must be a list.");
    else if (raw.length < 1 || raw.length > MAX_PIECES) this.refuse("pieces", "size", `A layout needs 1 to ${MAX_PIECES} pieces, not ${raw.length}.`);
    else {
      const items = raw.map((v: unknown, i) => {
        const where = `Piece ${i + 1}`;
        if (!isObject(v)) {
          this.refuse(`pieces[${i}]`, "type", "A piece must be an object.");
          return null;
        }
        this.keys(v, ["spec", "at"], `pieces[${i}]`, "field", where);
        const spec = this.piece(own(v, "spec"), `pieces[${i}].spec`, where);
        return spec && { spec, at: own(v, "at") };
      });
      if (items.every((v) => v !== null)) return { version: 1, name, pieces: this.places(items) };
    }
    return null;
  }
}

export function parseDraft(text: string): DraftResult {
  const fail = (code: SpecIssue["code"], message: string): DraftResult => ({ ok: false, errors: [{ path: "", code, message }] });
  if (text.length > MAX_JSON_LENGTH) return fail("size", "The file is too large to be a layout.");
  let input: unknown;
  try {
    input = JSON.parse(text.replace(/^\ufeff/, ""));
  } catch {
    return fail("json", "The file is not valid JSON.");
  }
  const reader = new Reader();
  const value = reader.layout(input);
  return value && reader.errors.length === 0 ? { ok: true, value, changes: reader.changes } : { ok: false, errors: reader.errors };
}

// ---------------------------------------------------------------- values outside the limits

export interface OutOfRange {
  path: string;
  label: string;
  value: number;
  /** The closest value that is allowed. */
  to: number;
}
export function outOfRange(spec: PieceSpec): OutOfRange[] {
  const type = CATALOG[spec.archetype];
  const found = (path: string, d: { label: string; min: number; max: number }, value: number): OutOfRange[] =>
    value < d.min || value > d.max ? [{ path, label: d.label, value, to: Math.min(d.max, Math.max(d.min, value)) }] : [];
  return [...type.params.flatMap((d) => found(`params.${d.key}`, d, spec.params[d.key]!)), ...type.options.flatMap((d) => (d.type === "integer" ? found(`options.${d.key}`, d, Number(spec.options[d.key])) : []))];
}
export function bringIntoRange(spec: PieceSpec): PieceSpec {
  const next = { ...spec, params: { ...spec.params }, options: { ...spec.options } };
  for (const { path, to } of outOfRange(spec)) {
    const [group, key] = path.split(".") as ["params" | "options", string];
    next[group][key] = to;
  }
  return next;
}
