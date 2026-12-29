/** Passenger coach: two-coloured walls with a row of windows, doors at both ends and an arched roof with a raised middle. */
import type { TrainSpec } from "../../shared/spec.ts";
import type { Builder, Span } from "../builder.ts";
import { raisedRoof, roof, roofParams, roofRibs, roundedBox, roundRect } from "../kit/bodywork.ts";
import { declareChassis } from "../kit/chassis.ts";
import { dowelJoint } from "../kit/hardware.ts";
import { CHASSIS } from "../kit/names.ts";

const [LOWER, UPPER, ROOF] = ["Lower body", "Upper body", "Roof"];
const DOORS = ["Door front left", "Door front right", "Door rear left", "Door rear right"] as const;

export function coach(b: Builder, spec: TrainSpec): void {
  const o = spec.options;
  const hollow = Boolean(o["hollow"]);
  roofParams(b);
  b.derive("wallEnd", "bodyLength / 2 - 1 mm", "Outside of the end walls, under the roof's overhang");
  b.derive("wallSide", "bodyWidth / 2 - 1 mm", "Outside of the side walls");
  b.derive("wallCorner", "max(0 mm, cornerRadius - 1 mm)", "Rounding of the wall corners");
  b.derive("windowTop", "eaves - max(1.2 mm, 0.25 * (eaves - deckHeight - windowHeight))", "Upper edge of the windows");
  b.derive("windowSill", "windowTop - windowHeight", "Lower edge of the windows");
  b.derive("waist", "windowSill - min(1.2 mm, 0.4 * (windowSill - deckHeight))", "Where the two colours meet");

  roundedBox(b, LOWER, ["-wallEnd", "wallEnd"], ["-wallSide", "wallSide"], ["deckHeight", "eaves"], "Z", "wallCorner");
  if (hollow) {
    const inside = "Inside";
    b.derive("floorTop", "deckHeight + 3.6 mm", "Top of the floor, thick enough for the dowels");
    roundedBox(b, inside, ["wallThickness - wallEnd", "wallEnd - wallThickness"], ["wallThickness - wallSide", "wallSide - wallThickness"], ["min(floorTop, waist)", "eaves + 1 mm"], "Z", "max(0.6 mm, wallCorner - wallThickness)");
    b.combine("Hollow", "cut", LOWER, [inside]);
  }
  const count = Number(o["windowCount"]);
  const doors = Boolean(o["doors"]);
  b.derive("doorPlace", "max(2.4 mm + printClearance, cornerRadius + 0.5 mm)", "Distance of the doors from the ends, on the straight part of the sides");
  b.derive("windowZone", `bodyLength / 2 - ${doors ? "doorPlace - doorWidth - max(1 mm, 0.8 mm + printClearance)" : "2 mm - 0.3 * min(wallCorner, 4 mm)"}`, "Half the length that the windows share");
  b.derive("windowPitch", `min(windowWidth + 6 mm, (2 * windowZone - windowWidth - 1 mm) / ${Math.max(1, count - 1)})`, "Distance between windows");
  windows(b, count, hollow);
  if (doors) recesses(b);
  b.split("Colour line", LOWER, UPPER, "waist");
  joinHalves(b, hollow);

  roof(b, ROOF, ["-bodyLength / 2", "bodyLength / 2"], { corner: "cornerRadius", ends: "both" });
  roofRibs(b, UPPER, ROOF, ["wallCorner + 2 mm - wallEnd", "wallEnd - wallCorner - 2 mm"], { outside: "wallSide", wall: "wallThickness" });
  if (o["clerestory"]) raisedRoof(b, ROOF, ["-0.4 * bodyLength", "0.4 * bodyLength"], "height + clerestoryHeight", "clerestoryHeight");
  if (doors) makeDoors(b);

  b.derive("bodySocket", "min(dowelDepth, waist - deckHeight - 0.9 mm)", "Depth of the dowel sockets in the lower body, which can be low");
  dowelJoint(b, "Body front", CHASSIS, LOWER, ["bodyLength / 4", 0, "deckHeight"], "bodySocket");
  dowelJoint(b, "Body rear", CHASSIS, LOWER, ["-bodyLength / 4", 0, "deckHeight"], "bodySocket");
  b.part(LOWER, { slot: "body", role: "body", print: { at: [0, "chassisWidth / 4 + 1 mm", "deckHeight"], down: "-Z", note: "Stands on its floor, no supports." } });
  b.part(UPPER, { slot: "upper", role: "body", print: { at: [0, "wallSide - 0.7 mm", "waist"], down: "-Z", note: "Stands on its walls. The window tops are short bridges, no supports." } });
  b.part(ROOF, { slot: "roof", role: "body", print: { at: [0, 0, "eaves"], down: "-Z", note: "Lies on its flat underside, no supports." } });
  declareChassis(b, spec);
}

function windows(b: Builder, count: number, hollow: boolean): void {
  const outline = roundRect([`-${(count - 1) / 2} * windowPitch - windowWidth / 2`, `-${(count - 1) / 2} * windowPitch + windowWidth / 2`], ["windowSill", "windowTop"], "min(1.6 mm, 0.25 * min(windowWidth, windowHeight))");
  const names = hollow ? ["Window"] : ["Window left", "Window right"];
  if (hollow) b.prism("Window", { cut: LOWER }, { plane: "XZ", span: ["-bodyWidth", "bodyWidth"], ...outline });
  else {
    b.prism("Window left", { cut: LOWER }, { plane: "XZ", span: ["wallSide - 1 mm", "bodyWidth"], ...outline });
    b.prism("Window right", { cut: LOWER }, { plane: "XZ", span: ["-bodyWidth", "1 mm - wallSide"], ...outline });
  }
  if (count > 1) b.repeat("Windows", names, [1, 0, 0], count, "windowPitch");
  // One wide window in each end
  const y = "wallSide - max(wallCorner, wallThickness) - 1.6 mm - 0.12 * bodyWidth";
  if (b.v(y) < 2) return;
  const ends = roundRect([`-(${y})`, y], ["windowSill", "windowTop"], "min(1.6 mm, 0.25 * windowHeight)");
  if (hollow) b.prism("End windows", { cut: LOWER }, { plane: "YZ", span: ["-bodyLength", "bodyLength"], ...ends });
  else {
    b.prism("End window front", { cut: LOWER }, { plane: "YZ", span: ["wallEnd - 1 mm", "bodyLength"], ...ends });
    b.prism("End window rear", { cut: LOWER }, { plane: "YZ", span: ["-bodyLength", "1 mm - wallEnd"], ...ends });
  }
}

/** The upper walls line up with the lower ones: on a lip inside hollow walls, on dowels between solid blocks. */
function joinHalves(b: Builder, hollow: boolean): void {
  if (!hollow) {
    // Clear of the dowels below, which sit at a quarter of the length
    if (b.v("waist - deckHeight") >= 3.4 && b.v("eaves - waist") >= 3.4)
      for (const [end, sign] of [["front", ""], ["rear", "-"]] as const) dowelJoint(b, `Upper body ${end}`, LOWER, UPPER, [`${sign}bodyLength / 8`, 0, "waist"]);
    return;
  }
  const lip = "Lip";
  const [x, y] = ["wallEnd - wallThickness - printClearance", "wallSide - wallThickness - printClearance"];
  const corner = "max(0.6 mm, wallCorner - wallThickness - printClearance)";
  const [low, high] = ["min(floorTop, waist) - 1 mm", "waist + min(0.8 mm, 0.8 * (windowSill - waist))"];
  roundedBox(b, lip, [`-(${x})`, x], [`-(${y})`, y], [low, high], "Z", corner);
  const tool = "Lip space";
  const t = "1.2 mm";
  roundedBox(b, tool, [`${t} - (${x})`, `${x} - ${t}`], [`${t} - (${y})`, `${y} - ${t}`], ["min(floorTop, waist)", `${high} + 1 mm`], "Z", `max(0.6 mm, ${corner} - ${t})`);
  b.combine("Lip hollow", "cut", lip, [tool]);
  // A web joins the lip to the wall behind it, below the waist
  const web = "Lip web";
  if (b.v("waist - floorTop") >= 0.4) {
    roundedBox(b, web, ["wallThickness / 2 - wallEnd", "wallEnd - wallThickness / 2"], ["wallThickness / 2 - wallSide", "wallSide - wallThickness / 2"], ["min(floorTop, waist) - 1 mm", "waist"], "Z", "max(0.6 mm, wallCorner - wallThickness / 2)");
    const space = "Lip web space";
    roundedBox(b, space, [`${t} - (${x}) - 0.3 mm`, `${x} - ${t} + 0.3 mm`], [`${t} - (${y}) - 0.3 mm`, `${y} - ${t} + 0.3 mm`], ["min(floorTop, waist)", "waist + 1 mm"], "Z", `max(0.6 mm, ${corner} - ${t} + 0.3 mm)`);
    b.combine("Lip web hollow", "cut", web, [space]);
    b.combine("Lip web joined", "join", lip, [web]);
  }
  b.combine("Lip joined", "join", LOWER, [lip]);
}

const doorX: Span = ["bodyLength / 2 - doorPlace - doorWidth", "bodyLength / 2 - doorPlace"];
const doorZ: Span = ["deckHeight + 0.8 mm + printClearance", "min(eaves - 0.9 mm - printClearance, windowTop + 0.8 mm)"];

function recesses(b: Builder): void {
  b.derive("doorSink", "min(0.6 mm, wallThickness - 1.2 mm)", "How deep the doors are let into the walls");
  const gap = "printClearance";
  const x: Span = [`${doorX[0]} - ${gap}`, `${doorX[1]} + ${gap}`];
  const z: Span = [`${doorZ[0]} - ${gap}`, `${doorZ[1]} + min(${gap}, 0.3 mm)`];
  for (const [end, span] of [["front", x], ["rear", [`-(${x[1]})`, `-(${x[0]})`]]] as [string, Span][]) {
    b.box(`Door recess ${end} left`, { cut: LOWER }, span, ["wallSide - doorSink", "bodyWidth"], z);
    b.box(`Door recess ${end} right`, { cut: LOWER }, span, ["-bodyWidth", "doorSink - wallSide"], z);
  }
}

function makeDoors(b: Builder): void {
  const [first, ...others] = DOORS;
  roundedBox(b, first, doorX, ["wallSide - doorSink", "wallSide - doorSink + 1.3 mm"], doorZ, "Y", "min(0.8 mm, 0.12 * doorWidth)");
  const frame = "max(1.2 mm, min(1.6 mm, 0.2 * doorWidth))";
  const x: Span = [`${doorX[0]} + ${frame}`, `${doorX[1]} - ${frame}`];
  const y: Span = ["wallSide - doorSink + 0.8 mm", "bodyWidth"];
  b.prism("Door window", { cut: first }, { plane: "XZ", span: y, ...roundRect(x, ["windowSill + 0.3 mm", `${doorZ[1]} - ${frame}`], "min(0.8 mm, 0.12 * doorWidth)") });
  if (b.v("waist - deckHeight") >= 4.4) b.prism("Door panel", { cut: first }, { plane: "XZ", span: y, ...roundRect(x, [`${doorZ[0]} + 1.2 mm`, "waist - 0.6 mm"], "0.4 mm") });
  b.mirror("Right front door", [first], "XZ", [others[0]!]);
  b.mirror("Rear doors", [first, others[0]!], "YZ", [others[1]!, others[2]!]);
  b.part(first, { label: "Door", slot: "doors", role: "detail", copies: others, print: { at: [`(${doorX[0]} + ${doorX[1]}) / 2`, "wallSide - doorSink", `(${doorZ[0]} + ${doorZ[1]}) / 2`], down: "-Y", note: "Lies on its back, no supports. Glue it over the joint of the walls." } });
}
