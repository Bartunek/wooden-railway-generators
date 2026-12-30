/** Errors that reach the client as `{error: {code, message, details?}}`. */
import { NotModelledError } from "../model/index.ts";
import { SolidCraftError } from "../model/solidcraft.ts";

export class ApiError extends Error {
  override name = "ApiError";
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof NotModelledError) return new ApiError(501, "not-modelled", error.message);
  if (error instanceof SolidCraftError)
    switch (error.kind) {
      case "not-found": return new ApiError(503, "solidcraft-missing", error.message);
      case "timeout": return new ApiError(504, "timeout", error.message);
      case "aborted": return new ApiError(499, "cancelled", error.message);
      case "step": return new ApiError(500, "build-failed", `SolidCraft could not make this shape. ${error.message}`, error.step ?? undefined);
      default: return new ApiError(500, "build-failed", `SolidCraft failed: ${error.message.slice(0, 1000)}`);
    }
  console.error(error);
  return new ApiError(500, "internal", "Something went wrong in the server. Its window shows the details.");
}
