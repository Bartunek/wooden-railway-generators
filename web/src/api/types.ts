/** Shapes of docs/api.md. */
import type { PartInfo, Vec3 } from "../../../model/types.ts";
import type { SpecIssue } from "../../../shared/spec.ts";

export interface Health {
  ok: boolean;
  solidcraft: { found: boolean; version: string | null; path?: string };
  message?: string;
}
export type PartResult = PartInfo & { volume_mm3: number; bbox: { min: Vec3; max: Vec3 }; closed: boolean };
export interface BuildResult {
  id: string;
  ms: number;
  cached: boolean;
  glb: string;
  edges: string;
  parts: PartResult[];
  warnings: string[];
}
export type Detail = "draft" | "fine";

export interface ExportOption {
  key: string;
  label: string;
  type: "number" | "enum" | "boolean";
  default: number | string | boolean;
  min?: number;
  max?: number;
  step?: number;
  values?: (string | { value: string; label: string })[];
  help?: string;
}
export interface ExportTarget {
  target: string;
  label: string;
  description: string;
  category: "print" | "cnc" | "blender" | "cad";
  extension: string;
  options: ExportOption[];
}

export type ErrorKind = "offline" | "refused" | "server";
export class ApiError extends Error {
  override name = "ApiError";
  readonly kind: ErrorKind;
  readonly code: string;
  readonly issues: SpecIssue[];
  constructor(kind: ErrorKind, code: string, message: string, issues: SpecIssue[] = []) {
    super(message);
    this.kind = kind;
    this.code = code;
    this.issues = issues;
  }
}
