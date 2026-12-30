/** What the viewer is asked to show. */
import type { EndRef } from "../../../shared/layout.ts";
import type { LayoutSpec, PieceSpec } from "../../../shared/spec.ts";
import type { PieceModel } from "../model3d/load.ts";
import type { MoodName } from "./moods.ts";

export interface ShownPiece {
  id: string;
  /** Its place in the layout. */
  index: number;
  model: PieceModel;
  /** The spec the model was built from; its shape may lag behind the one being edited. */
  spec: PieceSpec;
  colors: Record<string, string>;
}

export type DrawStyle = "shaded" | "lines" | "hidden";
export type SectionAxis = "x" | "y" | "z";

export interface ViewInput {
  mode: "technical" | "realistic";
  pieces: ShownPiece[];
  layout: LayoutSpec;
  /** One piece at the origin, or the whole layout. */
  scope: "piece" | "layout";
  /** Index in the layout. */
  selected: number;
  /** The open end that takes the next piece. */
  target: EndRef | null;
  style: DrawStyle;
  dimensions: boolean;
  /** The space that trains need over the track. */
  clearance: boolean;
  section: { axis: SectionAxis; at: number } | null;
  explode: number;
  mood: MoodName;
  neighbours: boolean;
  train: boolean;
  /** Body names, for the single piece only. */
  hidden: ReadonlySet<string>;
  highlight: ReadonlySet<string>;
  /** Parameter being edited: its dimension stands out. */
  param: string | null;
}

export const colorOf = (v: ShownPiece, slot: string): string => v.colors[slot] ?? v.spec.colors[slot] ?? "#999999";
