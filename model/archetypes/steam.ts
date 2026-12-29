/** Steam locomotive: boiler, smokebox with chimney, domes, bands and an open cab. */
import { BAND_WIDTH, boilerLayout, MIN_WALL } from "../../shared/catalog.ts";
import type { TrainSpec } from "../../shared/spec.ts";
import type { Builder } from "../builder.ts";
import { dome, drop, roof, roofParams, roofRibs, roundedBox, seat } from "../kit/bodywork.ts";
import { declareChassis } from "../kit/chassis.ts";
import { dowelJoint } from "../kit/hardware.ts";
import { CHASSIS } from "../kit/names.ts";

const [BOILER, SMOKEBOX, CHIMNEY, CAB, ROOF] = ["Boiler", "Smokebox", "Chimney", "Cab", "Roof"];

export function steam(b: Builder, spec: TrainSpec): void {
  const o = spec.options;
  roofParams(b);
  b.derive("boilerRadius", "boilerDiameter / 2", "Radius of the boiler");
  b.derive("boilerAxis", "deckHeight - boilerSink + boilerRadius", "Boiler centre above the groove floor");
  b.derive("boilerTop", "boilerAxis + boilerRadius", "Top of the boiler");
  b.derive("cabFront", "-bodyLength / 2 + cabLength", "Front of the cab, where the boiler starts");
  b.derive("smokeboxFront", "bodyLength / 2 - frontDeck", "Face of the smokebox door");
  b.derive("smokeboxRear", "smokeboxFront - smokeboxLength", "Where boiler and smokebox meet");
  b.derive("doorThickness", "1.4 mm", "Thickness of the smokebox door");

  // Boiler and smokebox, cut flat where they stand on the deck
  b.cylinder(BOILER, { body: BOILER }, { base: ["cabFront", 0, "boilerAxis"], axis: "X", r: "boilerRadius", h: "smokeboxRear - cabFront" });
  const shell = "smokeboxFront - doorThickness";
  b.cylinder(SMOKEBOX, { body: SMOKEBOX }, { base: ["smokeboxRear", 0, "boilerAxis"], axis: "X", r: "boilerRadius", h: `${shell} - smokeboxRear` });
  b.round("Smokebox edge", SMOKEBOX, "min(1.6 mm, 0.2 * boilerRadius)", [[shell, 0, "boilerTop"]]);
  b.cylinder("Smokebox door", { join: SMOKEBOX }, { base: [`${shell} - 0.5 mm`, 0, "boilerAxis"], axis: "X", r: "0.66 * boilerRadius", h: "doorThickness" });
  b.round("Smokebox door edge", SMOKEBOX, "0.5 mm", [["smokeboxFront - 0.5 mm", 0, "boilerAxis + 0.66 * boilerRadius"]]);
  b.cylinder("Smokebox door boss", { join: SMOKEBOX }, { base: [`${shell} - 0.5 mm`, 0, "boilerAxis"], axis: "X", r: "0.2 * boilerRadius", h: "doorThickness + 0.5 mm" });
  b.box("Boiler foot", { cut: [BOILER, SMOKEBOX] }, ["cabFront - 1 mm", "smokeboxFront + 1 mm"], ["-boilerRadius - 1 mm", "boilerRadius + 1 mm"], ["boilerAxis - boilerRadius - 1 mm", "deckHeight"]);
  dowelJoint(b, "Boiler", CHASSIS, BOILER, ["(cabFront + smokeboxRear) / 2", 0, "deckHeight"]);
  dowelJoint(b, "Smokebox", CHASSIS, SMOKEBOX, [`(smokeboxRear + ${shell}) / 2`, 0, "deckHeight"]);

  // Chimney
  b.derive("chimneyX", `(smokeboxRear + ${shell}) / 2`, "Chimney position");
  b.derive("chimneyFoot", `boilerTop - ${drop("boilerRadius", "chimneyDiameter / 2")} - 0.8 mm`, "Underside of the chimney, let into the smokebox");
  b.derive("chimneyTop", "boilerTop + chimneyHeight", "Top of the chimney");
  seat(b, CHIMNEY, [SMOKEBOX], ["chimneyX", 0, "chimneyFoot"], "chimneyDiameter / 2", { axis: "boilerAxis", radius: "boilerRadius" });
  chimney(b, spec);
  b.round("Chimney rim", CHIMNEY, "min(0.5 mm, 0.12 * chimneyDiameter)", [["chimneyX + chimneyMouth", 0, "chimneyTop"]]);
  b.cylinder("Chimney flue", { cut: CHIMNEY }, { base: ["chimneyX", 0, "chimneyTop - 0.6 * chimneyHeight"], axis: "Z", r: "min(0.55 * min(chimneyMouth, chimneyDiameter / 2), min(chimneyMouth, chimneyDiameter / 2) - 1.2 mm)", h: "chimneyHeight" });

  // Domes and bands share the boiler
  const { order, domes, bands } = boilerLayout(Number(o["domes"]), Number(o["boilerBands"]));
  if (order.length > 0) {
    b.derive("bandWidth", `${BAND_WIDTH} mm`, "Width of a boiler band");
    b.derive("bandThickness", `${MIN_WALL} mm`, "Thickness of a boiler band");
    b.derive("trimGap", `(smokeboxRear - cabFront - ${domes} * domeDiameter - ${bands} * bandWidth) / ${order.length + 1}`, "Space between the domes and bands");
  }
  const domeNames: string[] = [];
  const bandNames: string[] = [];
  if (domes > 0) b.derive("domeFoot", `boilerTop - ${drop("boilerRadius", "domeDiameter / 2")} - 0.8 mm`, "Underside of the domes, let into the boiler");
  order.forEach((kind, i) => {
    const before = (what: string) => order.slice(0, i).filter((k) => k === what).length;
    const own = kind === "dome" ? "domeDiameter" : "bandWidth";
    const x = `smokeboxRear - ${i + 1} * trimGap - ${before("dome")} * domeDiameter - ${before("band")} * bandWidth - ${own} / 2`;
    if (kind === "dome") {
      const name = `Dome ${domeNames.length + 1}`;
      // Where little boiler is left before the next dome or the boiler's end, the seat goes on that far.
      const onto = (next: string | undefined): string | undefined =>
        next === "band" || b.v(`trimGap - printClearance${next === "dome" ? " - printClearance" : ""}`) >= 1.2 ? undefined : next === "dome" ? "trimGap / 2" : "trimGap + 1 mm";
      const [front, rear] = [onto(order[i - 1]), onto(order[i + 1])];
      seat(b, name, [BOILER], [x, 0, "domeFoot"], "domeDiameter / 2", { axis: "boilerAxis", radius: "boilerRadius" }, { ...(front ? { front } : {}), ...(rear ? { rear } : {}) });
      dome(b, name, [x, 0, "domeFoot"], "domeDiameter / 2", "boilerTop + domeHeight", "domeHeight");
      domeNames.push(name);
    } else {
      const name = `Boiler band ${bandNames.length + 1}`;
      const from = `${x} - bandWidth / 2`;
      b.cylinder(name, { body: name }, { base: [from, 0, "boilerAxis"], axis: "X", r: "boilerRadius + printClearance + bandThickness", h: "bandWidth" });
      b.cylinder(`${name} opening`, { cut: name }, { base: [`${from} - 1 mm`, 0, "boilerAxis"], axis: "X", r: "boilerRadius + printClearance", h: "bandWidth + 2 mm" });
      b.box(`${name} foot`, { cut: name }, [`${from} - 1 mm`, `${from} + bandWidth + 1 mm`], ["-bodyWidth", "bodyWidth"], ["boilerAxis - boilerRadius - 5 mm", "deckHeight"]);
      bandNames.push(name);
    }
  });

  cab(b, spec);

  const upright = (body: string, x: string, z: string, y = "0 mm") => ({ at: [x, y, z] as [string, string, string], down: "-Z" as const, note: `The ${body} stands on its flat underside, no supports.` });
  b.part(BOILER, { slot: "boiler", role: "body", print: { at: ["cabFront", 0, "boilerAxis"], down: "-X", note: "Stands on its rear end, no supports." } });
  b.part(SMOKEBOX, { slot: "smokebox", role: "body", print: { at: ["smokeboxRear", 0, "boilerAxis"], down: "-X", note: "Stands on its rear end, door up, no supports." } });
  b.part(CHIMNEY, { slot: "trim", role: "detail", print: { ...upright("chimney", "chimneyX", "chimneyFoot"), supports: "none" } });
  if (domeNames[0]) b.part(domeNames[0], { label: "Dome", slot: "trim", role: "detail", copies: domeNames.slice(1), print: upright("dome", domeX(order), "domeFoot") });
  if (bandNames[0]) {
    const i = order.indexOf("band");
    b.part(bandNames[0], {
      label: "Boiler band", slot: "trim", role: "detail", copies: bandNames.slice(1),
      print: { at: [`smokeboxRear - ${i + 1} * trimGap - ${i} * domeDiameter - bandWidth`, 0, "boilerTop + printClearance + bandThickness / 2"], down: "-X", note: "Lies flat. Slide the bands onto the boiler before gluing it down." },
    });
  }
  declareCab(b);
  declareChassis(b, spec);
}

const domeX = (order: string[]): string => {
  const i = order.indexOf("dome");
  return `smokeboxRear - ${i + 1} * trimGap - ${i} * bandWidth - domeDiameter / 2`;
};

/** The chimney from its foot to its top. Defines `chimneyMouth`, the radius at the top. */
function chimney(b: Builder, spec: TrainSpec): void {
  const at: [string, number, string] = ["chimneyX", 0, "chimneyFoot"];
  const foot = "chimneyDiameter / 2";
  const style = spec.options["chimneyStyle"];
  if (style === "balloon") {
    b.derive("chimneyMouth", "0.62 * chimneyDiameter", "Radius of the chimney at its top");
    const up = (share: number) => `chimneyTop - chimneyFoot - ${1 - share} * chimneyHeight`;
    b.revolve(CHIMNEY, { body: CHIMNEY }, {
      along: "Z", at,
      points: [["0 mm", "0 mm"], ["0 mm", foot], [up(0.25), foot], [up(0.62), "0.85 * chimneyDiameter"], [up(0.74), "0.85 * chimneyDiameter"], [up(1), "chimneyMouth"], [up(1), "0 mm"]],
    });
    return;
  }
  b.cylinder(CHIMNEY, { body: CHIMNEY }, { base: at, axis: "Z", r: foot, h: "chimneyTop - chimneyFoot" });
  if (style === "flared" && spec.params["chimneyFlareAngle"]! >= 1) {
    b.derive("chimneyMouth", `${foot} + chimneyHeight * tan(chimneyFlareAngle)`, "Radius of the chimney at its top");
    b.cone("Chimney flare", { join: CHIMNEY }, { base: ["chimneyX", 0, "boilerTop"], axis: "Z", r: foot, top: "chimneyMouth", h: "chimneyHeight" });
  } else if (style === "straight") {
    b.derive("chimneyMouth", "0.59 * chimneyDiameter", "Radius of the chimney's cap");
    b.cylinder("Chimney cap", { join: CHIMNEY }, { base: ["chimneyX", 0, "chimneyTop - min(2 mm, 0.35 * chimneyHeight)"], axis: "Z", r: "chimneyMouth", h: "min(2 mm, 0.35 * chimneyHeight)" });
  } else b.derive("chimneyMouth", foot, "Radius of the chimney at its top");
}

function cab(b: Builder, spec: TrainSpec): void {
  b.derive("cabRear", "-bodyLength / 2 + 1 mm", "Rear of the cab, under the roof's overhang");
  b.derive("cabSide", "bodyWidth / 2 - 1 mm", "Outside of the cab, from the middle");
  b.derive("cabWall", "2 mm", "Thickness of the cab walls");
  b.derive("cabFloor", "deckHeight + 3.6 mm", "Top of the cab floor, thick enough for the dowels");
  b.derive("roofCorner", "min(cornerRadius, 0.35 * cabLength)", "Rounding of the roof's rear corners");
  b.derive("cabCorner", "max(0 mm, roofCorner - 1 mm)", "Rounding of the cab's rear corners");
  b.derive("cabWaist", "cabFloor + 0.26 * (eaves - cabFloor)", "Lower edge of the cab's openings");
  const middle = "(cabRear + cabFront) / 2";

  b.box(CAB, { body: CAB }, ["cabRear", "cabFront"], ["-cabSide", "cabSide"], ["deckHeight", "eaves"]);
  const z = "(deckHeight + eaves) / 2";
  b.round("Cab corners", CAB, "cabCorner", [["cabRear", "cabSide", z], ["cabRear", "-cabSide", z]]);
  const inside = "Cab interior";
  b.box(inside, { body: inside }, ["cabRear + cabWall", "cabFront - cabWall"], ["-cabSide + cabWall", "cabSide - cabWall"], ["cabFloor", "eaves + 1 mm"]);
  const zi = "(cabFloor + eaves) / 2";
  b.round("Cab interior corners", inside, "max(0.6 mm, cabCorner - cabWall)", [["cabRear + cabWall", "cabSide - cabWall", zi], ["cabRear + cabWall", "-cabSide + cabWall", zi]]);
  b.combine("Cab hollow", "cut", CAB, [inside]);
  const door = "cabSide - max(cabCorner, cabWall) - 1 mm";
  b.box("Cab rear opening", { cut: CAB }, ["cabRear - 1 mm", "cabRear + cabWall + 0.5 mm"], [`-(${door})`, door], ["cabWaist", "eaves + 1 mm"]);
  if (spec.options["cabWindows"]) {
    const tool = "Cab window opening";
    const [from, to, top] = ["cabRear + cabCorner + 1.6 mm", "cabFront - cabWall - 1.2 mm", "eaves - max(1.2 mm, 0.14 * (eaves - cabFloor))"];
    roundedBox(b, tool, [from, to], ["-bodyWidth", "bodyWidth"], ["cabWaist", top], "Y", `min(1.8 mm, 0.3 * min((${to}) - (${from}), (${top}) - cabWaist))`);
    b.combine("Cab windows", "cut", CAB, [tool]);
    // Front windows, where the boiler leaves room for them
    const [y, h] = ["cabSide - cabWall - 3 mm", "eaves - 4 mm"];
    if (Math.hypot(b.v(y), b.v(h) - b.v("boilerAxis")) - 2 > b.v("boilerRadius") + 1 && b.v(h) - 2 > b.v("cabFloor") + 1)
      for (const [side, sign] of [["left", ""], ["right", "-1 * "]] as const)
        b.cylinder(`Cab front window ${side}`, { cut: CAB }, { base: ["cabFront - cabWall - 1 mm", `${sign}(${y})`, h], axis: "X", r: "2 mm", h: "cabWall + 2 mm" });
  }
  roof(b, ROOF, ["-bodyLength / 2", "cabFront"], { corner: "roofCorner", ends: "rear" });
  roofRibs(b, CAB, ROOF, ["cabRear + cabCorner + 1 mm", "cabFront - 1.5 mm"], { outside: "cabSide", wall: "cabWall" });
  b.derive("cabDowels", "min(5 mm, chassisWidth / 2 - 3.2 mm)", "Distance of the cab's dowels from the middle");
  dowelJoint(b, "Cab left", CHASSIS, CAB, [middle, "cabDowels", "deckHeight"]);
  dowelJoint(b, "Cab right", CHASSIS, CAB, [middle, "-cabDowels", "deckHeight"]);
}

function declareCab(b: Builder): void {
  const middle = "(cabRear + cabFront) / 2";
  b.part(CAB, { slot: "cab", role: "body", print: { at: [middle, 0, "deckHeight"], down: "-Z", note: "Stands on its floor. The window tops are short bridges, no supports." } });
  b.part(ROOF, { slot: "roof", role: "body", print: { at: ["(cabFront - bodyLength / 2) / 2", 0, "eaves"], down: "-Z", note: "Lies on its flat underside, no supports." } });
}
