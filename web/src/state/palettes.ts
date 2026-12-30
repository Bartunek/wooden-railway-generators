/** Paint for wooden toys, and bare wood. */
import { CATALOG, type ArchetypeId, type MaterialKind } from "../../../shared/catalog.ts";

export const PAINTS = [
  { name: "Signal red", color: "#c8372d" }, { name: "Brick", color: "#a8462f" }, { name: "Marigold", color: "#e8a72c" }, { name: "Butter", color: "#f0d58a" },
  { name: "Fern", color: "#2f7d5b" }, { name: "Moss", color: "#6f8f4e" }, { name: "Lagoon", color: "#2a7f86" }, { name: "Sky", color: "#6fa8c7" },
  { name: "Harbour blue", color: "#27548a" }, { name: "Plum", color: "#5b3358" }, { name: "Cream", color: "#f3ead3" }, { name: "White", color: "#eef1ee" },
  { name: "Dove grey", color: "#a9b2b5" }, { name: "Slate", color: "#4a4f54" }, { name: "Coal", color: "#25282b" },
];
export const BARE_WOODS = [
  { name: "Track beech", color: "#e2c096" },
  { name: "Red beech", color: "#dcb488" },
  { name: "Maple", color: "#ead3ac" },
  { name: "Walnut", color: "#7d5638" },
];
const bare = new Set(BARE_WOODS.map((w) => w.color));
/** Wood that gets a colour is painted, and paint in the colour of wood is bare wood. */
export const looksLike = (kind: MaterialKind, color: string): MaterialKind => (kind !== "painted" && kind !== "wood" ? kind : bare.has(color.toLowerCase()) ? "wood" : "painted");

export interface Palette {
  id: string;
  name: string;
  /** Track, second part, small details. */
  colors: [string, string, string];
}
export const PALETTES: Palette[] = [
  { id: "beech", name: "Plain beech", colors: ["#e2c096", "#dcb488", "#7d5638"] },
  { id: "classic", name: "Classic", colors: ["#e2c096", "#c8372d", "#f3ead3"] },
  { id: "maple", name: "Maple and blue", colors: ["#ead3ac", "#27548a", "#e8a72c"] },
  { id: "walnut", name: "Walnut", colors: ["#7d5638", "#ead3ac", "#c8372d"] },
  { id: "street", name: "Street", colors: ["#e2c096", "#4a4f54", "#eef1ee"] },
  { id: "bright", name: "Bright print", colors: ["#6fa8c7", "#e8a72c", "#c8372d"] },
];

/** Puts a palette on the parts of a piece. */
export function applyPalette(archetype: ArchetypeId, palette: Palette, now: Record<string, string>): Record<string, string> {
  const [track, second, detail] = palette.colors;
  const out = { ...now };
  for (const slot of CATALOG[archetype].colors) out[slot.key] = slot.key === "track" ? track : slot.key === "pad" ? detail : second;
  return out;
}
