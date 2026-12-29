/** What the viewer is asked to show. */
import type { TrainSpec } from "../../../shared/spec.ts";
import type { VehicleModel } from "../model3d/load.ts";
import type { TrackShape } from "./layout.ts";
import type { MoodName } from "./moods.ts";

export interface ShownVehicle {
  id: string;
  model: VehicleModel;
  /** The spec the model was built from; its shape may lag behind the one being edited. */
  spec: TrainSpec;
  colors: Record<string, string>;
}

export type DrawStyle = "shaded" | "lines" | "hidden";
export type SectionAxis = "x" | "y" | "z";

export interface ViewInput {
  mode: "technical" | "realistic";
  vehicles: ShownVehicle[];
  /** One vehicle at the origin, or the whole train on track. */
  scope: "vehicle" | "train";
  selected: number;
  shape: TrackShape;
  style: DrawStyle;
  dimensions: boolean;
  /** Track cross-section and the space under bridges and in tunnels. */
  clearance: boolean;
  section: { axis: SectionAxis; at: number } | null;
  explode: number;
  mood: MoodName;
  track: boolean;
  /** Body names, for the single vehicle only. */
  hidden: ReadonlySet<string>;
  highlight: ReadonlySet<string>;
  /** Parameter being edited: its dimension stands out. */
  param: string | null;
}

export const colorOf = (v: ShownVehicle, slot: string): string => v.colors[slot] ?? v.spec.colors[slot] ?? "#999999";
