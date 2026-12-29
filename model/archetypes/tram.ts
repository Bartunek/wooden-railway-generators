/** Tram: two-coloured body with big windows and doors at both ends, a roof lantern and a current pickup. */
import type { TrainSpec } from "../../shared/spec.ts";
import type { Builder, Expr, Expr3, Span } from "../builder.ts";
import { drop, raisedRoof, roof, roofParams, roundRect } from "../kit/bodywork.ts";
import { CABIN_WALL, leanStart, cabinParams, cabinRibs, cabinWalls, coreDowels, frontAt, hollowCabin, lamps, sideWindows, windscreens, type CabinShape } from "../kit/cabin.ts";
import { declareChassis } from "../kit/chassis.ts";

const [LOWER, UPPER, ROOF, WINDOWS, PICKUP] = ["Lower body", "Upper body", "Roof", "Windows", "Current pickup"];

export function tram(b: Builder, spec: TrainSpec): void {
  const o = spec.options;
  roofParams(b);
  cabinParams(b, true);
  b.derive("bodyEnd", "bodyLength / 2 - 1 mm", "End of the body at the deck, from the middle");
  b.derive("bodySide", "bodyWidth / 2 - 1 mm", "Outside of the walls, under the roof's overhang");
  b.derive("bodyCorner", "max(0 mm, cornerRadius - 1 mm)", "Rounding of the body corners");
  const lean = leanStart(b, "bodyCorner", "1.2 mm");
  b.derive("leanFrom", lean, "Where the ends start to lean back");
  // Under the windows, or halfway up them where so little wall is left that both parts would be thin rings
  const low = b.v("windowSill - deckHeight") < 2.5;
  b.derive("beltLine", low ? "(windowSill + windowTop) / 2" : "windowSill - 1.2 mm", "Where the two colours meet");
  const shape: CabinShape = { body: LOWER, x: ["-bodyEnd", "bodyEnd"], side: "bodySide", corner: "bodyCorner", raked: "both", belt: "leanFrom", foot: lean !== "deckHeight", squareRear: false };

  cabinWalls(b, shape);
  hollowCabin(b, shape, WINDOWS);
  b.derive("sideEnd", `${frontAt(shape, "windowTop")} - ${CABIN_WALL} - 1 mm - 0.3 * bodyCorner`, "End of the flat part of the sides, from the middle");
  const doors = Boolean(o["doors"]);
  b.derive("windowZone", doors ? "sideEnd - doorWidth - 1.6 mm" : "sideEnd", "Half the length that the side windows share");
  sideWindows(b, "Side windows", LOWER, ["-windowZone", "windowZone"], Number(o["windowCount"]));
  if (doors) doorways(b);
  windscreens(b, "Windscreen", shape, { panes: 1, ends: "both" });
  b.derive("lampRadius", "min(2.4 mm, 0.5 * (min(leanFrom, beltLine, windowSill) - deckHeight) - 0.8 mm - printClearance)", "Radius of the headlamps");
  const lamp = b.v("lampRadius") >= 1.1;
  if (lamp) {
    b.cylinder("Rear headlamp socket", { cut: LOWER }, { base: ["-bodyEnd - 2 mm", 0, "(deckHeight + beltLine) / 2"], axis: "X", r: "lampRadius + printClearance", h: "2.8 mm" });
    lamps(b, ["Headlamp front"], LOWER, { y: 0, z: "(deckHeight + beltLine) / 2", r: "lampRadius", back: "bodyEnd - 0.8 mm", tip: "bodyEnd + 0.8 mm" });
    b.mirror("Rear headlamp", ["Headlamp front"], "YZ", ["Headlamp rear"]);
  }
  b.split("Colour line", LOWER, UPPER, "beltLine");

  b.derive("roofEnd", `${frontAt(shape, "eaves")} + 0.9 mm`, "End of the roof, from the middle");
  roof(b, ROOF, ["-roofEnd", "roofEnd"], { corner: "bodyCorner", ends: "both" });
  cabinRibs(b, { ...shape, body: UPPER }, ROOF);
  b.derive("roofTop", o["lantern"] ? "height + lanternHeight" : "height", "Top of the roof");
  if (o["lantern"]) raisedRoof(b, ROOF, ["-0.72 * roofEnd", "0.72 * roofEnd"], "roofTop", "lanternHeight");
  coreDowels(b, "Body", WINDOWS, "0 mm", "bodyLength / 2");
  if (o["pickup"] !== "none") pickup(b, o["pickup"] === "bow", Boolean(o["lantern"]));

  // Halfway up the windows only posts are left. A spot in the wall of a rounded corner is always there.
  const into = "(bodyCorner - 0.7071 * (bodyCorner - 1 mm))";
  const corner: Expr3 = [`${frontAt(shape, "beltLine")} - ${into} * rakeInset`, `bodySide - ${into}`, "beltLine"];
  b.part(LOWER, { slot: "body", role: "body", print: { at: [0, "bodySide - 1.2 mm", "deckHeight"], down: "-Z", note: "Stands on its walls, no supports." } });
  b.part(UPPER, { slot: "upper", role: "body", print: { at: low ? corner : [0, "bodySide - 1.2 mm", "beltLine"], down: "-Z", note: "Stands on its walls. The window tops are short bridges, no supports." } });
  b.part(WINDOWS, { slot: "windows", role: "body", print: { at: [0, "chassisWidth / 4 + 1 mm", "deckHeight"], down: "-Z", note: "Stands on its flat underside. It lines up the lower and upper body." } });
  b.part(ROOF, { slot: "roof", role: "body", print: { at: [0, 0, "eaves"], down: "-Z", note: "Lies on its flat underside, no supports." } });
  if (lamp) b.part("Headlamp front", { label: "Headlamp", slot: "pickup", role: "detail", copies: ["Headlamp rear"], print: { at: ["bodyEnd - 0.8 mm", 0, "(deckHeight + beltLine) / 2"], down: "-X", note: "Stands on its back, no supports." } });
  declareChassis(b, spec);
}

/** Doors: a shallow frame over the whole height of the side, with a tall window above and a panel below. */
function doorways(b: Builder): void {
  const from = "sideEnd - doorWidth";
  const each = (name: string, inset: string, z: Span, depth: Expr, radius: string) => {
    for (const [end, sign] of [["front", ""], ["rear", "-1 * "]] as const) {
      const x: Span = [`(${from}) + (${inset})`, `sideEnd - (${inset})`];
      const outline = roundRect(sign ? [`-(${x[1]})`, `-(${x[0]})`] : x, z, radius);
      if (depth === 0) b.prism(`${name} ${end}`, { cut: LOWER }, { plane: "XZ", span: ["-bodyWidth", "bodyWidth"], ...outline });
      else
        for (const [side, span] of [["left", [`bodySide - (${depth})`, "bodyWidth"]], ["right", ["-bodyWidth", `(${depth}) - bodySide`]]] as [string, Span][])
          b.prism(`${name} ${end} ${side}`, { cut: LOWER }, { plane: "XZ", span, ...outline });
    }
  };
  each("Door", "0 mm", ["deckHeight + 0.9 mm", "min(windowTop + 0.9 mm, eaves - 1 mm)"], "0.5 mm", "0.8 mm");
  each("Door window", "min(1.6 mm, 0.2 * doorWidth)", ["windowSill", "windowTop - 0.4 mm"], 0, "min(1.2 mm, 0.12 * doorWidth)");
  if (b.v("min(beltLine, windowSill) - deckHeight") >= 4) each("Door panel", "min(1.6 mm, 0.2 * doorWidth)", ["deckHeight + 1.7 mm", "beltLine - 0.8 mm"], "0.8 mm", "0.5 mm");
}

/** A bow or a pole, cut from one flat shape, that stands in a slot in the roof. */
function pickup(b: Builder, bow: boolean, lantern: boolean): void {
  b.derive("pickupThickness", "2.6 mm", "Thickness of the current pickup");
  b.derive("pickupTop", "roofTop + pickupHeight", "Top of the current pickup");
  const across = bow ? "5 mm" : "pickupThickness / 2";
  b.derive("pickupFoot", lantern ? "roofTop - 1.2 mm" : `roofTop - ${drop("roofRadius", `${across} + printClearance`)} - 0.8 mm`, "Underside of the current pickup, let into the roof");
  const g = "printClearance";
  const half = "pickupThickness / 2";
  if (bow) {
    b.box("Pickup slot", { cut: ROOF }, [`-${half} - ${g}`, `${half} + ${g}`], [`-5 mm - ${g}`, `5 mm + ${g}`], ["pickupFoot", "roofTop + 1 mm"]);
    const shoulder = "pickupTop - min(1.4 mm, 0.4 * pickupHeight)";
    b.prism(PICKUP, { body: PICKUP }, {
      plane: "YZ", span: [`-${half}`, half],
      points: [["-5 mm", "pickupFoot"], ["5 mm", "pickupFoot"], ["5 mm", "roofTop"], ["8 mm", shoulder], ["6.6 mm", "pickupTop"], ["-6.6 mm", "pickupTop"], ["-8 mm", shoulder], ["-5 mm", "roofTop"]],
    });
    // The opening leaves a frame
    if (b.v("pickupHeight") >= 3) b.prism("Pickup opening", { cut: PICKUP }, { plane: "YZ", span: ["-3 mm", "3 mm"], points: [["-3 mm", "roofTop + 0.5 mm"], ["3 mm", "roofTop + 0.5 mm"], ["5 mm", "pickupTop - 1.5 mm"], ["-5 mm", "pickupTop - 1.5 mm"]] });
    b.part(PICKUP, { slot: "pickup", role: "detail", print: { at: [`-${half}`, 0, "(pickupFoot + roofTop) / 2"], down: "-X", note: "Lies flat, no supports." } });
    return;
  }
  b.box("Pickup slot", { cut: ROOF }, [`-4 mm - ${g}`, `4 mm + ${g}`], [`-${half} - ${g}`, `${half} + ${g}`], ["pickupFoot", "roofTop + 1 mm"]);
  const step = "roofTop + min(1 mm, 0.4 * pickupHeight)";
  // The pole ends inside a round head: a bare end would be a sharp edge
  b.derive("headRadius", "min(1.5 mm, 0.45 * pickupHeight)", "Radius of the pole's round head");
  const head = "pickupTop - headRadius";
  b.derive("poleLean", `max(0.8 mm, ${head} - (${step}))`, "How far the pole leans to the rear: 45 degrees");
  // The pole is 2.2 mm across: 1.556 mm to each side measured level, and 0.778 mm each way at its square end
  const [level, square] = ["1.556 mm", "0.778 mm"];
  b.prism(PICKUP, { body: PICKUP }, {
    plane: "XZ", span: [`-${half}`, half],
    points: [["-4 mm", "pickupFoot"], ["4 mm", "pickupFoot"], ["4 mm", step], [`0.6 mm + ${level}`, step], [`0.6 mm - poleLean + ${square}`, `${step} + poleLean + ${square}`], [`0.6 mm - poleLean - ${square}`, `${step} + poleLean - ${square}`], [`0.6 mm - ${level}`, step], ["-4 mm", step]],
  });
  const knob = "Pickup head";
  b.cylinder(knob, { body: knob }, { base: ["0.6 mm - poleLean", `-${half}`, head], axis: "Y", r: "headRadius", h: "pickupThickness" });
  b.round("Pickup head edges", knob, "min(0.5 mm, 0.35 * headRadius)", [["0.6 mm - poleLean", `-${half}`, "pickupTop"], ["0.6 mm - poleLean", half, "pickupTop"]]);
  b.combine("Pickup head joined", "join", PICKUP, [knob]);
  b.part(PICKUP, { slot: "pickup", role: "detail", print: { at: [0, `-${half}`, "(pickupFoot + roofTop) / 2"], down: "-Y", note: "Lies on its side, no supports." } });
}
