/** Shunter: a low bonnet with grille slots, lamps and an exhaust, and a roomy cab at the rear or in the middle. */
import type { TrainSpec } from "../../shared/spec.ts";
import type { Builder, Expr3, Span } from "../builder.ts";
import { roof, roofParams } from "../kit/bodywork.ts";
import { bluntFoot, CABIN_WALL, CORE_ENDS, cabinParams, cabinRibs, cabinWalls, coreDowels, hollowCabin, lamps, sideWindows, windscreens, type CabinShape } from "../kit/cabin.ts";
import { declareChassis } from "../kit/chassis.ts";
import { dowelJoint } from "../kit/hardware.ts";
import { CHASSIS } from "../kit/names.ts";

const [CAB, ROOF, WINDOWS, BONNET, EXHAUST] = ["Cab", "Roof", "Windows", "Bonnet", "Exhaust"];

export function shunter(b: Builder, spec: TrainSpec): void {
  const o = spec.options;
  const centre = o["cabPosition"] === "centre";
  roofParams(b);
  cabinParams(b, false);
  b.derive("cabFront", centre ? "cabLength / 2" : "cabLength - bodyLength / 2", "Front of the cab, where the bonnet starts");
  b.derive("cabRear", centre ? "-cabLength / 2" : "1 mm - bodyLength / 2", "Rear of the cab");
  b.derive("cabSide", "bodyWidth / 2 - 1 mm", "Outside of the cab walls, under the roof's overhang");
  b.derive("cabCorner", centre ? "0 mm" : "min(max(0 mm, cornerRadius - 1 mm), 0.4 * cabLength)", "Rounding of the cab's rear corners");

  // Cab
  const shape: CabinShape = { body: CAB, x: ["cabRear", "cabFront"], side: "cabSide", corner: centre ? "min(1.5 mm, cornerRadius)" : "cabCorner", raked: "none", belt: "deckHeight", squareRear: false };
  cabinWalls(b, shape);
  hollowCabin(b, shape, WINDOWS);
  const post = `max(${CABIN_WALL} + 1.4 mm + 0.3 * (${shape.corner}), 0.75 * (${shape.corner}))`;
  sideWindows(b, "Side windows", CAB, [`cabRear + ${post}`, `cabFront - (${post})`], b.v("cabLength") >= 22 ? 2 : 1);
  b.derive("screenSill", "max(windowSill, deckHeight + bonnetHeight + 0.8 mm)", "Lower edge of the windows above the bonnet");
  windscreens(b, "Front windows", shape, { panes: 2, ends: centre ? "both" : "front", sill: "screenSill", top: "eaves - 1.3 mm" });
  if (!centre) windscreens(b, "Rear windows", shape, { panes: 2, ends: "rear" });
  const over = "0.9 mm";
  b.derive("roofCorner", `(${shape.corner}) + 0.5 mm`, "Rounding of the roof corners");
  roof(b, ROOF, [`cabRear - ${over}`, `cabFront + ${over}`], { corner: "roofCorner", ends: "both" });
  cabinRibs(b, shape, ROOF);
  if (b.v("cabLength") >= 19) coreDowels(b, "Cab", WINDOWS, "(cabRear + cabFront) / 2", `min(0.5 * cabLength, cabFront - cabRear - ${CORE_ENDS})`);
  else dowelJoint(b, "Cab", CHASSIS, WINDOWS, ["(cabRear + cabFront) / 2", 0, "deckHeight"]);

  // Bonnet
  b.count("bonnetRun", "cos(bonnetAngle) / sin(bonnetAngle)", "How far the bonnet's front leans back for each mm of height");
  b.derive("bonnetFront", "bodyLength / 2 - 1 mm", "Front of the bonnet");
  b.derive("bonnetSide", "min(bonnetWidth / 2, bodyWidth / 2 - 1 mm)", "Outside of the bonnet, from the middle");
  b.derive("bonnetTop", "deckHeight + bonnetHeight", "Top of the bonnet");
  b.derive("bonnetTopFront", "bonnetFront - bonnetHeight * bonnetRun", "Front of the bonnet's top");
  b.derive("bonnetFlat", "bonnetTopFront - cabFront", "Length of the bonnet's top");
  const slots = Number(o["grilleSlots"]);
  // The grille slots need the flat part of the sides
  b.derive("bonnetCorner", `min(max(1 mm, cornerRadius), 0.3 * bonnetSide, 0.4 * bonnetFlat, bonnetFlat - 1.4 mm - ${slots} * 1.8 mm)`, "Rounding of the bonnet's front corners");
  b.prism(BONNET, { body: BONNET }, { plane: "XZ", span: ["-bonnetSide", "bonnetSide"], points: [["cabFront", "deckHeight"], ["bonnetFront", "deckHeight"], ["bonnetTopFront", "bonnetTop"], ["cabFront", "bonnetTop"]] });
  b.round("Bonnet corners", BONNET, "bonnetCorner", ["bonnetSide", "-bonnetSide"].map((y): Expr3 => ["(bonnetFront + bonnetTopFront) / 2", y, "(deckHeight + bonnetTop) / 2"]));
  b.round("Bonnet edge", BONNET, "min(1.2 mm + 1.2 * edgeRadius, 0.7 * bonnetCorner, 0.25 * bonnetHeight)", [["bonnetTopFront", 0, "bonnetTop"]]);
  bluntFoot(b, BONNET, { front: "bonnetFront", lean: "bonnetRun", side: "bonnetSide", corner: "bonnetCorner", ends: "front" });
  if (slots > 0) {
    b.derive("slotPitch", `min(3 mm, (bonnetFlat - bonnetCorner - 1.4 mm) / ${slots})`, "Distance between the grille slots");
    b.derive("slotGap", "max(0.6 mm, 0.24 * slotPitch)", "Half the bar between two slots");
    const x: Span = ["bonnetTopFront - bonnetCorner - 0.4 mm - slotPitch + slotGap", "bonnetTopFront - bonnetCorner - 0.4 mm - slotGap"];
    const z: Span = ["deckHeight + 0.24 * bonnetHeight", "deckHeight + 0.7 * bonnetHeight"];
    b.box("Grille slot left", { cut: BONNET }, x, ["bonnetSide - 0.9 mm", "bodyWidth"], z);
    b.box("Grille slot right", { cut: BONNET }, x, ["-bodyWidth", "0.9 mm - bonnetSide"], z);
    if (slots > 1) b.repeat("Grille slots", ["Grille slot left", "Grille slot right"], [-1, 0, 0], slots, "slotPitch");
  }
  // Barrel lamps that look out of the sloping front
  b.derive("lampRadius", "min(2.2 mm, 0.2 * bonnetHeight, 0.2 * bonnetSide)", "Radius of the headlamps");
  b.derive("lampZ", "deckHeight + 0.52 * bonnetHeight", "Height of the headlamps");
  b.derive("lampFace", "bonnetFront - (lampZ - deckHeight) * bonnetRun", "Bonnet front at the middle of the lamps");
  const lampNames = b.v("lampRadius") >= 1.1 ? ["Headlamp left", "Headlamp right"] : [];
  const lampAt = { y: "min(0.6 * bonnetSide, bonnetSide - bonnetCorner - lampRadius - 0.3 mm, bonnetSide - 1.2 mm - lampRadius - printClearance)", z: "lampZ", r: "lampRadius", back: "lampFace - lampRadius * bonnetRun - 1.4 mm", tip: "lampFace + 0.8 mm + 0.1 * lampRadius * bonnetRun" };
  const lit = lampNames.length > 0 && b.v(lampAt.y) - b.v("lampRadius") > 0.6;
  if (lit) lamps(b, lampNames, BONNET, lampAt);

  const exhaust = Boolean(o["exhaust"]);
  if (exhaust) {
    b.derive("exhaustX", "cabFront + max(exhaustDiameter / 2 + 1.2 mm, min(0.62 * bonnetFlat, bonnetFlat - exhaustDiameter / 2 - 1.6 mm))", "Position of the exhaust");
    b.derive("exhaustFoot", "bonnetTop - 1.2 mm", "Underside of the exhaust, let into the bonnet");
    b.derive("exhaustTop", "bonnetTop + exhaustHeight", "Top of the exhaust");
    b.cylinder("Exhaust seat", { cut: BONNET }, { base: ["exhaustX", 0, "exhaustFoot"], axis: "Z", r: "exhaustDiameter / 2 + printClearance", h: "40 mm" });
    b.cylinder(EXHAUST, { body: EXHAUST }, { base: ["exhaustX", 0, "exhaustFoot"], axis: "Z", r: "exhaustDiameter / 2", h: "exhaustTop - exhaustFoot" });
    b.round("Exhaust rim", EXHAUST, "min(0.5 mm, 0.4 * exhaustHeight)", [["exhaustX + exhaustDiameter / 2", 0, "exhaustTop"]]);
    b.cylinder("Exhaust opening", { cut: EXHAUST }, { base: ["exhaustX", 0, "exhaustTop - min(2.5 mm, 0.6 * exhaustHeight)"], axis: "Z", r: "min(0.28 * exhaustDiameter, exhaustDiameter / 2 - 1.25 mm)", h: "exhaustHeight + 2 mm" });
  }

  const own = [BONNET, ...(lit ? lampNames : []), ...(exhaust ? [EXHAUST] : [])];
  const second = (name: string) => `${name} rear`;
  if (centre) b.mirror("Rear bonnet", own, "YZ", own.map(second));
  const copies = (...names: string[]) => [...names.slice(1), ...(centre ? names.map(second) : [])];
  const two = b.v("bonnetFront - cabFront") >= 18;
  b.derive("bonnetMiddle", "(cabFront + bonnetFront) / 2", "Middle of the bonnet");
  const spots = two ? ["bonnetMiddle - 5 mm", "bonnetMiddle + 5 mm"] : ["bonnetMiddle"];
  spots.forEach((x, i) => {
    dowelJoint(b, `Bonnet ${i + 1}`, CHASSIS, BONNET, [x, 0, "deckHeight"]);
    if (centre) dowelJoint(b, `Rear bonnet ${i + 1}`, CHASSIS, second(BONNET), [`-(${x})`, 0, "deckHeight"]);
  });

  b.part(BONNET, { slot: "bonnet", role: "body", copies: copies(BONNET), print: { at: ["bonnetMiddle", "0.7 * bonnetSide", "deckHeight"], down: "-Z", note: "Stands on its flat underside, no supports." } });
  b.part(CAB, { slot: "cab", role: "body", print: { at: ["(cabRear + cabFront) / 2", "cabSide - 1.2 mm", "deckHeight"], down: "-Z", note: "Stands on its walls. The window tops are short bridges, no supports." } });
  b.part(WINDOWS, { slot: "windows", role: "body", print: { at: ["(cabRear + cabFront) / 2", "chassisWidth / 4 + 1 mm", "deckHeight"], down: "-Z", note: "Stands on its flat underside. Push it into the cab from below." } });
  b.part(ROOF, { slot: "roof", role: "body", print: { at: ["(cabRear + cabFront) / 2", 0, "eaves"], down: "-Z", note: "Lies on its flat underside, no supports." } });
  if (lit) b.part(lampNames[0]!, { label: "Headlamp", slot: "trim", role: "detail", copies: copies(...lampNames), print: { at: [lampAt.back, lampAt.y, "lampZ"], down: "-X", note: "Stands on its back, no supports." } });
  if (exhaust) b.part(EXHAUST, { slot: "trim", role: "detail", copies: copies(EXHAUST), print: { at: ["exhaustX", 0, "exhaustFoot"], down: "-Z", note: "Stands on its flat underside, no supports." } });
  declareChassis(b, spec);
}
