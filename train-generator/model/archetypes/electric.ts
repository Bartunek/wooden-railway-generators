/** Electric locomotive: a box body with sloping ends, headlamps and pantographs. */
import { FOLDED_PANTOGRAPH_HEIGHT } from "../../shared/catalog.ts";
import type { TrainSpec } from "../../shared/spec.ts";
import type { Builder, Expr, Span } from "../builder.ts";
import { drop, roof, roofParams, roundRect } from "../kit/bodywork.ts";
import { leanStart, cabinParams, cabinRibs, cabinWalls, cabWindow, coreDowels, endLamps, frontAt, hollowCabin, LEAST_STRIPE_HALF, sideWindows, STRIPE_HALF, STRIPE_Z, stripePrint, stripes, windscreens, type CabinShape } from "../kit/cabin.ts";
import { declareChassis } from "../kit/chassis.ts";

const [BODY, ROOF, WINDOWS] = ["Body", "Roof", "Windows"];

export function electric(b: Builder, spec: TrainSpec): void {
  const o = spec.options;
  roofParams(b);
  cabinParams(b, true);
  b.derive("bodyEnd", "bodyLength / 2 - 1 mm", "End of the body at the deck, from the middle");
  b.derive("bodySide", "bodyWidth / 2 - 1 mm", "Outside of the walls, under the roof's overhang");
  b.derive("bodyCorner", "max(0 mm, cornerRadius - 1 mm)", "Rounding of the body corners");
  const lean = leanStart(b, "bodyCorner");
  b.derive("beltLine", lean, "Where the ends start to lean back");
  const shape: CabinShape = { body: BODY, x: ["-bodyEnd", "bodyEnd"], side: "bodySide", corner: "bodyCorner", raked: "both", belt: "beltLine", foot: lean !== "deckHeight", squareRear: false };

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
  b.derive("stripeHalf", STRIPE_HALF, "Half the height of the stripes");
  const striped = Boolean(o["stripe"]) && b.v("stripeHalf") >= LEAST_STRIPE_HALF;
  const stripe = { side: "bodySide", x: ["-bodyEnd + bodyCorner + 2 mm", "bodyEnd - bodyCorner - 2 mm"] as [string, string], z: STRIPE_Z };
  if (striped) stripes(b, ["Stripe left", "Stripe right"], BODY, stripe);
  const pantographs = Number(o["pantographs"]);
  if (pantographs > 0) (o["pantographState"] === "raised" ? raisedPantographs : foldedPantographs)(b, pantographs);

  b.part(BODY, { slot: "body", role: "body", print: { at: ["0 mm", "bodySide - 1.2 mm", "deckHeight"], down: "-Z", note: "Stands on its walls. The window tops are short bridges, no supports." } });
  b.part(WINDOWS, { slot: "windows", role: "body", print: { at: [0, "chassisWidth / 4 + 1 mm", "deckHeight"], down: "-Z", note: "Stands on its flat underside. Push it into the body from below." } });
  b.part(ROOF, { slot: "roof", role: "body", print: { at: [0, 0, "eaves"], down: "-Z", note: "Lies on its flat underside, no supports." } });
  if (lampNames[0]) b.part(lampNames[0], { label: "Headlamp", slot: "trim", role: "detail", copies: lampNames.slice(1), print: { at: ["bodyEnd - 0.8 mm", "lampY", "lampZ"], down: "-X", note: "Stands on its back, no supports." } });
  if (striped) b.part("Stripe left", { label: "Stripe", slot: "trim", role: "detail", copies: ["Stripe right"], print: stripePrint(stripe) });
  declareChassis(b, spec);
}

const BAR = "1.4 mm";
const x = (e: string): string => `pantographX + (${e})`;

/** A slot in the roof for each pantograph, which then stands on a flat floor. */
function seats(b: Builder, count: number, outline: ReturnType<typeof roundRect>): string[] {
  const names = ["Pantograph front", "Pantograph rear"].slice(0, count);
  names.forEach((name, i) => b.prism(`${name} seat`, { cut: ROOF }, { plane: "XY", span: ["pantographFoot", "height + 1 mm"], ...(i === 0 ? outline : mirrored(outline)) }));
  return names;
}

function declarePantographs(b: Builder, names: string[], printX: string, note: string): void {
  if (names[1]) b.mirror("Rear pantographs", [names[0]!], "YZ", [names[1]]);
  b.part(names[0]!, { label: "Pantograph", slot: "pantograph", role: "detail", copies: names.slice(1), print: { at: [printX, 0, "pantographTop"], down: "Z", supports: "small", note } });
}

/** A diamond of arms on a foot, seen from the side, with a contact bar on top. */
function raisedPantographs(b: Builder, count: number): void {
  b.derive("pantographX", "max(5.6 mm, 0.55 * roofEnd)", "Position of the pantograph, from the middle");
  b.derive("pantographFoot", `height - ${drop("roofRadius", "2.8 mm + printClearance")} - 0.8 mm`, "Underside of the pantograph, let into the roof");
  b.derive("pantographTop", "height + pantographHeight", "Top of the contact bar");
  const foot = (gap: string) => roundRect([x(`-4.5 mm - ${gap}`), x(`4.5 mm + ${gap}`)], [`-2.8 mm - ${gap}`, `2.8 mm + ${gap}`], `0.8 mm + ${gap}`);
  const names = seats(b, count, foot("printClearance"));
  const name = names[0]!;
  b.prism(name, { body: name }, { plane: "XY", span: ["pantographFoot", "height + 0.9 mm"], ...foot("0 mm") });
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
  contactBar(b, name, "Contact bar", "0 mm", "1.4 mm");
  declarePantographs(b, names, x("0 mm"), "Print upside down, on the contact bar.");
}

/** Lies flat on the roof: a frame with crossed arms inside, and a contact bar across it. */
function foldedPantographs(b: Builder, count: number): void {
  b.derive("pantographX", "0.5 * roofEnd", "Position of the pantograph, from the middle");
  b.derive("frameLong", "min(11 mm, 0.5 * roofEnd - 1.2 mm - printClearance)", "Half the length of the folded frame");
  b.derive("frameWide", "min(6 mm, 0.36 * pantographWidth)", "Half the width of the folded frame");
  b.derive("frameBar", "max(1.25 mm, min(1.7 mm, 0.45 * frameWide))", "Width of the frame's bars");
  b.derive("pantographFoot", `height - ${drop("roofRadius", "frameWide + printClearance")} - 0.6 mm`, "Underside of the pantograph, let into the roof");
  b.derive("pantographTop", `height + ${FOLDED_PANTOGRAPH_HEIGHT} mm`, "Top of the contact bar");
  const outline = (grow: string) => roundRect([x(`-frameLong - ${grow}`), x(`frameLong + ${grow}`)], [`-frameWide - ${grow}`, `frameWide + ${grow}`], `max(0.6 mm, frameBar + ${grow})`);
  const names = seats(b, count, outline("printClearance"));
  const name = names[0]!;
  const z: Span = ["pantographFoot", "height + 1.3 mm"];
  b.prism(name, { body: name }, { plane: "XY", span: z, ...outline("0 mm") });
  // Four openings between the frame and the crossed arms, or a single one where the arms would be thin
  const [l, w] = ["(frameLong - frameBar)", "(frameWide - frameBar)"];
  b.derive("armAlong", `0.65 mm * sqrt(${l}^2 + ${w}^2) / ${w}`, "Half the width of the crossed arms, measured along the frame: they are 1.3 mm across");
  b.derive("armAcross", `0.65 mm * sqrt(${l}^2 + ${w}^2) / ${l}`, "The same, measured across the frame");
  const cut = ["height - 5 mm", "height + 5 mm"] as Span;
  if (b.v(`${w} - armAcross`) >= 1.2 && b.v(`${l} - armAlong`) >= 1.2) {
    for (const [where, sign] of [["front", ""], ["rear", "-1 * "]] as const)
      b.prism(`Frame opening ${where}`, { cut: name }, { plane: "XY", span: cut, points: [[x(`${sign}${l}`), `armAcross - ${w}`], [x(`${sign}${l}`), `${w} - armAcross`], [x(`${sign}armAlong`), "0 mm"]] });
    for (const [where, sign] of [["left", ""], ["right", "-1 * "]] as const)
      b.prism(`Frame opening ${where}`, { cut: name }, { plane: "XY", span: cut, points: [[x(`armAlong - ${l}`), `${sign}${w}`], [x(`${l} - armAlong`), `${sign}${w}`], [x("0 mm"), `${sign}armAcross`]] });
  } else b.prism("Frame opening", { cut: name }, { plane: "XY", span: cut, ...roundRect([x(`-${l}`), x(l)], [`-${w}`, w], `min(0.6 mm, 0.4 * ${w})`) });
  // Over the crossing, so that the arms show on both sides of it
  contactBar(b, name, "Contact bar", "0 mm", "1.3 mm");
  declarePantographs(b, names, x("0 mm"), "Print upside down, on the contact bar.");
}

/** A bar across the roof with round ends and soft edges. */
function contactBar(b: Builder, pantograph: string, name: string, at: string, half: string): void {
  b.prism(name, { body: name }, { plane: "XY", span: [`pantographTop - ${BAR}`, "pantographTop"], ...roundRect([x(`${at} - ${half}`), x(`${at} + ${half}`)], ["-pantographWidth / 2", "pantographWidth / 2"], `0.85 * (${half})`) });
  b.combine(`${name} joined`, "join", pantograph, [name]);
}

/** The same outline on the other side of the middle. */
function mirrored(o: ReturnType<typeof roundRect>): ReturnType<typeof roundRect> {
  const flip = ([u, v]: [Expr, Expr]): [Expr, Expr] => [`-1 * (${u})`, v];
  return { points: o.points.map(flip), arcs: o.arcs.map((a) => ({ from: a.from, through: flip(a.through) })) };
}
