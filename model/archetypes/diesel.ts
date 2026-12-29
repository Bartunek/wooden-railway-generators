/** Diesel locomotive: a cab with a nose and a raked windscreen, one or two of them, and an engine body with walkways, grilles and roof fans. */
import type { TrainSpec } from "../../shared/spec.ts";
import type { Builder, Expr3, Span } from "../builder.ts";
import { drop, roof, roofParams } from "../kit/bodywork.ts";
import { CABIN_WALL, cabinParams, cabinRibs, cabinWalls, cabWindow, frontAt, hollowCabin, LEAST_STRIPE_HALF, lamps, stripePrint, stripes, windscreens, type CabinShape } from "../kit/cabin.ts";
import { declareChassis } from "../kit/chassis.ts";
import { dowelJoint } from "../kit/hardware.ts";
import { CHASSIS } from "../kit/names.ts";

const [BODY, CAB, ROOF, CAB_ROOF, WINDOWS] = ["Engine body", "Cab", "Engine roof", "Cab roof", "Windows"];
/** Shorter noses are left out. */
const LEAST_NOSE = 1.5;

export function diesel(b: Builder, spec: TrainSpec): void {
  const o = spec.options;
  const double = Boolean(o["doubleCab"]);
  roofParams(b);
  cabinParams(b, true);
  b.derive("cabSide", "bodyWidth / 2 - 1 mm", "Outside of the cab walls, under the roof's overhang");
  b.derive("cabFront", "bodyLength / 2 - 1 mm - noseLength", "Front of the cab, behind the nose");
  b.derive("cabRear", "bodyLength / 2 - noseLength - cabLength", "Rear of the cab, where the engine body starts");
  b.derive("noseTop", "deckHeight + noseHeight", "Top of the nose, where the windscreen starts");
  b.derive("cabCorner", `min(max(0 mm, cornerRadius - 1 mm), 3 mm, 0.45 * (cabLength - 1 mm - (eaves - min(noseTop, eaves)) * rakeRun))`, "Rounding of the cab's front corners");
  const shape: CabinShape = { body: CAB, x: ["cabRear", "cabFront"], side: "cabSide", corner: "cabCorner", raked: "front", belt: "noseTop", squareRear: true };

  // Cab and nose
  cabinWalls(b, shape);
  const nose = b.v("noseLength") >= LEAST_NOSE;
  if (nose) {
    b.derive("noseEnd", "bodyLength / 2 - 1 mm", "Front of the nose");
    b.derive("noseCorner", "max(0 mm, cornerRadius - 1 mm)", "Rounding of the nose's corners");
    b.derive("noseSide", "cabSide - 0.6 mm", "Outside of the nose, from the middle");
    const tool = "Nose";
    b.box(tool, { body: tool }, ["cabFront - min(4 mm, 0.3 * cabLength)", "noseEnd"], ["-noseSide", "noseSide"], ["deckHeight", "noseTop"]);
    b.round("Nose corners", tool, "min(noseCorner, noseLength + min(3 mm, 0.2 * cabLength))", ["noseSide", "-noseSide"].map((y): Expr3 => ["noseEnd", y, "(deckHeight + noseTop) / 2"]));
    b.round("Nose edge", tool, "min(max(edgeRadius, 0.6 * edgeRadius + 1 mm), 0.3 * noseHeight, 0.6 * noseLength)", [["noseEnd", 0, "noseTop"]]);
    b.combine("Nose joined", "join", CAB, [tool]);
  }
  hollowCabin(b, shape, WINDOWS);
  b.derive("screenSill", "max(noseTop + 0.8 mm, windowSill)", "Lower edge of the windscreen");
  windscreens(b, "Windscreen", shape, { panes: 2, ends: "front", sill: "screenSill", top: "eaves - 1.3 mm" });
  cabWindow(b, "Cab window", shape, "cabRear + 2.4 mm", `${CABIN_WALL} + 1 mm`);

  b.derive("cabRoofFront", `${frontAt(shape, "eaves")} + 0.9 mm`, "Front of the cab roof");
  roof(b, CAB_ROOF, ["cabRear", "cabRoofFront"], { corner: "min(cabCorner, 0.45 * (cabRoofFront - cabRear))", ends: "front" });
  cabinRibs(b, shape, CAB_ROOF);

  // Lamps on the nose, or on the cab without one
  b.derive("lampRadius", "min(2.2 mm, 0.26 * noseHeight, 0.5 * noseHeight - 0.8 mm - printClearance)", "Radius of the headlamps");
  b.derive("lampFace", nose ? "noseEnd" : "cabFront", "Front face that carries the lamps");
  b.derive("lampY", nose ? "min(0.6 * noseSide, noseSide - max(noseCorner, 1 mm) - lampRadius)" : "min(0.6 * cabSide, cabSide - cabCorner - lampRadius - 0.6 mm)", "Distance of the headlamps from the middle");
  const lampZ = "deckHeight + 0.5 * noseHeight";
  const lampNames = b.v("lampRadius") >= 1.1 && b.v("lampY - lampRadius") >= 1 ? ["Headlamp left", "Headlamp right"] : [];
  // A thin nose has the space inside right behind it, so the lamps are thin as well.
  lamps(b, lampNames, CAB, { y: "lampY", z: lampZ, r: "lampRadius", back: "lampFace - 0.8 mm", tip: "lampFace + 0.8 mm" });

  const stripeZ: Span = ["deckHeight + 0.5 * min(noseHeight, windowSill - deckHeight) - stripeHalf", "deckHeight + 0.5 * min(noseHeight, windowSill - deckHeight) + stripeHalf"];
  b.derive("stripeHalf", "min(1.4 mm, 0.5 * min(noseHeight, windowSill - deckHeight) - 0.8 mm - printClearance)", "Half the height of the stripe");
  const stripe = Boolean(o["stripe"]) && b.v("stripeHalf") >= LEAST_STRIPE_HALF;
  const cabStripe = { side: "cabSide", x: ["cabRear + 1.4 mm + printClearance", "cabFront - cabCorner - 1.4 mm - printClearance"] as Span, z: stripeZ };
  if (stripe) stripes(b, ["Cab stripe left", "Cab stripe right"], CAB, cabStripe);

  // The second cab is the same, turned round
  const own = [CAB, WINDOWS, CAB_ROOF, ...lampNames, ...(stripe ? ["Cab stripe left", "Cab stripe right"] : [])];
  const second = (name: string) => `${name} rear`;
  if (double) b.mirror("Rear cab", own, "YZ", own.map(second));
  const copies = (...names: string[]) => [...names.slice(1), ...(double ? names.map(second) : [])];

  engine(b, spec, double, stripe, stripeZ);

  b.derive("coreMiddle", "(cabRear + cabFront) / 2", "Middle of the windows block at the deck");
  dowelJoint(b, "Cab", CHASSIS, WINDOWS, ["coreMiddle", 0, "deckHeight"]);
  if (double) dowelJoint(b, "Rear cab", CHASSIS, second(WINDOWS), ["-coreMiddle", 0, "deckHeight"]);

  b.part(CAB, { slot: "cab", role: "body", copies: copies(CAB), print: { at: ["cabRear + 1.2 mm", 0, "deckHeight"], down: "-Z", note: "Stands on its walls. The window tops are short bridges, no supports." } });
  b.part(WINDOWS, { slot: "windows", role: "body", copies: copies(WINDOWS), print: { at: ["coreMiddle", "chassisWidth / 4 + 1 mm", "deckHeight"], down: "-Z", note: "Stands on its flat underside. Push it into the cab from below." } });
  b.part(CAB_ROOF, { slot: "roof", role: "body", copies: copies(CAB_ROOF), print: { at: ["(cabRear + cabRoofFront) / 2", 0, "eaves"], down: "-Z", note: "Lies on its flat underside, no supports." } });
  if (lampNames[0]) b.part(lampNames[0], { label: "Headlamp", slot: "trim", role: "detail", copies: copies(...lampNames), print: { at: ["lampFace - 0.8 mm", "lampY", lampZ], down: "-X", note: "Stands on its back, no supports." } });
  if (stripe) b.part("Cab stripe left", { label: "Cab stripe", slot: "trim", role: "detail", copies: copies("Cab stripe left", "Cab stripe right"), print: stripePrint(cabStripe) });
  declareChassis(b, spec);
}

function engine(b: Builder, spec: TrainSpec, double: boolean, striped: boolean, stripeZ: Span): void {
  const o = spec.options;
  b.derive("engineRear", double ? "-cabRear" : "1 mm - bodyLength / 2", "Rear of the engine body");
  b.derive("engineLength", "cabRear - engineRear", "Length of the engine body");
  b.derive("engineSide", "bodyWidth / 2 - 1 mm - bodyInset", "Outside of the engine body, from the middle");
  b.derive("engineRoofSide", "engineSide + 0.8 mm", "Edge of the engine roof, from the middle");
  b.derive("engineRise", "roofRadius - sqrt(roofRadius^2 - engineRoofSide^2)", "How much higher the middle of the engine roof is than its edges");
  b.derive("engineEaves", "height - engineRise - 2 mm", "Underside of the engine roof");
  b.derive("engineCorner", double ? "0 mm" : "min(max(0 mm, cornerRadius - 1 mm), 0.6 * engineSide, 0.5 * engineLength)", "Rounding of the engine body's rear corners");
  const middle = "(cabRear + engineRear) / 2";
  b.box(BODY, { body: BODY }, ["engineRear", "cabRear"], ["-engineSide", "engineSide"], ["deckHeight", "engineEaves"]);
  b.round("Engine body corners", BODY, "engineCorner", ["engineSide", "-engineSide"].map((y): Expr3 => ["engineRear", y, "(deckHeight + engineEaves) / 2"]));

  const rear = double ? "engineRear" : "engineRear - 0.8 mm";
  roof(b, ROOF, [rear, "cabRear"], { corner: "engineCorner", ends: double ? "none" : "rear", narrow: { side: "engineRoofSide", rise: "engineRise", underside: "engineEaves" }, round: "engineRoofRound" });

  const stripe = { side: "engineSide", x: ["engineRear + engineCorner + 1.4 mm + printClearance", "cabRear - 1.4 mm - printClearance"] as Span, z: stripeZ };
  if (striped && b.v(stripe.x[1]) - b.v(stripe.x[0]) >= 3) {
    stripes(b, ["Stripe left", "Stripe right"], BODY, stripe);
    b.part("Stripe left", { label: "Engine stripe", slot: "trim", role: "detail", copies: ["Stripe right"], print: stripePrint(stripe) });
  }
  const grilles = Number(o["grilles"]);
  if (grilles > 0) {
    // Each grille is a stack of up to three louvres
    const [low, high] = [`${stripeZ[1]} + 1.4 mm`, "engineEaves - 1.4 mm"];
    b.derive("grillePitch", `(engineLength - engineCorner - 1.6 mm) / ${grilles}`, "Distance between the grilles");
    b.derive("grilleGap", "max(0.12 * grillePitch, 0.6 mm)", "Half the bar between two grilles");
    const louvres = Math.max(1, Math.min(3, Math.floor(b.v(`(${high}) - (${low})`) / 2.1)));
    b.derive("louvrePitch", `((${high}) - (${low})) / ${louvres}`, "Distance between the louvres of a grille");
    const x: Span = ["cabRear - 0.8 mm - grillePitch + grilleGap", "cabRear - 0.8 mm - grilleGap"];
    const features: string[] = [];
    for (let i = 0; i < louvres; i++)
      for (const [side, y] of [["left", ["engineSide - 0.8 mm", "bodyWidth"]], ["right", ["-bodyWidth", "0.8 mm - engineSide"]]] as [string, Span][]) {
        const name = `Louvre ${i + 1} ${side}`;
        b.box(name, { cut: BODY }, x, y, [`${low} + ${i} * louvrePitch + 0.2 * louvrePitch`, `${low} + ${i} * louvrePitch + 0.8 * louvrePitch`]);
        features.push(name);
      }
    if (grilles > 1) b.repeat("Grilles", features, [-1, 0, 0], grilles, "grillePitch");
  }
  const fans = Number(o["roofFans"]);
  if (fans > 0) {
    b.derive("fanPitch", `(engineLength - 1 mm) / ${fans}`, "Distance between the roof fans");
    b.derive("fanRadius", "min(5.5 mm, 0.6 * engineSide, 0.42 * fanPitch, 0.5 * (fanPitch - 1.2 mm) - printClearance)", "Radius of a roof fan");
    b.derive("fanBlade", "max(1.2 mm, 0.2 * fanRadius)", "Width of a fan's blades");
    b.derive("fanFoot", `height - ${drop("roofRadius", "fanRadius + printClearance")} - 0.6 mm`, "Underside of the fans, let into the roof");
    const names = Array.from({ length: fans }, (_, i) => `Roof fan ${i + 1}`);
    names.forEach((name, i) => {
      const x = `cabRear - 0.5 mm - ${i + 0.5} * fanPitch`;
      b.cylinder(`${name} seat`, { cut: ROOF }, { base: [x, 0, "fanFoot"], axis: "Z", r: "fanRadius + printClearance", h: "40 mm" });
      b.cylinder(name, { body: name }, { base: [x, 0, "fanFoot"], axis: "Z", r: "fanRadius", h: "height + fanHeight - fanFoot" });
      b.round(`${name} edge`, name, "min(0.5 mm, 0.4 * fanHeight)", [[`${x} + fanRadius`, 0, "height + fanHeight"]]);
      // A round opening with a hub and a cross of blades
      b.cylinder(`${name} opening`, { cut: name }, { base: [x, 0, "height + 0.3 * fanHeight"], axis: "Z", r: "min(0.74 * fanRadius, fanRadius - 1.25 mm)", h: "fanHeight" });
      const top = "height + 0.8 * fanHeight";
      b.cylinder(`${name} hub`, { join: name }, { base: [x, 0, "fanFoot + 0.3 mm"], axis: "Z", r: "0.24 * fanRadius", h: `${top} - fanFoot - 0.3 mm` });
      b.box(`${name} blade along`, { join: name }, [`${x} - 0.85 * fanRadius`, `${x} + 0.85 * fanRadius`], ["-fanBlade / 2", "fanBlade / 2"], ["fanFoot + 0.4 mm", `${top} - 0.1 * fanHeight`]);
      b.box(`${name} blade across`, { join: name }, [`${x} - fanBlade / 2`, `${x} + fanBlade / 2`], ["-0.85 * fanRadius", "0.85 * fanRadius"], ["fanFoot + 0.4 mm", `${top} - 0.1 * fanHeight`]);
    });
    b.part(names[0]!, { label: "Roof fan", slot: "trim", role: "detail", copies: names.slice(1), print: { at: ["cabRear - 0.5 mm - 0.5 * fanPitch", 0, "fanFoot"], down: "-Z", note: "Stands on its flat underside, no supports." } });
  }

  if (b.v("engineLength") >= 16) {
    b.derive("engineDowelReach", "engineLength / 2 - 4.5 mm", "Distance of the engine body's dowels from its middle");
    dowelJoint(b, "Engine front", CHASSIS, BODY, [`${middle} + engineDowelReach`, 0, "deckHeight"]);
    dowelJoint(b, "Engine rear", CHASSIS, BODY, [`${middle} - engineDowelReach`, 0, "deckHeight"]);
  } else dowelJoint(b, "Engine", CHASSIS, BODY, [middle, 0, "deckHeight"]);
  b.part(BODY, { slot: "body", role: "body", print: { at: [middle, "chassisWidth / 4 + 1 mm", "deckHeight"], down: "-Z", note: "Stands on its flat underside, no supports." } });
  b.part(ROOF, { slot: "roof", role: "body", print: { at: [middle, 0, "engineEaves"], down: "-Z", note: "Lies on its flat underside, no supports." } });
}
