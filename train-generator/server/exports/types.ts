/** What an exporter is, and the helpers they share. */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PartInfo } from "../../model/index.ts";
import type { BodyMeasure } from "../../model/solidcraft.ts";
import type { OptionValue } from "../../shared/catalog.ts";
import type { Design } from "../builds.ts";
import type { ZipEntry } from "../zip.ts";

export interface ExportOption {
  key: string;
  label: string;
  type: "number" | "enum" | "boolean";
  default: OptionValue;
  min?: number;
  max?: number;
  values?: { value: string; label: string }[];
  help: string;
}

export interface ExportInfo {
  target: string;
  label: string;
  description: string;
  category: "print" | "cnc" | "blender" | "cad";
  extension: string;
  options: ExportOption[];
}

export interface Job {
  design: Design;
  options: Record<string, OptionValue>;
  signal: AbortSignal | undefined;
  /** Safe base name of the vehicle, for file names. */
  name: string;
}

export interface Exporter extends ExportInfo {
  /** `files` are the contents of a zip that is unpacked into a folder when it is part of a train. */
  run(job: Job): Promise<{ data: Buffer; warnings: string[]; files?: ZipEntry[] }>;
  /** Files for a whole train, next to the vehicles' folders, which are given from front to rear with repeats. */
  train?(order: string[]): Promise<ZipEntry[]>;
}

export async function withFolder<T>(work: (folder: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "train-export-"));
  try {
    return await work(folder);
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

/** Passes the signal on only when there is one, as `exactOptionalPropertyTypes` style callers need. */
export const cancel = (signal: AbortSignal | undefined): { signal?: AbortSignal } => (signal ? { signal } : {});

export const measured = (design: Design, body: string): BodyMeasure => {
  const found = design.bodies.find((b) => b.name === body);
  if (!found) throw new Error(`"${body}" was not measured`);
  return found;
};

export const made = (design: Design): PartInfo[] => design.plan.parts.filter((p) => p.printable);
export const bought = (design: Design): PartInfo[] => design.plan.parts.filter((p) => p.purchased);

/** Text for XML and SVG. Only the five named references: some 3MF readers refuse numeric ones. Characters XML forbids are left out. */
export const xml = (text: string): string =>
  text.toWellFormed().replace(/[^\t\n\r\x20-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);

export const mm = (value: number, digits = 2): string => String(Number(value.toFixed(digits)));

/** Lets the server answer other requests during long calculations. */
export const breathe = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
