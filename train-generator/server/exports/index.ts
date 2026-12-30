/** The list of export targets, and running one of them for a vehicle or a whole train. */
import { createHash } from "node:crypto";
import { buildCommands } from "../../model/index.ts";
import { CATALOG, type OptionValue } from "../../shared/catalog.ts";
import { safeFileName, type ConsistSpec, type TrainSpec } from "../../shared/spec.ts";
import type { BuildService } from "../builds.ts";
import { ApiError } from "../errors.ts";
import { zip, type ZipEntry } from "../zip.ts";
import { blender } from "./blender.ts";
import { glb, solidcraft, step } from "./cad.ts";
import { cncLathe } from "./lathe.ts";
import { cncLayers } from "./layers.ts";
import { print3mf, printStl } from "./print.ts";
import { cncProfiles } from "./profiles.ts";
import type { Exporter, ExportInfo } from "./types.ts";

const EXPORTERS: Exporter[] = [print3mf, printStl, step, cncProfiles, cncLayers, cncLathe, blender, solidcraft, glb];

export interface ExportFile {
  name: string;
  type: string;
  data: Buffer;
  warnings: string[];
  files?: ZipEntry[];
}

const TYPES: Record<string, string> = {
  zip: "application/zip", "3mf": "model/3mf", step: "model/step", glb: "model/gltf-binary", sc: "application/octet-stream",
};

export const listExports = (): ExportInfo[] =>
  EXPORTERS.map(({ target, label, description, category, extension, options }) => ({ target, label, description, category, extension, options }));

function findExporter(target: unknown): Exporter {
  const found = EXPORTERS.find((e) => e.target === target);
  if (found) return found;
  const message = `"target" must be one of ${EXPORTERS.map((e) => e.target).join(", ")}.`;
  throw new ApiError(422, "invalid", message, [{ path: "target", code: "enum", message }]);
}

/** Fills in defaults. Wrong values are errors, never changed silently. */
function readOptions(exporter: Exporter, input: unknown): Record<string, OptionValue> {
  const issues: { path: string; code: string; message: string }[] = [];
  const issue = (key: string, code: string, message: string) => issues.push({ path: key ? `options.${key}` : "options", code, message });
  const options: Record<string, OptionValue> = Object.fromEntries(exporter.options.map((o) => [o.key, o.default]));
  if (input !== undefined && input !== null) {
    if (typeof input !== "object" || Array.isArray(input)) issue("", "type", "The options must be an object.");
    else
      for (const [key, value] of Object.entries(input)) {
        const def = exporter.options.find((o) => o.key === key);
        if (!def) issue(key.slice(0, 40), "unknown", `${exporter.label} has no option "${key.slice(0, 40)}".`);
        else if (def.type === "number") {
          if (typeof value !== "number" || !Number.isFinite(value)) issue(key, "type", `${def.label} must be a number.`);
          else if (value < (def.min ?? -Infinity) || value > (def.max ?? Infinity)) issue(key, "range", `${def.label} must be between ${def.min} and ${def.max}.`);
          else options[key] = value;
        } else if (def.type === "boolean") {
          if (typeof value !== "boolean") issue(key, "type", `${def.label} must be true or false.`);
          else options[key] = value;
        } else if (!def.values!.some((v) => v.value === value)) issue(key, "enum", `${def.label} must be one of ${def.values!.map((v) => v.value).join(", ")}.`);
        else options[key] = value as string;
      }
  }
  if (issues.length) throw new ApiError(422, "invalid", issues[0]!.message, issues);
  return options;
}

async function run(service: BuildService, spec: TrainSpec, exporter: Exporter, options: Record<string, OptionValue>, signal: AbortSignal | undefined): Promise<ExportFile> {
  const name = safeFileName(spec.name, spec.archetype);
  const design = await service.design(spec, signal);
  const { data, warnings, files } = await exporter.run({ design, options, signal, name });
  // Only the zip archives need to say what they hold.
  const suffix = exporter.extension === "zip" ? `-${exporter.target}` : "";
  return { name: `${name}${suffix}.${exporter.extension}`, type: TYPES[exporter.extension] ?? "application/octet-stream", data, warnings, ...(files ? { files } : {}) };
}

export function exportVehicle(service: BuildService, spec: TrainSpec, target: unknown, options: unknown, signal?: AbortSignal): Promise<ExportFile> {
  const exporter = findExporter(target);
  return run(service, spec, exporter, readOptions(exporter, options), signal);
}

export async function exportTrain(service: BuildService, consist: ConsistSpec, target: unknown, input: unknown, signal?: AbortSignal): Promise<ExportFile> {
  const exporter = findExporter(target);
  const options = readOptions(exporter, input);
  // Vehicles with equal scripts are the same thing, whatever they are called.
  const kinds = new Map<string, { spec: TrainSpec; places: number[] }>();
  consist.vehicles.forEach((spec, i) => {
    const { commands, parts } = buildCommands(spec);
    const key = createHash("sha256").update(JSON.stringify([commands, parts])).digest("hex");
    const kind = kinds.get(key);
    if (kind) kind.places.push(i + 1);
    else kinds.set(key, { spec, places: [i + 1] });
  });
  const list = [...kinds.values()];
  const files: ExportFile[] = [];
  // A few at a time: a long train would otherwise fill the memory with meshes.
  const waiting = [...list.entries()];
  await Promise.all([0, 1, 2].map(async () => {
    for (let next; (next = waiting.shift()); ) files[next[0]] = await run(service, next[1].spec, exporter, options, signal);
  }));
  const names = files.map((file, i) => `${String(i + 1).padStart(2, "0")}-${file.files ? file.name.replace(/\.zip$/, "") : file.name}`);
  const order = consist.vehicles.map((_, i) => names[list.findIndex((kind) => kind.places.includes(i + 1))]!);
  const extra = (await exporter.train?.(order)) ?? [];
  const warnings = files.flatMap((file, i) => file.warnings.map((w) => `${list[i]!.spec.name}: ${w}`));
  const readme = [
    consist.name, "", `${consist.vehicles.length} vehicles, ${list.length} different. Make each file as many times as listed.`, "",
    ...(extra.length ? ["To see the whole train in Blender, unpack everything and run import_whole_train.py from Blender's Text Editor.", ""] : []),
    ...list.map(({ spec, places }, i) => `${places.length} x ${names[i]}\n    ${spec.name} (${CATALOG[spec.archetype].label}), position ${places.join(", ")} from the front`),
    ...(warnings.length ? ["", "Warnings", ...warnings.map((w) => `- ${w}`)] : []), "",
  ].join("\r\n");
  const data = zip([{ name: "README.txt", data: readme }, ...extra,
    ...files.flatMap((file, i) => (file.files ? file.files.map((f) => ({ ...f, name: `${names[i]}/${f.name}` })) : [{ name: names[i]!, data: file.data }]))]);
  return { name: `${safeFileName(consist.name)}-${exporter.target}.zip`, type: TYPES["zip"]!, data, warnings };
}
