/** Tank wagon: a round tank on saddles, with a filler dome, bands and ladders. */
import { BAND_WIDTH, MIN_WALL } from "../../shared/catalog.ts";
import type { TrainSpec } from "../../shared/spec.ts";
import type { Builder, Expr3 } from "../builder.ts";
import { drop, seat } from "../kit/bodywork.ts";
import { declareChassis } from "../kit/chassis.ts";
import { dowelJoint } from "../kit/hardware.ts";
import { CHASSIS } from "../kit/names.ts";

const [TANK, DOME] = ["Tank", "Filler dome"];
const HALVES = ["Middle band left", "Middle band right"] as const;

export function tanker(b: Builder, spec: TrainSpec): void {
  const bands = Number(spec.options["bands"]);
  b.derive("tankRadius", "tankDiameter / 2", "Radius of the tank");
  b.derive("tankAxis", "deckHeight - tankSink + tankRadius", "Tank centre above the groove floor");
  b.derive("tankTop", "tankAxis + tankRadius", "Top of the tank");
  b.derive("tankStraight", "tankLength / 2 - endBulge", "Half length of the tank without its rounded ends");

  // Tank, cut flat where it stands on the deck
  const [end, r] = ["tankLength / 2", "tankRadius"];
  if (b.v("endBulge") >= 0.1) {
    // The end is a cap of a sphere: this point lies on it, halfway up.
    b.derive("capRadius", "(tankRadius^2 + endBulge^2) / (2 * endBulge)", "Radius of the rounded tank ends");
    b.derive("capMiddle", "tankLength / 2 - capRadius + sqrt(capRadius^2 - (tankRadius / 2)^2)", "Where the rounded end is halfway up");
    b.revolve(TANK, { body: TANK }, {
      along: "X", at: ["0 mm", "0 mm", "tankAxis"],
      points: [[`-${end}`, "0 mm"], ["-tankStraight", r], ["tankStraight", r], [end, "0 mm"]],
      arcs: [{ from: 0, through: ["-capMiddle", "tankRadius / 2"] }, { from: 2, through: ["capMiddle", "tankRadius / 2"] }],
    });
  } else b.cylinder(TANK, { body: TANK }, { base: [`-${end}`, 0, "tankAxis"], axis: "X", r, h: "tankLength" });
  // Where the ends meet the shell at a clear angle, soften the edge.
  if (b.v("endBulge") < 0.6 * b.v(r)) b.round("Tank end edges", TANK, "min(1.5 mm, 0.12 * tankRadius)", [["tankStraight", 0, "tankTop"], ["-tankStraight", 0, "tankTop"]]);
  b.box("Tank foot", { cut: TANK }, ["-bodyLength", "bodyLength"], ["-bodyWidth", "bodyWidth"], ["tankAxis - tankRadius - 1 mm", "deckHeight"]);
  dowelJoint(b, "Tank", CHASSIS, TANK, [0, 0, "deckHeight"]);

  b.derive("domeFoot", `tankTop - ${drop(r, "domeDiameter / 2")} - 0.8 mm`, "Underside of the dome, let into the tank");
  const saddles = saddle(b);
  const ladders = spec.options["ladder"] ? ladder(b, bands % 2 === 1) : [];

  // Dome and bands. A middle band is interrupted by the dome, so it has two halves.
  b.derive("bandThickness", `${MIN_WALL} mm`, "Thickness of a band");
  b.derive("bandWidth", `${BAND_WIDTH} mm`, "Width of a band");
  const middleBand = bands % 2 === 1;
  const names: string[] = [];
  seat(b, "Dome", [TANK], [0, 0, "domeFoot"], "domeDiameter / 2", { axis: "tankAxis", radius: "tankRadius" });
  b.cylinder("Dome", { body: DOME }, { base: [0, 0, "domeFoot"], axis: "Z", r: "domeDiameter / 2", h: "height - domeFoot" });
  b.round("Dome crown", DOME, "min(0.3 * domeDiameter, 0.7 * (height - tankTop))", [["domeDiameter / 2", 0, "height"]]);
  if (middleBand) {
    band(b, HALVES[0], "0 mm");
    b.box("Half band side", { cut: HALVES[0] }, ["-bandWidth", "bandWidth"], ["-bodyWidth", "0 mm"], ["0 mm", "height + 10 mm"]);
    b.cylinder("Half band dome gap", { cut: HALVES[0] }, { base: [0, 0, "tankAxis"], axis: "Z", r: "domeDiameter / 2 + printClearance", h: "height" });
    b.mirror("Right half band", [HALVES[0]], "XZ", [HALVES[1]]);
  }
  const pairs = Math.floor(bands / 2);
  if (pairs > 0) {
    b.derive("bandFrom", `max(domeDiameter / 2 + printClearance, ${ladders.length ? "ladderWidth / 2" : "0 mm"}, ${middleBand ? "bandWidth / 2" : "0 mm"})`, "Bands start beside the dome and ladder");
    b.derive("bandGap", `(saddleInner - bandFrom - ${pairs} * bandWidth) / ${pairs + 1}`, "Space between the bands");
    for (let i = 0; i < pairs; i++)
      for (const [where, sign] of [["front", "1"], ["rear", "-1"]] as const) {
        const name = `Band ${where}${pairs > 1 ? ` ${i + 1}` : ""}`;
        band(b, name, `${sign} * (bandFrom + ${i + 1} * bandGap + ${i + 0.5} * bandWidth)`);
        names.push(name);
      }
  }

  b.part(TANK, { slot: "tank", role: "body", print: { at: ["ladderSafeX", 0, "deckHeight"], down: "-Z", supports: "small", note: "Lies on its flat underside. A wide flat (tank set deeper into the deck) needs fewer supports beside it." } });
  b.part(saddles[0], { label: "Saddle", slot: "saddles", role: "body", copies: [saddles[1]], print: { at: ["saddleX", 0, "deckHeight"], down: "-Z", note: "Stands on its flat underside, no supports." } });
  b.part(DOME, { slot: "bands", role: "detail", print: { at: [0, 0, "domeFoot"], down: "-Z", note: "Stands on its flat underside, no supports." } });
  if (middleBand)
    b.part(HALVES[0], {
      label: "Half band", slot: "bands", role: "detail", copies: [HALVES[1]],
      print: { at: ["bandWidth / 2", "tankRadius + printClearance + bandThickness / 2", "tankAxis"], down: "X", note: "Lies flat, no supports." },
    });
  if (names[0])
    b.part(names[0], {
      label: "Band", slot: "bands", role: "detail", copies: names.slice(1),
      print: { at: ["bandFrom + bandGap", 0, "tankTop + printClearance + bandThickness / 2"], down: "-X", note: "Lies flat. Slide the bands onto the tank before gluing it down." },
    });
  if (ladders[0] && ladders[1])
    b.part(ladders[0], { label: "Ladder", slot: "ladder", role: "detail", copies: [ladders[1]], print: { at: ["ladderWidth / 2 - 0.7 mm", "ladderOut", "(deckHeight + ladderTop) / 2"], down: "Y", note: "Lies on its outer face, no supports. Glue the ladders on last, when the tank with its bands is on the deck." } });
  declareChassis(b, spec);
}

/** A flat ring around the tank, open where the tank stands on the deck. */
function band(b: Builder, body: string, x: string): void {
  const from = `${x} - bandWidth / 2`;
  b.cylinder(`${body} ring`, { body }, { base: [from, 0, "tankAxis"], axis: "X", r: "tankRadius + printClearance + bandThickness", h: "bandWidth" });
  b.cylinder(`${body} opening`, { cut: body }, { base: [`${from} - 1 mm`, 0, "tankAxis"], axis: "X", r: "tankRadius + printClearance", h: "bandWidth + 2 mm" });
  b.box(`${body} foot`, { cut: body }, [`${from} - 1 mm`, `${from} + bandWidth + 1 mm`], ["-bodyWidth", "bodyWidth"], ["tankAxis - tankRadius - 5 mm", "deckHeight"]);
}

/** Two cradles. Each has a strap that fits a notch in the tank, which keeps the tank from sliding. */
function saddle(b: Builder): [string, string] {
  const [front, rear] = ["Saddle front", "Saddle rear"] as const;
  b.derive("saddleX", "tankStraight - saddleWidth / 2 - 1 mm", "Middle of a saddle");
  b.derive("saddleInner", "saddleX - saddleWidth / 2 - printClearance", "Inner side of a saddle");
  b.derive("ladderSafeX", "(dowelSocket / 2 + saddleInner) / 2", "A spot on the tank's underside clear of dowel and saddles");
  b.derive("strapTop", "deckHeight + 1.6 mm", "Top of the saddle's strap under the tank");
  b.derive("saddleFit", "tankRadius + printClearance", "Radius of the saddle's cradle");
  b.derive("saddleTop", "tankAxis - max(0.45 * (tankAxis - deckHeight), sqrt(max(0 mm * 1 mm, saddleFit^2 - (bodyWidth / 2 - 1.5 mm)^2)))", "Top of the saddle's horns");
  b.derive("saddleSide", "min(bodyWidth / 2 - 0.3 mm, sqrt(saddleFit^2 - (tankAxis - saddleTop)^2) + 2.4 mm)", "Outside of the saddle, from the middle");
  const x: [string, string] = ["saddleX - saddleWidth / 2", "saddleX + saddleWidth / 2"];
  b.box(front, { body: front }, x, ["-saddleSide", "saddleSide"], ["deckHeight", "saddleTop"]);
  b.round("Saddle edges", front, "min(edgeRadius, 0.8 mm)", ["", "-1 * "].map((sign): Expr3 => ["saddleX", `${sign}saddleSide`, "saddleTop"]));
  const tool = "Saddle cradle tool";
  b.cylinder(tool, { body: tool }, { base: [`${x[0]} - 1 mm`, 0, "tankAxis"], axis: "X", r: "saddleFit", h: "saddleWidth + 2 mm" });
  b.box("Saddle strap", { cut: tool }, ["-bodyLength", "bodyLength"], ["-bodyWidth", "bodyWidth"], ["tankAxis - 2 * tankRadius", "strapTop"]);
  b.combine("Saddle cradle", "cut", front, [tool]);
  b.mirror("Rear saddle", [front], "YZ", [rear]);
  // A flat end leaves no wall worth having outside the notch, so the notch then runs out of it.
  const out = b.v("endBulge") < 3 ? "bodyLength" : "saddleX + saddleWidth / 2 + printClearance";
  for (const [name, x] of [["front", ["saddleInner", out]], ["rear", [`-(${out})`, "-saddleInner"]]] as [string, [string, string]][])
    b.box(`Saddle notch ${name}`, { cut: TANK }, x, ["-bodyWidth", "bodyWidth"], ["deckHeight - 1 mm", "strapTop + printClearance"]);
  return [front, rear];
}

/** A ladder on each side, shaped to the tank behind it. */
function ladder(b: Builder, overBand: boolean): string[] {
  const [left, right] = ["Ladder left", "Ladder right"];
  b.derive("ladderWidth", "8 mm", "Width of a ladder");
  // It passes over a middle band, or lies close to the tank.
  b.derive("ladderBack", overBand ? "tankRadius + 2 * printClearance + 1.3 mm" : "tankRadius + max(printClearance, 0.1 mm)", "Radius of the hollow back of a ladder");
  b.derive("ladderOut", "ladderBack + 1.2 mm", "Outside of a ladder, from the middle");
  b.derive("ladderIn", "max(0.78 * tankRadius, sqrt(ladderBack^2 - (tankAxis - deckHeight)^2) + 0.4 mm)", "Inside of a ladder, from the middle. Its foot ends upright, not in a sharp edge");
  b.derive("ladderTop", "min(tankAxis + 0.6 * tankRadius, domeFoot - printClearance - 0.3 mm)", "Top of a ladder, below a wide dome");
  b.count("rungCount", "max(1, floor((ladderTop - deckHeight - 1.6 mm) / 3.6 mm))", "Openings between the rungs, a whole number");
  b.derive("rungPitch", "(ladderTop - deckHeight - 1.4 mm) / rungCount", "Distance between rungs");
  b.box(left, { body: left }, ["-ladderWidth / 2", "ladderWidth / 2"], ["ladderIn", "ladderOut"], ["deckHeight", "ladderTop"]);
  b.cylinder("Ladder back", { cut: left }, { base: ["-ladderWidth", 0, "tankAxis"], axis: "X", r: "ladderBack", h: "2 * ladderWidth" });
  b.box("Rung opening", { cut: left }, ["-ladderWidth / 2 + 1.6 mm", "ladderWidth / 2 - 1.6 mm"], ["0 mm", "ladderOut + 1 mm"], ["deckHeight + 1.4 mm", "deckHeight + rungPitch"]);
  b.repeat("Rung openings", ["Rung opening"], [0, 0, 1], "rungCount", "rungPitch");
  b.mirror("Right ladder", [left], "XZ", [right]);
  return [left, right];
}
