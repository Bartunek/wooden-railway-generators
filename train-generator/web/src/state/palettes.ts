/** Paint for wooden toys, and bare wood. */
import { CATALOG, type ArchetypeId, type MaterialKind } from "../../../shared/catalog.ts";

export const PAINTS = [
  { name: "Signal red", color: "#c8372d" }, { name: "Brick", color: "#a8462f" }, { name: "Marigold", color: "#e8a72c" }, { name: "Butter", color: "#f0d58a" },
  { name: "Fern", color: "#2f7d5b" }, { name: "Moss", color: "#6f8f4e" }, { name: "Lagoon", color: "#2a7f86" }, { name: "Sky", color: "#6fa8c7" },
  { name: "Harbour blue", color: "#27548a" }, { name: "Plum", color: "#5b3358" }, { name: "Cream", color: "#f3ead3" }, { name: "White", color: "#eef1ee" },
  { name: "Dove grey", color: "#a9b2b5" }, { name: "Slate", color: "#4a4f54" }, { name: "Coal", color: "#25282b" },
];
/** Picking one of these for a painted part leaves the wood bare. */
export const BARE_WOODS = [
  { name: "Bare beech", color: "#dcb488" },
  { name: "Bare maple", color: "#ead3ac" },
  { name: "Bare walnut", color: "#7d5638" },
];
const bare = new Set(BARE_WOODS.map((w) => w.color));
export const looksLike = (kind: MaterialKind, color: string): MaterialKind => (kind === "painted" && bare.has(color.toLowerCase()) ? "wood" : kind);

export interface Palette {
  id: string;
  name: string;
  /** Main colour, second colour, roof, details, chassis, wheels. */
  colors: [string, string, string, string, string, string];
}
export const PALETTES: Palette[] = [
  { id: "nursery", name: "Nursery", colors: ["#c8372d", "#e8a72c", "#27548a", "#f3ead3", "#dcb488", "#25282b"] },
  { id: "beech", name: "Plain beech", colors: ["#dcb488", "#ead3ac", "#dcb488", "#7d5638", "#dcb488", "#7d5638"] },
  { id: "meadow", name: "Meadow", colors: ["#6f8f4e", "#f0d58a", "#4a4f54", "#c8372d", "#dcb488", "#4a4f54"] },
  { id: "harbour", name: "Harbour", colors: ["#27548a", "#6fa8c7", "#eef1ee", "#e8a72c", "#4a4f54", "#25282b"] },
  { id: "pastel", name: "Pastel", colors: ["#e9b7a4", "#f3ead3", "#9cbfb4", "#b9a3c7", "#ead3ac", "#a9b2b5"] },
  { id: "night", name: "Night train", colors: ["#25304a", "#5b3358", "#25282b", "#d8b45a", "#25282b", "#8c2f27"] },
];

const ROOF = new Set(["roof"]);
const DETAIL = new Set(["trim", "bands", "ribs", "doors", "stakes", "ladder", "saddles", "pantograph", "pickup", "smokebox"]);
const SECOND = new Set(["cab", "upper", "nose", "tank"]);
const KEEP = new Set(["axles", "magnets", "load", "logs"]);

/** Puts a palette on the slots of a vehicle. Loads, bare metal and wooden parts keep their own colours. */
export function applyPalette(archetype: ArchetypeId, palette: Palette, now: Record<string, string>): Record<string, string> {
  const [main, second, roof, detail, chassis, wheels] = palette.colors;
  const out = { ...now };
  for (const slot of CATALOG[archetype].colors) {
    if (KEEP.has(slot.key) || slot.material === "metal" || slot.material === "wood") continue;
    out[slot.key] = slot.key === "chassis" ? chassis : slot.key === "wheels" ? wheels : ROOF.has(slot.key) ? roof : DETAIL.has(slot.key) ? detail : SECOND.has(slot.key) ? second : main;
  }
  return out;
}
