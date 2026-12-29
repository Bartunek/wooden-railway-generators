/**
 * Reads trains that are not finished: a vehicle may have an impossible combination of values, and names may be empty.
 * Everything else is as strict as in shared/spec.ts, which the server and the exports use. Pure.
 */
import { CATALOG } from "../../../shared/catalog.ts";
import { MAX_JSON_LENGTH, MAX_NAME_LENGTH, MAX_VEHICLES, specFromPreset, validateConsist, validateSpec, type ConsistSpec, type Result, type SpecIssue, type TrainSpec } from "../../../shared/spec.ts";

const PLACEHOLDER = "Unnamed";
const isBlank = (name: unknown): name is string => typeof name === "string" && name.length <= MAX_NAME_LENGTH && name.trim() === "";
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** The same thing with a name, so that the strict checks look at everything else. */
const named = (v: unknown): unknown => (isObject(v) && Object.hasOwn(v, "name") && isBlank(v["name"]) ? { ...v, name: PLACEHOLDER } : v);
/** For the server, which wants a name. The shape does not depend on it. */
export const withName = (spec: TrainSpec): TrainSpec => (isBlank(spec.name) ? { ...spec, name: PLACEHOLDER } : spec);

/** What is wrong with the shape alone. */
export function shapeIssues(spec: TrainSpec): SpecIssue[] {
  const result = validateSpec(withName(spec));
  return result.ok ? [] : result.errors;
}

/** Values from a file, with a message that fits what is really there. */
function explain(issue: SpecIssue, vehicle: unknown): SpecIssue {
  const [group, key] = issue.path.split(".");
  if (issue.code !== "type" || group !== "params" || key === undefined || !isObject(vehicle) || !isObject(vehicle["params"])) return issue;
  const value = Object.hasOwn(vehicle["params"], key) ? vehicle["params"][key] : undefined;
  if (typeof value !== "string") return issue;
  const type = Object.values(CATALOG).find((a) => a.id === vehicle["archetype"]);
  const name = type?.params.find((d) => d.key === key)?.label ?? key;
  return { ...issue, message: `${name} is stored as text, not as a number. Remove the quotes around it.` };
}

export function readDraftVehicle(input: unknown): Result<TrainSpec> {
  const candidate = named(input);
  const strict = validateSpec(candidate);
  if (!strict.ok && strict.errors.some((e) => e.code !== "geometry")) return { ok: false, errors: strict.errors.map((e) => explain(e, input)) };
  // Here every key is known and every value is in range, so a plain copy is safe.
  const spec = strict.ok ? strict.value : (structuredClone(candidate) as TrainSpec);
  return { ok: true, value: { ...spec, name: (input as { name: string }).name } };
}

export function readDraft(input: unknown): Result<ConsistSpec> {
  const vehicles = isObject(input) && Object.hasOwn(input, "vehicles") && Array.isArray(input["vehicles"]) ? (input["vehicles"] as unknown[]) : null;
  const countable = vehicles !== null && vehicles.length >= 1 && vehicles.length <= MAX_VEHICLES;
  // The document itself, checked with a vehicle that is known to be good.
  const frame = validateConsist(countable ? { ...(named(input) as object), vehicles: [specFromPreset("steam-fern")] } : named(input));
  const errors = frame.ok ? [] : [...frame.errors];
  const read: TrainSpec[] = [];
  if (countable)
    for (const [i, raw] of vehicles.entries()) {
      const one = readDraftVehicle(raw);
      if (one.ok) read.push(one.value);
      else errors.push(...one.errors.map((e) => ({ ...e, path: `vehicles[${i}]${e.path ? `.${e.path}` : ""}` })));
    }
  if (errors.length > 0) return { ok: false, errors: errors.slice(0, 100) };
  return { ok: true, value: { version: 1, name: (input as { name: string }).name, vehicles: read } };
}

/** A train file, or a file of one vehicle. */
export function parseDraft(text: string): Result<ConsistSpec> {
  const fail = (code: SpecIssue["code"], message: string): Result<ConsistSpec> => ({ ok: false, errors: [{ path: "", code, message }] });
  if (text.length > MAX_JSON_LENGTH) return fail("size", "The file is too large to be a train.");
  let input: unknown;
  try {
    input = JSON.parse(text.replace(/^\ufeff/, ""));
  } catch {
    return fail("json", "The file is not valid JSON.");
  }
  if (isObject(input) && Object.hasOwn(input, "archetype") && !Object.hasOwn(input, "vehicles")) {
    const one = readDraftVehicle(input);
    return one.ok ? { ok: true, value: { version: 1, name: one.value.name, vehicles: [one.value] } } : one;
  }
  return readDraft(input);
}
