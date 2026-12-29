/** Texts that go with the files: how to print and assemble, what to buy, and the safety note. */
import { CATALOG } from "../../shared/catalog.ts";
import type { Design } from "../builds.ts";
import { bought, made, measured, mm } from "./types.ts";

export const SAFETY = [
  "SAFETY",
  "Small strong magnets are dangerous if swallowed: two of them can pinch the gut and cause fatal injuries.",
  "Every magnet must be held mechanically, by its screw or behind the printed lip. Glue alone is not enough.",
  "Pull hard on each magnet, wheel and small part before a child gets the vehicle, and check them again regularly.",
  "Loose magnets, screws and small parts are a choking hazard for children under 3.",
  "This is a home-made model. It is not tested or certified as a toy (for example to EN 71 or ASTM F963).",
];

export function hardware(design: Design): string[] {
  const list = bought(design);
  if (!list.length) return ["HARDWARE TO BUY", "Nothing."];
  return ["HARDWARE TO BUY", ...list.map((p) => `${p.quantity} x ${p.label}: ${p.purchase}`)];
}

export const header = ({ spec }: Design): string[] => [spec.name, `${CATALOG[spec.archetype].label}, Brio-compatible (not a BRIO product)`];

export const text = (...blocks: string[][]): string => `${blocks.map((b) => b.join("\r\n")).join("\r\n\r\n")}\r\n`;

export function printNotes(design: Design, layout: string[]): string {
  const { params: p, options } = design.spec;
  const parts = made(design);
  const volume = parts.reduce((sum, part) => sum + measured(design, part.body).volume * part.quantity, 0) / 1000;
  const supports = { none: "no supports", small: "small supports", needed: "supports needed" };
  return text(
    header(design),
    ["PRINT", "Units are mm. Every part already lies the way it should be printed.",
      "Material: PLA or PETG. PETG is tougher for wheels, axles and couplers.",
      "Layer height: 0.2 mm; 0.12 mm looks better on wheels and round roofs. Nozzle: 0.4 mm.",
      "Walls: at least 3. Infill: 20 %, and 100 % for wheels, axles, dowels and keepers.",
      `Solid volume of all parts: ${mm(volume, 1)} cm3, at most ${mm(volume * 1.24, 0)} g of PLA when printed solid.`],
    ["PARTS", ...parts.map((part) => `${part.quantity} x ${part.label} (${part.material}, ${design.spec.colors[part.slot]}): ${supports[part.print!.supports]}. ${part.print!.note}`)],
    ["FITS IN THIS DESIGN",
      `Between glued or joined parts: ${mm(p.printClearance)} mm on each side.`,
      `Axle ${mm(p.axleDiameter)} mm in a ${mm(p.axleDiameter + p.axleClearance)} mm bore: it must turn freely. Drill the bore clean if it does not.`,
      ...(options.coupler === "none" ? [] : [`Magnet ${mm(p.magnetDiameter)} x ${mm(p.magnetThickness)} mm in a ${mm(p.magnetDiameter + p.magnetClearance)} mm pocket.`]),
      "Printers differ. Print one wheel and one axle bore first, then change the clearances in the app if needed."],
    ...(layout.length ? [["LAYOUT", ...layout]] : []),
    hardware(design), SAFETY,
  );
}
