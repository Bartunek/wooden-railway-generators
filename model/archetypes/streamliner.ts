/** Streamliner: a round-shouldered body between a smooth nose with a wrap-around windscreen and a tapered tail. */
import type { TrainSpec } from "../../shared/spec.ts";
import type { Arc, Builder, Expr, Section, Span } from "../builder.ts";
import { drop, roofRibs } from "../kit/bodywork.ts";
import { CABIN_WALL, CORE_ENDS, CORE_TOP, cabinParams, cabinWalls, coreDowels, hollowCabin, LEAST_STRIPE_HALF, lamps, sideWindows, STRIPE_HALF, STRIPE_Z, stripePrint, stripes, type CabinShape } from "../kit/cabin.ts";
import { declareChassis } from "../kit/chassis.ts";
import { dowelJoint } from "../kit/hardware.ts";
import { CHASSIS } from "../kit/names.ts";

const [BODY, ROOF, NOSE, TAIL, WINDOWS, SCREEN, FIN] = ["Body", "Roof", "Nose", "Tail", "Windows", "Windscreen", "Roof fin"];
/** Shorter tails are left out. */
const LEAST_TAIL = 2;

/** Names of the parameters that describe one cross-section. */
interface Shape {
  side: string;
  top: string;
  radius: string;
  shoulder: string;
}

export function streamliner(b: Builder, spec: TrainSpec): void {
  const o = spec.options;
  const main: Shape = { side: "bodySide", top: "height", radius: "roofRadius", shoulder: "shoulder" };
  b.derive("bodySide", "bodyWidth / 2 - 0.6 mm", "Outside of the body, from the middle. The stripes stand out from it");
  b.derive("shoulder", "min(4 mm, 0.25 * bodySide)", "Rounding between the sides and the roof arch");
  b.derive("bodyEnd", "bodyLength / 2 - 1 mm", "Tip of the nose and end of the tail, from the middle");
  b.derive("noseRear", "bodyEnd - noseLength", "Where the nose starts");
  const tail = b.v("tailLength") >= LEAST_TAIL;
  b.derive("tailFront", tail ? "tailLength - bodyEnd" : "-bodyEnd", "Where the tail starts");
  sectionParams(b, "main", main);
  b.derive("eaves", "mainArch - 1 mm", "Seam between the walls and the rounded roof");
  cabinParams(b, false);

  // Straight middle part
  const walls: CabinShape = { body: BODY, x: ["tailFront", "noseRear"], side: "bodySide", corner: "0 mm", raked: "none", belt: "deckHeight", squareRear: true };
  cabinWalls(b, walls);
  hollowCabin(b, walls, WINDOWS);
  const post = `${CABIN_WALL} + 0.8 mm`;
  sideWindows(b, "Side windows", BODY, [`tailFront + ${post}`, `noseRear - (${post})`], Number(o["windowCount"]));
  const middle = "(tailFront + noseRear) / 2";
  b.prism(ROOF, { body: ROOF }, { plane: "YZ", span: ["tailFront", "noseRear"], ...outline("main", main, "eaves") });
  // The ribs stand on the windows block, further in than the walls, so that the roof keeps thick edges.
  roofRibs(b, WINDOWS, ROOF, ["tailFront + 3.5 mm", "noseRear - 3.5 mm"], { outside: "bodySide - cabinWall - coreGap", wall: "1.6 mm", top: CORE_TOP, over: "cabinWall + coreGap" });
  if (b.v("noseRear - tailFront") >= 19) coreDowels(b, "Body", WINDOWS, middle, `min(0.55 * (noseRear - tailFront), noseRear - tailFront - ${CORE_ENDS})`);
  else if (b.v(`noseRear - tailFront - ${CORE_ENDS}`) >= 0) dowelJoint(b, "Body", CHASSIS, WINDOWS, [middle, 0, "deckHeight"]);
  b.derive("stripeHalf", STRIPE_HALF, "Half the height of the stripes");
  const striped = Boolean(o["stripe"]) && b.v("stripeHalf") >= LEAST_STRIPE_HALF;
  const stripe = { side: "bodySide", x: ["tailFront + 1.4 mm + printClearance", "noseRear - 1.4 mm - printClearance"] as Span, z: STRIPE_Z };
  if (striped) {
    stripes(b, ["Stripe left", "Stripe right"], BODY, stripe);
    b.part("Stripe left", { label: "Stripe", slot: "trim", role: "detail", copies: ["Stripe right"], print: stripePrint(stripe) });
  }

  nose(b, main);
  if (tail) makeTail(b, main, o["tailStyle"] === "round");
  if (b.v("finHeight") > 0) fin(b);

  b.part(BODY, { slot: "body", role: "body", print: { at: [middle, "bodySide - 1.2 mm", "deckHeight"], down: "-Z", note: "Stands on its walls. The window tops are short bridges, no supports." } });
  b.part(WINDOWS, { slot: "windows", role: "body", print: { at: [middle, "chassisWidth / 4 + 1 mm", "deckHeight"], down: "-Z", note: "Stands on its flat underside. Push it into the body from below." } });
  b.part(ROOF, { slot: "roof", role: "body", print: { at: [middle, 0, "eaves"], down: "-Z", note: "Lies on its flat underside, no supports." } });
  declareChassis(b, spec);
}

/** Works out where the round shoulders of a cross-section meet its sides and its roof arch. Each pair of curves is tangent. */
function sectionParams(b: Builder, key: string, s: Shape): void {
  b.derive(`${key}Arch`, `${s.top} - ${s.radius} + sqrt((${s.radius} - ${s.shoulder})^2 - (${s.side} - ${s.shoulder})^2)`, "Where the round shoulders start, above the groove floor");
  b.count(`${key}Out`, `(${s.side} - ${s.shoulder}) / (${s.radius} - ${s.shoulder})`, "Direction in which the shoulder meets the roof arch, sideways");
  b.count(`${key}Up`, `sqrt(1 - ${key}Out^2)`, "The same, upwards");
}

/** The cross-section from `low` upwards: flat sides, round shoulders and an arched top, all in one smooth line. */
function outline(key: string, s: Shape, low: string): { points: [Expr, Expr][]; arcs: Arc[] } {
  const at = (out: string, up: string): [string, string] => [`${s.side} - ${s.shoulder} + ${s.shoulder} * ${out}`, `${key}Arch + ${s.shoulder} * ${up}`];
  const flip = ([y, z]: [string, string]): [string, string] => [`-(${y})`, z];
  const top = at(`${key}Out`, `${key}Up`);
  // Halfway round the shoulder
  const half = at(`sqrt((1 + ${key}Out) / 2)`, `sqrt((1 - ${key}Out) / 2)`);
  return {
    points: [[`-(${s.side})`, low], [s.side, low], [s.side, `${key}Arch`], top, flip(top), [`-(${s.side})`, `${key}Arch`]],
    arcs: [{ from: 2, through: half }, { from: 3, through: ["0 mm", s.top] }, { from: 4, through: flip(half) }],
  };
}

/**
 * Cross-sections of a taper, from the middle part to the tip. Each spot has a share of the length, the width left there,
 * the share of the drop reached there, and how much of the height above the deck is left after that.
 */
type Spot = [along: number, width: number, fall: number, left: number];
function taper(b: Builder, key: string, main: Shape, o: { from: string; along: string; drop: string; spots: Spot[] }): { sections: Section[]; tip: Shape } {
  const sections: Section[] = [{ x: o.from, ...outline("main", main, "deckHeight") }];
  let tip = main;
  o.spots.forEach(([along, width, fall, left], i) => {
    const name = `${key}${i + 1}`;
    const what = `of cross-section ${i + 1} of the ${key}`;
    const s: Shape = { side: `${name}Side`, top: `${name}Top`, radius: `${name}Radius`, shoulder: `${name}Shoulder` };
    b.derive(s.side, `${width} * bodySide`, `Half the width ${what}`);
    b.derive(s.top, `deckHeight + ${left} * (height - deckHeight - ${fall} * ${o.drop})`, `Top ${what}`);
    const tall = `(${s.top} - deckHeight)`;
    b.derive(s.shoulder, `min(shoulder, 0.36 * ${tall}, 0.4 * ${s.side})`, `Rounding of the shoulders ${what}`);
    // Never so round that the sides vanish
    b.derive(s.radius, `max(roofRadius * ${s.side} / bodySide, ${s.side}^2 / (0.5 * ${tall}))`, `Radius of the arch ${what}`);
    sectionParams(b, name, s);
    sections.push({ x: `${o.from} + ${along} * (${o.along})`, ...outline(name, s, "deckHeight") });
    tip = s;
  });
  return { sections, tip };
}

function nose(b: Builder, main: Shape): void {
  b.derive("noseDrop", "noseLength * tan(noseAngle)", "How far the nose slopes down before its tip rounds off");
  // A hair of room for glue. Smooth surfaces that start on the same curve also take very long to compare.
  b.derive("glueGap", "0.05 mm", "Room between the nose or tail and the body");
  const { sections: skin, tip } = taper(b, "nose", main, { from: "(noseRear + glueGap)", along: "(noseLength - glueGap)", drop: "noseDrop", spots: [[0.45, 0.96, 0.3, 1], [0.8, 0.84, 0.74, 1], [0.94, 0.71, 0.96, 0.9], [1, 0.55, 1, 0.73]] });
  b.loft(NOSE, { body: NOSE }, skin);

  // The windscreen is cut from the same skin, so that it lies flush in the nose
  b.derive("screenRear", "noseRear + max(1.3 mm + printClearance, 0.1 * noseLength)", "Rear edge of the windscreen");
  b.derive("screenFront", "noseRear + 0.56 * noseLength", "Front edge of the windscreen at its top");
  b.derive("screenTop", "height - 0.42 * noseDrop", "Height of the nose at that edge");
  b.derive("screenFoot", "min(screenTop - 1.6 mm, nose1Arch - 0.5 mm, max(windowSill, deckHeight + 3.6 mm, screenTop - (screenFront - screenRear) + 2.5 mm))", "Lower edge of the windscreen");
  // Its lower edge lies on the upright part of the sides: on the round shoulders both edges would be sharp.
  const screen = b.v("screenFront - screenRear - screenTop + screenFoot") >= 1.4 && b.v("screenFront - screenRear") >= 4.1 && b.v("screenFoot - deckHeight") >= 3;
  if (screen) {
    b.loft(SCREEN, { body: SCREEN }, skin);
    // The front leans forwards at 45 degrees: the nose is printed on its rear end, and its seat then needs no supports.
    const wedge = (gap: string): { plane: "XZ"; span: Span; points: [Expr, Expr][] } => {
      const [rear, low, high] = [`screenRear - ${gap}`, `screenFoot - ${gap}`, "height + 5 mm"];
      const front = (z: string) => `screenFront - screenTop + (${z}) + 1.4142136 * ${gap}`;
      return { plane: "XZ", span: ["-bodyWidth", "bodyWidth"], points: [[rear, low], [front(low), low], [front(high), high], [rear, high]] };
    };
    b.prism("Windscreen shape", { intersect: SCREEN }, wedge("0 mm"));
    b.prism("Windscreen seat", { cut: NOSE }, wedge("printClearance"));
    b.part(SCREEN, { slot: "windows", role: "body", print: { at: ["screenRear + 0.8 mm", 0, "screenFoot"], down: "-Z", note: "Stands on its flat underside, no supports." } });
  }
  b.derive("lampRadius", `min(2 mm, 0.23 * (${tip.top} - deckHeight), (${tip.top} - deckHeight) / 2 - 1.2 mm - printClearance)`, "Radius of the headlamps");
  if (b.v("lampRadius") >= 1.05) {
    const at = { y: `${tip.side} - 0.9 mm - lampRadius - printClearance`, z: `deckHeight + 0.5 * (${tip.top} - deckHeight)`, r: "lampRadius", back: "bodyEnd - 0.05 * noseLength - 1.6 mm", tip: "bodyEnd + 0.2 mm" };
    lamps(b, ["Headlamp left", "Headlamp right"], NOSE, at);
    b.part("Headlamp left", { label: "Headlamp", slot: "trim", role: "detail", copies: ["Headlamp right"], print: { at: [at.back, at.y, at.z], down: "-X", note: "Stands on its back, no supports." } });
  }
  dowelJoint(b, NOSE, CHASSIS, NOSE, ["noseRear + max(2.6 mm + dowelSocket / 2 - 1.3 mm, 0.3 * noseLength)", 0, "deckHeight"]);
  b.part(NOSE, { slot: "nose", role: "body", print: { at: ["noseRear + glueGap", 0, "deckHeight + 0.4 * (screenFoot - deckHeight)"], down: "-X", note: "Stands on its flat rear end, tip up, no supports: the seat of the windscreen overhangs by 45 degrees." } });
}

function makeTail(b: Builder, main: Shape, round: boolean): void {
  b.derive("tailDrop", round ? "min(0.8 * tailLength, 0.5 * (height - deckHeight))" : "min(0.3 * tailLength, 0.2 * (height - deckHeight))", "How far the tail slopes down");
  const spots: Spot[] = round ? [[0.45, 0.965, 0.3, 1], [0.8, 0.88, 0.76, 1], [0.94, 0.78, 0.96, 0.94], [1, 0.66, 1, 0.8]] : [[0.5, 0.985, 0.4, 1], [1, 0.93, 1, 1]];
  const { sections, tip } = taper(b, "tail", main, { from: "(tailFront - glueGap)", along: "(glueGap - tailLength)", drop: "tailDrop", spots });
  b.loft(TAIL, { body: TAIL }, sections);
  if (!round) b.round("Tail end", TAIL, `min(1 mm, 0.2 * tailLength, 0.4 * ${tip.shoulder})`, [["-bodyEnd", 0, tip.top]]);
  if (b.v("tailLength") >= 5) dowelJoint(b, TAIL, CHASSIS, TAIL, ["tailFront - 2.6 mm", 0, "deckHeight"]);
  b.part(TAIL, { slot: "body", role: "body", print: { at: ["tailFront - glueGap", 0, "deckHeight + 0.5 * (height - deckHeight)"], down: "X", note: "Stands on its flat front end, no supports." } });
}

/** A low fin along the roof, cut from one flat shape. */
function fin(b: Builder): void {
  b.derive("finHalf", "1.2 mm", "Half the thickness of the roof fin");
  b.derive("finFoot", `height - ${drop("roofRadius", "finHalf + printClearance")} - 1 mm`, "Underside of the roof fin, let into the roof");
  const [rear, front] = ["tailFront + 1.5 mm + max(0 mm, printClearance - 0.2 mm)", "noseRear - 1.5 mm - max(0 mm, printClearance - 0.2 mm)"];
  const g = "printClearance";
  b.box("Fin slot", { cut: ROOF }, [`${rear} - ${g}`, `${front} + ${g}`], [`-finHalf - ${g}`, `finHalf + ${g}`], ["finFoot", "height + 1 mm"]);
  const lean = "min(1.6 * finHeight, 0.35 * (noseRear - tailFront - 3 mm))";
  b.prism(FIN, { body: FIN }, { plane: "XZ", span: ["-finHalf", "finHalf"], points: [[rear, "finFoot"], [front, "finFoot"], [front, "height"], [`${front} - ${lean}`, "height + finHeight"], [`${rear} + 0.3 * ${lean}`, "height + finHeight"], [rear, "height"]] });
  b.part(FIN, { slot: "trim", role: "detail", print: { at: ["(tailFront + noseRear) / 2", "-finHalf", "height"], down: "-Y", note: "Lies on its side, no supports." } });
}
