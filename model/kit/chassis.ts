/** The chassis with its axle bores and couplers. It is the same for every vehicle, so the fit to bought parts lives here. */
import { KEEL_EXTRA, MAGNET_COVER, PLUG_SLOT, WHEEL_ROOM } from "../../shared/catalog.ts";
import type { TrainSpec } from "../../shared/spec.ts";
import type { Axis, Builder, Expr, Expr3, Span } from "../builder.ts";
import { countersink, screw, step } from "./hardware.ts";
import { AXLES, CHASSIS, COUPLER_SCREWS, MAGNET_PLUGS, MAGNETS, PLUG_PINS } from "./names.ts";

const ENDS = [
  { end: "front", sign: "1", out: "X", into: "-X" },
  { end: "rear", sign: "-1", out: "-X", into: "X" },
] as const satisfies { end: string; sign: string; out: Axis; into: Axis }[];

export function chassisParams(b: Builder, spec: TrainSpec): void {
  b.derive("wheelArch", `axleHeight + ${WHEEL_ROOM} mm`, "Radius of the wheel arches: room around the wheels");
  b.derive("frameUnderside", "0.85 * wheelDiameter", "Underside of the frame beside the wheels");
  b.derive("deckEdge", `min(edgeRadius, 0.8 * (deckHeight - wheelDiameter - ${WHEEL_ROOM} mm))`, "Rounding of the deck's top edge");
  b.derive("blockInset", "cornerRadius - sqrt(cornerRadius^2 - max(0 mm, chassisWidth / 2 - bodyWidth / 2 + cornerRadius)^2) + 1 mm", "How far the undercarriage ends inside the deck");
  if (spec.options.coupler === "none") return;
  b.derive("magnetPocket", "magnetDiameter + magnetClearance", "Diameter of the magnet pocket");
  b.derive("housing", "magnetPocket / 2 + couplerWall", "Radius of the coupler as asked for");
  // A round housing that just touches a flat face would leave an edge no mesh can close.
  b.derive("couplerRadius", "housing + if(lt(min(abs(couplerHeight - housing - underbodyHeight), abs(couplerHeight + housing - frameUnderside)), 0.02 mm), 0.04 mm, 0 mm)", "Radius of the coupler, a hair larger where it would just touch a flat face");
  b.derive("couplerRound", "min(1 mm, 0.75 * couplerWall)", "Rounding of the coupler's front edge");
  b.derive("couplerFace", "bodyLength / 2 + couplerProtrusion", "Magnet face, from the middle of the vehicle");
  if (spec.options.coupler === "magnet-screw") {
    b.derive("screwReach", "min(12 mm, couplerProtrusion + 5 mm)", "Longest screw that stays clear of the axle");
    b.derive("screwLength", "if(ge(screwReach, 12 mm), 12 mm, if(ge(screwReach, 10 mm), 10 mm, 8 mm))", "Length of the bought magnet screw");
  } else {
    b.derive("magnetCover", `${MAGNET_COVER} mm`, "Closed wall in front of the magnet, which cannot leave that way");
    b.derive("plugSlot", `max(magnetThickness + ${PLUG_SLOT.play} mm, ${PLUG_SLOT.least} mm + 2 * printClearance)`, "Length of the slot behind the magnet: the magnet goes in there from below, then the plug");
    b.derive("keelSide", `couplerRadius + ${KEEL_EXTRA} mm`, "Outside of the coupler's square lower part around the plug");
    b.derive("plugPin", "1.75 mm", "Pin through the plug: a piece of filament");
  }
}

export function chassis(b: Builder, spec: TrainSpec): void {
  const [halfL, halfW] = ["bodyLength / 2", "bodyWidth / 2"];
  const bought = spec.options.assembly === "bought-wheels";

  // Frame with wheel arches
  b.box("Frame", { body: CHASSIS }, [`-${halfL}`, halfL], [`-${halfW}`, halfW], ["frameUnderside", "deckHeight"]);
  const corners = (z: string): Expr3[] => [[halfL, halfW, z], [halfL, `-${halfW}`, z], [`-${halfL}`, halfW, z], [`-${halfL}`, `-${halfW}`, z]];
  b.round("Frame corners", CHASSIS, "cornerRadius", corners("(frameUnderside + deckHeight) / 2"));
  const rim = (z: string): Expr3[] => (b.v("cornerRadius") >= 0.1 ? [[halfL, 0, z]] : [[halfL, 0, z], [`-${halfL}`, 0, z], [0, halfW, z], [0, `-${halfW}`, z]]);
  b.round("Deck edge", CHASSIS, "deckEdge", rim("deckHeight"));
  b.round("Frame underside edge", CHASSIS, "min(edgeRadius, 1 mm)", rim("frameUnderside"));
  for (const { end, sign } of ENDS)
    b.cylinder(`Wheel arch ${end}`, { cut: CHASSIS }, { base: [`${sign} * wheelbase / 2`, `-${halfW} - 1 mm`, "axleHeight"], axis: "Y", r: "wheelArch", h: "bodyWidth + 2 mm" });

  // Undercarriage between the wheels
  const block = "Undercarriage";
  b.box(block, { body: block }, [`-${halfL} + blockInset`, `${halfL} - blockInset`], ["-chassisWidth / 2", "chassisWidth / 2"], ["underbodyHeight", "deckHeight - 0.6 mm"]);
  b.round("Undercarriage corners", block, "1.5 mm", [1, -1].flatMap((sx) => [1, -1].map((sy): Expr3 => [`${sx} * (${halfL} - blockInset)`, `${sy} * chassisWidth / 2`, "(underbodyHeight + deckHeight) / 2"])));
  if (!bought) b.round("Undercarriage edge", block, "min(edgeRadius, 0.8 mm)", [[0, "chassisWidth / 2", "underbodyHeight"]]);
  b.combine("Undercarriage joined", "join", CHASSIS, [block]);

  for (const { end, sign } of ENDS)
    b.cylinder(`Axle bore ${end}`, { cut: CHASSIS }, { base: [`${sign} * wheelbase / 2`, "-chassisWidth / 2 - 1 mm", "axleHeight"], axis: "Y", r: "axleBore / 2", h: "chassisWidth + 2 mm" });
  if (bought) keepers(b);
  if (spec.options.coupler !== "none") for (const side of ENDS) coupler(b, spec, side);
}

/** Bought wheel sets come assembled: they drop into slots from below, and screwed-on keepers close the slots. */
function keepers(b: Builder): void {
  b.derive("keeperTop", "axleHeight - axleBore / 2", "Top of the axle keepers, just under the axles");
  b.derive("keeperMargin", "axleBore / 2 + 2 mm", "Length of a keeper beyond its axle");
  const single = b.v("wheelbase") < 50;
  const pieces = single
    ? [{ body: "Axle keeper", from: "-wheelbase / 2 - keeperMargin", to: "wheelbase / 2 + keeperMargin", screwX: "0 mm" }]
    : ENDS.map(({ end, sign }) => {
        const [outer, inner] = [`wheelbase / 2 + keeperMargin`, `wheelbase / 2 - axleBore / 2 - 9 mm`];
        return { body: `Axle keeper ${end}`, from: sign === "1" ? inner : `-(${outer})`, to: sign === "1" ? outer : `-(${inner})`, screwX: `${sign} * (wheelbase / 2 - axleBore / 2 - 5 mm)` };
      });
  for (const { end, sign } of ENDS)
    b.box(`Axle slot ${end}`, { cut: CHASSIS }, [`${sign} * wheelbase / 2 - axleBore / 2`, `${sign} * wheelbase / 2 + axleBore / 2`], ["-chassisWidth / 2 - 1 mm", "chassisWidth / 2 + 1 mm"], ["keeperTop - 0.5 mm", "axleHeight"]);
  for (const { body, from, to, screwX } of pieces) {
    const bolt = body.replace("Axle keeper", "Keeper screw");
    b.box(`${body} recess`, { cut: CHASSIS }, [from, to], ["-chassisWidth / 2 - 1 mm", "chassisWidth / 2 + 1 mm"], ["underbodyHeight - 1 mm", "keeperTop"]);
    b.cylinder(`${body} pilot`, { cut: CHASSIS }, { base: [screwX, 0, "keeperTop - 0.5 mm"], axis: "Z", r: "screwPilot / 2", h: "underbodyHeight + 9 mm - keeperTop" });
    b.box(body, { body }, [`${from} + printClearance`, `${to} - printClearance`], ["-chassisWidth / 2", "chassisWidth / 2"], ["underbodyHeight", "keeperTop"]);
    countersink(b, body, body, [screwX, 0, "underbodyHeight"], "Z", "keeperTop - underbodyHeight");
    screw(b, bolt, [screwX, 0, "underbodyHeight"], "Z", "8 mm");
    b.overlapOnPurpose(bolt, CHASSIS, "The screw cuts its thread into the pilot hole");
    b.zone(CHASSIS, "screw-hole", [screwX, 0, "(underbodyHeight + 8.5 mm + keeperTop) / 2"], "Z", "screwPilot", "underbodyHeight + 8.5 mm - keeperTop");
    b.zone(body, "screw-hole", [screwX, 0, "(underbodyHeight + keeperTop) / 2"], "Z", "screwHole", "keeperTop - underbodyHeight");
  }
  const declare = ({ body }: { body: string }, at: Expr) =>
    b.part(body, { slot: "chassis", role: "chassis", print: { at: [at, "chassisWidth / 4 + 1.8 mm", "keeperTop"], down: "Z", note: "Lies flat, countersink up. Screw it on after the wheel sets are in." } });
  for (const p of pieces) {
    declare(p, p.screwX);
    b.part(p.body.replace("Axle keeper", "Keeper screw"), { label: "Keeper screw", slot: "axles", role: "screw", purchase: "M3 x 8 mm countersunk screw" });
  }
}

function coupler(b: Builder, spec: TrainSpec, { end, sign, out, into }: (typeof ENDS)[number]): void {
  const i = end === "front" ? 0 : 1;
  const magnet = MAGNETS[i];
  const face: Expr3 = [`${sign} * couplerFace`, 0, "couplerHeight"];
  const screwed = spec.options.coupler === "magnet-screw";

  const housing = `Coupler ${end}`;
  b.cylinder(housing, { body: housing }, { base: face, axis: into, r: "couplerRadius", h: "couplerProtrusion + blockInset + 3 mm" });
  b.round(`${housing} edge`, housing, "couplerRound", [[face[0], 0, "couplerHeight + couplerRadius"]]);
  b.combine(`${housing} joined`, "join", CHASSIS, [housing]);

  const behind: Expr = screwed ? "0 mm" : "magnetCover";
  const seat = step(into, face, behind);
  if (screwed) b.cylinder(`Magnet pocket ${end}`, { cut: CHASSIS }, { base: step(into, face, "-1 mm"), axis: into, r: "magnetPocket / 2", h: "magnetThickness + 1 mm" });
  else plug(b, { end, sign, into, out });
  b.cylinder(`Magnet ${end}`, { body: magnet }, { base: seat, axis: into, r: "magnetDiameter / 2", h: "magnetThickness" });
  b.round(`Magnet ${end} edges`, magnet, "0.2 mm", [[seat[0], 0, "couplerHeight + magnetDiameter / 2"], [step(into, seat, "magnetThickness")[0], 0, "couplerHeight + magnetDiameter / 2"]]);
  b.zone(CHASSIS, "magnet-pocket", step(into, seat, "magnetThickness / 2"), out, "magnetPocket", "magnetThickness", screwed ? "The screw holds the magnet." : "The closed front and the pinned plug behind hold the magnet.");

  if (screwed) {
    const bolt = COUPLER_SCREWS[i];
    countersink(b, `Magnet ${end}`, magnet, face, into, "magnetThickness");
    b.cylinder(`Magnet screw pilot ${end}`, { cut: CHASSIS }, { base: step(into, face, "magnetThickness - 0.5 mm"), axis: into, r: "screwPilot / 2", h: "screwLength - magnetThickness + 1 mm" });
    screw(b, bolt, face, into, "screwLength");
    b.overlapOnPurpose(bolt, CHASSIS, "The screw cuts its thread into the pilot hole");
    b.zone(CHASSIS, "screw-hole", step(into, face, "(screwLength + 0.5 mm + magnetThickness) / 2"), out, "screwPilot", "screwLength + 0.5 mm - magnetThickness");
  }
}

/**
 * The magnet cannot leave through the closed front. It goes into a slot from below, slides forwards into its pocket, and a
 * glued plug fills the slot behind it. A pin across the plug holds that even if the glue fails.
 */
function plug(b: Builder, { end, sign, into, out }: { end: "front" | "rear"; sign: string; into: Axis; out: Axis }): void {
  const i = end === "front" ? 0 : 1;
  const [body, pin] = [MAGNET_PLUGS[i], PLUG_PINS[i]];
  /** Position along X, measured from the front face of the coupler towards the vehicle. */
  const at = (depth: string) => `${sign} * (couplerFace - (${depth}))`;
  const span = (from: string, to: string): Span => (sign === "1" ? [at(to), at(from)] : [at(from), at(to)]);
  const slot = "magnetCover + magnetThickness";
  const bottom = "couplerHeight - keelSide";

  const keel = `Coupler keel ${end}`;
  const x = span(`${slot} - 1.2 mm`, `max(couplerProtrusion + blockInset + 2 mm, ${slot} + plugSlot + 1.3 mm)`);
  b.box(keel, { body: keel }, x, ["-keelSide", "keelSide"], [bottom, "couplerHeight"]);
  b.round(`${keel} edges`, keel, "min(0.8 mm, 0.5 * couplerWall)", ["keelSide", "-keelSide"].map((y): Expr3 => [`(${x[0]} + ${x[1]}) / 2`, y, bottom]));
  b.combine(`${keel} joined`, "join", CHASSIS, [keel]);

  const from: Expr3 = [at("magnetCover"), 0, "couplerHeight"];
  b.cylinder(`Magnet pocket ${end}`, { cut: CHASSIS }, { base: from, axis: into, r: "magnetPocket / 2", h: "magnetThickness + plugSlot" });
  b.box(`Magnet slot ${end}`, { cut: CHASSIS }, span(slot, `${slot} + plugSlot`), ["-magnetPocket / 2", "magnetPocket / 2"], ["0 mm", "couplerHeight"]);

  const r = "(magnetPocket / 2 - printClearance)";
  b.prism(body, { body }, {
    plane: "YZ", span: span(`${slot} + printClearance`, `${slot} + plugSlot - printClearance`),
    points: [[`-${r}`, bottom], [r, bottom], [r, "couplerHeight"], [`-${r}`, "couplerHeight"]], arcs: [{ from: 2, through: ["0 mm", `couplerHeight + ${r}`] }],
  });
  const middle: Expr3 = [at(`${slot} + plugSlot / 2`), "-keelSide", "couplerHeight - max(1.6 mm, 0.4 * keelSide)"];
  // Right across, because the undercarriage can be wider than the coupler and start beside the hole
  b.cylinder(`${pin} hole`, { cut: [CHASSIS, body] }, { base: [middle[0], "-bodyWidth", middle[2]], axis: "Y", r: "plugPin / 2 + 0.125 mm", h: "2 * bodyWidth" });
  b.cylinder(pin, { body: pin }, { base: middle, axis: "Y", r: "plugPin / 2", h: "2 * keelSide" });
  b.zone(CHASSIS, "magnet-pocket", [at(`${slot} + plugSlot / 2`), 0, "couplerHeight"], out, "magnetPocket", "plugSlot", "The slot for the magnet and its plug, open below.");
}

/** Colours and declares the chassis and coupler parts. Call when no more cuts into the chassis follow. */
export function declareChassis(b: Builder, spec: TrainSpec): void {
  const coupled = spec.options.coupler !== "none";
  const bought = spec.options.assembly === "bought-wheels";
  b.part(CHASSIS, {
    slot: "chassis", role: "chassis",
    print: { at: [0, "chassisWidth / 2 + 1 mm", "deckHeight"], down: "Z", supports: coupled ? "small" : "none", note: `Print upside down, on its deck.${coupled ? " Small supports are needed under both couplers only." : ""}` },
  });
  for (const { end, sign } of ENDS)
    b.zone(CHASSIS, bought ? "axle-slot" : "axle-bore", [`${sign} * wheelbase / 2`, 0, "axleHeight"], "Y", "axleBore", "chassisWidth", `Holds ${AXLES[end === "front" ? 0 : 1].toLowerCase()}.`);
  if (!coupled) return;
  const size = `${b.v("magnetDiameter")} x ${b.v("magnetThickness")} mm`;
  const screwed = spec.options.coupler === "magnet-screw";
  b.part(MAGNETS[0], {
    label: "Magnet", slot: "magnets", role: "magnet", copies: [MAGNETS[1]],
    purchase: screwed ? `Neodymium ring magnet ${size}, countersunk for an M3 screw. Front and rear need opposite poles outwards.` : `Neodymium disc magnet ${size}. Front and rear need opposite poles outwards.`,
  });
  if (!screwed) {
    b.part(MAGNET_PLUGS[0], {
      label: "Magnet plug", slot: "chassis", role: "detail", copies: [MAGNET_PLUGS[1]],
      print: { at: ["couplerFace - magnetCover - magnetThickness - printClearance", 0, "couplerHeight"], down: "X", note: "Lies flat, no supports. Put the magnet into the slot from below and push it forwards against the closed front. Glue the plug in behind it, then push a piece of 1.75 mm filament through the side holes and glue its ends." },
    });
    b.part(PLUG_PINS[0], { label: "Plug pin", slot: "axles", role: "detail", copies: [PLUG_PINS[1]], purchase: `Piece of 1.75 mm filament, ${Math.round(b.v("2 * keelSide") * 10) / 10} mm long: the pin that locks a magnet plug. Never leave it out` });
  }
  if (screwed) b.part(COUPLER_SCREWS[0], { label: "Magnet screw", slot: "axles", role: "screw", copies: [COUPLER_SCREWS[1]], purchase: `M3 x ${b.v("screwLength")} mm countersunk steel screw` });
}
