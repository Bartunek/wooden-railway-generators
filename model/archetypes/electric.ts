/** Electric locomotive: a box body with sloping ends, headlamps and pantographs. */
import type { TrainSpec } from "../../shared/spec.ts";
import type { Builder, Expr } from "../builder.ts";
import { drop, roof, roofParams, roundRect } from "../kit/bodywork.ts";
import { LEAN_START, cabinParams, cabinRibs, cabinWalls, cabWindow, coreDowels, endLamps, frontAt, hollowCabin, sideWindows, STRIPE_Z, stripePrint, stripes, windscreens, type CabinShape } from "../kit/cabin.ts";
import { declareChassis } from "../kit/chassis.ts";

const [BODY, ROOF, WINDOWS] = ["Body", "Roof", "Windows"];

export function electric(b: Builder, spec: TrainSpec): void {
  const o = spec.options;
  roofParams(b);
  cabinParams(b, true);
  b.derive("bodyEnd", "bodyLength / 2 - 1 mm", "End of the body at the deck, from the middle");
  b.derive("bodySide", "bodyWidth / 2 - 1 mm", "Outside of the walls, under the roof's overhang");
  b.derive("beltLine", LEAN_START, "Where the ends start to lean back");
  b.derive("bodyCorner", "max(0 mm, cornerRadius - 1 mm)", "Rounding of the body corners");
  const shape: CabinShape = { body: BODY, x: ["-bodyEnd", "bodyEnd"], side: "bodySide", corner: "bodyCorner", raked: "both", belt: "beltLine", squareRear: false };

  cabinWalls(b, shape);
  hollowCabin(b, shape, WINDOWS);
  b.derive("cabZone", "bodyLength / 2 - (height - deckHeight) * rakeRun - 12 mm", "Half the length between the cabs");
  sideWindows(b, "Side windows", BODY, ["-cabZone", "cabZone"], Number(o["windowCount"]));
  cabWindow(b, "Cab window", shape, "cabZone + 2.6 mm", "cabinWall + 1.4 mm + 0.3 * bodyCorner");
  windscreens(b, "Windscreen", shape, { panes: 2, ends: "both" });

  b.derive("roofEnd", `${frontAt(shape, "eaves")} + 0.9 mm`, "End of the roof, from the middle");
  roof(b, ROOF, ["-roofEnd", "roofEnd"], { corner: "bodyCorner", ends: "both" });
  cabinRibs(b, shape, ROOF);
  coreDowels(b, "Body", WINDOWS, "0 mm", "bodyLength / 2");

  const lampNames = endLamps(b, shape);
  const stripe = { side: "bodySide", x: ["-bodyEnd + bodyCorner + 2 mm", "bodyEnd - bodyCorner - 2 mm"] as [string, string], z: STRIPE_Z };
  if (o["stripe"]) stripes(b, ["Stripe left", "Stripe right"], BODY, stripe);
  const pantographs = Number(o["pantographs"]);
  if (pantographs > 0) pantograph(b, pantographs, o["pantographState"] === "raised");

  b.part(BODY, { slot: "body", role: "body", print: { at: ["0 mm", "bodySide - 1.2 mm", "deckHeight"], down: "-Z", note: "Stands on its walls. The window tops are short bridges, no supports." } });
  b.part(WINDOWS, { slot: "windows", role: "body", print: { at: [0, "chassisWidth / 4 + 1 mm", "deckHeight"], down: "-Z", note: "Stands on its flat underside. Push it into the body from below." } });
  b.part(ROOF, { slot: "roof", role: "body", print: { at: [0, 0, "eaves"], down: "-Z", note: "Lies on its flat underside, no supports." } });
  if (lampNames[0]) b.part(lampNames[0], { label: "Headlamp", slot: "trim", role: "detail", copies: lampNames.slice(1), print: { at: ["bodyEnd - 0.9 mm", "lampY", "lampZ"], down: "-X", note: "Stands on its back, no supports." } });
  if (o["stripe"]) b.part("Stripe left", { label: "Stripe", slot: "trim", role: "detail", copies: ["Stripe right"], print: stripePrint(stripe) });
  declareChassis(b, spec);
}

function pantograph(b: Builder, count: number, raised: boolean): void {
  const names = ["Pantograph front", "Pantograph rear"].slice(0, count);
  const name = names[0]!;
  b.derive("pantographX", "max(5.6 mm, 0.55 * roofEnd)", "Position of the pantograph, from the middle");
  b.derive("pantographFoot", `height - ${drop("roofRadius", "2.8 mm + printClearance")} - 0.8 mm`, "Underside of the pantograph, let into the roof");
  const x = (e: string): string => `pantographX + (${e})`;
  const foot = (gap: string) => roundRect([x(`-4.5 mm - ${gap}`), x(`4.5 mm + ${gap}`)], [`-2.8 mm - ${gap}`, `2.8 mm + ${gap}`], `0.8 mm + ${gap}`);
  b.prism("Pantograph seat", { cut: ROOF }, { plane: "XY", span: ["pantographFoot", "height + 1 mm"], ...foot("printClearance") });
  if (count > 1) b.prism("Pantograph seat rear", { cut: ROOF }, { plane: "XY", span: ["pantographFoot", "height + 1 mm"], ...mirrored(foot("printClearance")) });
  b.derive("pantographTop", raised ? "height + pantographHeight" : "height + 2.5 mm", "Top of the contact bar");
  b.derive("barThickness", "1.4 mm", "Thickness of the contact bar");
  b.prism(name, { body: name }, { plane: "XY", span: ["pantographFoot", raised ? "height + 0.9 mm" : "height + 0.7 mm"], ...foot("0 mm") });
  if (raised) {
    // A diamond of two pairs of arms, seen from the side
    b.derive("armFoot", "height + 0.6 mm", "Lower end of the arms");
    b.derive("armRise", "pantographTop - 0.8 mm - armFoot", "Height of the arms");
    b.derive("armKnee", "1.2 mm + min(4.4 mm, 0.5 * armRise)", "How far the knees stand out");
    const knee = "armFoot + 0.5 * armRise";
    const top = "armFoot + armRise";
    b.prism("Pantograph arms", { join: name }, {
      plane: "XZ", span: ["-1.6 mm", "1.6 mm"],
      points: [[x("-1.2 mm"), "armFoot"], [x("1.2 mm"), "armFoot"], [x("armKnee"), knee], [x("1 mm"), top], [x("-1 mm"), top], [x("-armKnee"), knee]],
    });
    if (b.v("armRise") >= 4)
      b.prism("Pantograph opening", { cut: name }, { plane: "XZ", span: ["-3 mm", "3 mm"], points: [[x("0 mm"), "armFoot + 0.24 * armRise"], [x("armKnee - 1.7 mm"), knee], [x("0 mm"), "armFoot + 0.76 * armRise"], [x("1.7 mm - armKnee"), knee]] });
  } else b.box("Pantograph arms", { join: name }, [x("-3.6 mm"), x("3.6 mm")], ["-1.4 mm", "1.4 mm"], ["height + 0.4 mm", "pantographTop - 0.6 mm"]);
  const bar = "Contact bar";
  b.prism(bar, { body: bar }, { plane: "XY", span: ["pantographTop - barThickness", "pantographTop"], ...roundRect([x("-1.4 mm"), x("1.4 mm")], ["-pantographWidth / 2", "pantographWidth / 2"], "1.2 mm") });
  b.combine("Contact bar joined", "join", name, [bar]);
  if (names[1]) b.mirror("Rear pantographs", [name], "YZ", [names[1]]);
  b.part(name, {
    label: "Pantograph", slot: "pantograph", role: "detail", copies: names.slice(1),
    print: { at: [x("0 mm"), 0, "pantographTop"], down: "Z", supports: "small", note: "Print upside down, on the contact bar." },
  });
}

/** The same outline on the other side of the middle. */
function mirrored(o: ReturnType<typeof roundRect>): ReturnType<typeof roundRect> {
  const flip = ([u, v]: [Expr, Expr]): [Expr, Expr] => [`-1 * (${u})`, v];
  return { points: o.points.map(flip), arcs: o.arcs.map((a) => ({ from: a.from, through: flip(a.through) })) };
}
