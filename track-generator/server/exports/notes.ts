/** Texts that go with the files: how to print, how the joint fits, and the safety note. */
import { CATALOG } from "../../shared/catalog.ts";
import { jointFit } from "../../shared/joint.ts";
import { pegOf, socketOf } from "../../shared/layout.ts";
import type { Design } from "../builds.ts";
import { made, measured, mm } from "./types.ts";

const listed = (items: string[]): string => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items.join());

/** Names the parts of this very piece that a small child could choke on. */
export function safety(design: Design): string[] {
  const small = [...new Set(design.plan.parts.filter((p) => p.bodies.some((b) => design.small.includes(b))).map((p) => p.label.toLowerCase()))];
  return [
    "SAFETY",
    "Pegs are the weakest place. Bend and pull each one before a child gets the piece, and check them again regularly. Sand sharp tips and edges.",
    ...(small.length ? [`Choking hazard for children under 3. These parts fit the small-parts test cylinder (31.7 mm wide, up to 57.1 mm deep) if they come loose: ${listed(small)}.`] : []),
    "This is a home-made model. It is not tested or certified as a toy (for example to EN 71 or ASTM F963).",
  ];
}

export const header = ({ spec }: Design): string[] => [spec.name, `${CATALOG[spec.archetype].label}, Brio-compatible (not a BRIO product)`];

export const text = (...blocks: string[][]): string => `${blocks.map((b) => b.join("\r\n")).join("\r\n\r\n")}\r\n`;

/** Sizes that decide whether the piece joins others. */
export function fits(design: Design): string[] {
  const { spec, plan } = design;
  const p = spec.params;
  const kinds = new Set(plan.parts.flatMap((part) => part.functionalZones.map((z) => z.kind)));
  const lines = [
    ...(kinds.has("peg") ? [`Peg: head ${mm(p["pegDiameter"]!)} mm, neck ${mm(p["pegNeck"]!)} mm, middle of the head ${mm(p["pegReach"]!)} mm from the end.`] : []),
    ...(kinds.has("socket") ? [`Socket: hole ${mm(p["socketDiameter"]!)} mm, slot ${mm(p["slotWidth"]!)} mm, middle of the hole ${mm(p["socketReach"]!)} mm from the end.`] : []),
    ...(kinds.has("peg") && kinds.has("socket") ? [`Two of these pieces can be pulled ${mm(Math.max(0, jointFit(pegOf(spec), socketOf(spec), p["trackWidth"]!).play), 1)} mm apart, by calculation.`] : []),
    ...(kinds.has("seat") ? [`Seat for the track: ${mm(p["height"]!)} mm above the table, ${mm(p["trackWidth"]! + 2 * p["seatPlay"]!)} mm wide.`] : []),
    ...("fitClearance" in p ? [`Between glued parts: ${mm(p["fitClearance"]!)} mm on each side.`] : []),
  ];
  return ["FITS IN THIS DESIGN", ...lines,
    ...(kinds.has("peg") || kinds.has("socket") ? ["Published sizes of bought joints disagree, and nobody has printed this design yet. Print the test piece from the app first and try it on your own track. Then change the sizes under Joint if needed."] : [])];
}

/** `brims` names the parts that need one, by body. */
export function printNotes(design: Design, layout: string[], brims: ReadonlyMap<string, string>): string {
  const parts = made(design);
  const volume = parts.reduce((sum, part) => sum + measured(design, part.body).volume * part.quantity, 0) / 1000;
  const supports = { none: "no supports", small: "small supports", needed: "supports needed" };
  return text(
    header(design),
    ["PRINT", "Units are mm. Every part already lies the way it should be printed.",
      "Material: PLA or PETG. PETG is tougher for pegs. Nozzle: 0.4 mm. Layer height: 0.2 mm.",
      "Walls: at least 4, which makes the pegs nearly solid. Infill: 15 to 20 %.",
      "The first layer often comes out a little too wide. If joints bind only there, turn on elephant foot compensation in your slicer.",
      `Solid volume of all parts: ${mm(volume, 1)} cm3, at most ${mm(volume * 1.24, 0)} g of PLA when printed solid.`],
    ["PARTS", ...parts.map((part) => `${part.quantity} x ${part.label} (${part.material}, ${design.spec.colors[part.slot]}): ${supports[part.print.supports]}. ${part.print.note}${brims.has(part.body) ? ` ${brims.get(part.body)}` : ""}`)],
    fits(design),
    ...(layout.length ? [["LAYOUT", ...layout]] : []),
    safety(design),
  );
}
