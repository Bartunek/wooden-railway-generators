/** Texts that go with the files: how to print and assemble, what to buy, and the safety note. */
import { CATALOG } from "../../shared/catalog.ts";
import type { Design } from "../builds.ts";
import { bought, made, measured, mm } from "./types.ts";

const listed = (items: string[]): string => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items.join());

/** Names the parts of this very vehicle that a small child could choke on. */
export function safety(design: Design): string[] {
  const small = [...new Set(design.plan.parts.filter((p) => p.bodies.some((b) => design.small.includes(b))).map((p) => p.label.toLowerCase()))];
  return [
    "SAFETY",
    ...(design.plan.parts.some((p) => p.role === "magnet") ? [
      "Small strong magnets are dangerous if swallowed: two of them can pinch the gut and cause fatal injuries.",
      design.spec.options.coupler === "magnet-screw"
        ? "Every magnet must be held mechanically, by its screw. Never leave the screw out. Glue alone is not enough."
        : "Every magnet must be held mechanically, by the plug behind it and the pin through the plug. Never leave the pin out. Glue alone is not enough.",
    ] : []),
    `Pull hard on each ${listed([...(design.plan.parts.some((p) => p.role === "magnet") ? ["magnet"] : []), "wheel", "small part"]).replace(" and ", " and each ")} before a child gets the vehicle, and check them again regularly.`,
    ...(small.length ? [`Choking hazard for children under 3. These parts fit the small-parts test cylinder (31.7 mm wide, up to 57.1 mm deep) if they come loose: ${listed(small)}.`] : []),
    "This is a home-made model. It is not tested or certified as a toy (for example to EN 71 or ASTM F963).",
  ];
}

/** What to buy. Equal things are counted together. */
export function hardware(design: Design): string[] {
  const list = bought(design);
  const wheels = list.some((p) => p.role === "wheel");
  const counts = new Map<string, number>();
  for (const p of list) {
    // Wheels come in sets of two on their axle, so the axles say how many sets are needed.
    if (wheels && p.role === "axle") continue;
    const line = p.role === "wheel" ? `Wheel set, two wheels on an axle: ${p.purchase!.replace(/^Bought wheel sets with axles: /, "")}` : `${p.label}: ${p.purchase}`;
    counts.set(line, (counts.get(line) ?? 0) + (p.role === "wheel" ? p.quantity / 2 : p.quantity));
  }
  return ["HARDWARE TO BUY", ...(counts.size ? [...counts].map(([line, count]) => `${count} x ${line}`) : ["Nothing."])];
}

export const header = ({ spec }: Design): string[] => [spec.name, `${CATALOG[spec.archetype].label}, Brio-compatible (not a BRIO product)`];

export const text = (...blocks: string[][]): string => `${blocks.map((b) => b.join("\r\n")).join("\r\n\r\n")}\r\n`;

function fits(design: Design): string[] {
  const { params: p, options } = design.spec;
  const zones = design.plan.parts.flatMap((part) => part.functionalZones);
  const bore = zones.find((z) => z.kind === "wheel-bore")?.size.diameter;
  const axle = mm(p.axleDiameter);
  const wheel = bore === undefined || options.assembly === "bought-wheels" ? []
    : options.assembly === "printed-axle"
      ? [`Wheel on axle: ${axle} mm axle in a ${mm(bore)} mm bore, a glue fit. Glue the wheels on, and keep the glue away from the chassis.`]
      : [`Wheel on axle: ${axle} mm steel axle in a ${mm(bore)} mm bore, a press fit. Printed holes usually come out too small, so ream or drill the bore to ${mm(bore)} mm.`,
        "Print one test wheel first and press an axle in. It must sit tight: a wheel that can be pulled off by hand needs glue."];
  return [
    "FITS IN THIS DESIGN",
    ...wheel,
    `Axle in the chassis: ${axle} mm in a ${mm(p.axleDiameter + p.axleClearance)} mm bore. It must turn freely. Drill the bore clean if it does not.`,
    `Between glued or joined parts: ${mm(p.printClearance)} mm on each side.`,
    ...(options.coupler === "none" ? [] : [`Magnet ${mm(p.magnetDiameter)} x ${mm(p.magnetThickness)} mm in a ${mm(p.magnetDiameter + p.magnetClearance)} mm pocket.`]),
    "Printers differ. Test these fits before you print everything, then change the clearances in the app if needed.",
  ];
}

/** `brims` names the parts that need one, by body. */
export function printNotes(design: Design, layout: string[], brims: ReadonlyMap<string, string>): string {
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
    ["PARTS", ...parts.map((part) => `${part.quantity} x ${part.label} (${part.material}, ${design.spec.colors[part.slot]}): ${supports[part.print!.supports]}. ${part.print!.note}${brims.has(part.body) ? ` ${brims.get(part.body)}` : ""}`)],
    fits(design),
    ...(layout.length ? [["LAYOUT", ...layout]] : []),
    hardware(design), safety(design),
  );
}
