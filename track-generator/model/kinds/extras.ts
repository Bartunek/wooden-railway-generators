/** Ramps, supports, end stops, level crossings and joining plugs. */
import type { PieceSpec } from "../../shared/spec.ts";
import type { Builder, Expr, Span } from "../builder.ts";
import { endParams, makeEnds, type Frame } from "../kit/ends.ts";
import { above, bar, bothSides, section } from "../kit/track.ts";
import { joinOf, TRACK } from "./track.ts";

export function ramp(b: Builder, spec: PieceSpec): void {
  const solid = spec.options["base"] === "solid";
  const joins = [joinOf(spec, "A"), joinOf(spec, "B")];
  endParams(b, joins);
  // Two arcs and the line that touches both. Radii are measured at the top of the track.
  b.deriveAngle("slope", "90 deg - atan((2 * easing - rise) / length) - acos(2 * easing / sqrt(length^2 + (2 * easing - rise)^2))", "Slope of the straight middle.");
  b.derive("middleLength", "length * cos(slope) + rise * sin(slope) - 2 * easing * sin(slope)", "Length of the straight middle, along the slope.");
  const points = section({ grooves: true, under: false });
  const [foot, top] = [["0", "0", "easing + trackHeight"], ["length", "0", "rise + trackHeight - easing"]] as [[Expr, Expr, Expr], [Expr, Expr, Expr]];
  b.bend("Foot of the ramp", { body: TRACK }, { at: "0", points, centre: foot, dir: [0, -1, 0], angle: "slope" });
  b.bend("Top of the ramp", { join: TRACK }, { at: "length", points: above(points, "rise"), centre: top, dir: [0, -1, 0], angle: "slope", back: true });
  bar(b, "Slope", { body: "Slope" }, points, "0", "middleLength");
  b.turn("Slope into place", ["Slope"], foot, [0, -1, 0], "slope");
  b.combine("Slope joined", "join", TRACK, ["Slope"]);
  if (solid) {
    // Fills up to a line inside the track, below its grooves.
    b.derive("fillDepth", "grooveDepth + 0.4 * (trackHeight - grooveDepth)", "How far the filling stays under the top of the track.");
    const arcPoint = (part: "low" | "high", share: string): [Expr, Expr] => part === "low"
      ? [`(easing + fillDepth) * sin(${share})`, `easing + trackHeight - (easing + fillDepth) * cos(${share})`]
      : [`length - (easing - fillDepth) * sin(${share})`, `rise + trackHeight - easing + (easing - fillDepth) * cos(${share})`];
    b.prism("Filling", { join: TRACK }, {
      plane: "XZ", span: ["-trackWidth/2", "trackWidth/2"],
      points: [["0", "0"], ["length", "0"], ["length", "rise + trackHeight - fillDepth"], arcPoint("high", "slope"), arcPoint("low", "slope"), ["0", "trackHeight - fillDepth"]],
      arcs: [{ from: 2, through: arcPoint("high", "slope/2") }, { from: 4, through: arcPoint("low", "slope/2") }],
    });
  }
  const low: Span = ["-1", "2 * trackHeight"];
  const high: Span = [solid ? "rise" : "rise - trackHeight", "rise + trackHeight + 1"];
  const list: Frame[] = [{ id: "A", join: joins[0]!, out: -1, x: "0", through: low }, { id: "B", join: joins[1]!, out: 1, x: "length", z: "rise", through: high }];
  makeEnds(b, TRACK, list, { under: false });
  const pegs = joins.includes("peg");
  b.part(TRACK, {
    slot: "track", role: "track",
    // On its side, so that the running surface has no steps.
    print: { at: ["length - (easing - trackHeight/2) * sin(slope/2)", "-trackWidth/2", "rise + trackHeight - easing + (easing - trackHeight/2) * cos(slope/2)"], down: "-Y", supports: pegs ? "small" : "none", note: `Lies on its side, so that the running surface has no steps.${pegs ? " The peg needs a small support." : ""}` },
  });
}

export function support(b: Builder, spec: PieceSpec): void {
  b.derive("seatWidth", "trackWidth + 2 * seatPlay", "Width between the cheeks.");
  b.derive("topWidth", "seatWidth + 2 * cheekWidth", "Width over the cheeks.");
  const top = "height + cheekHeight";
  bar(b, "Support body", { body: "Support" }, [
    ["-baseWidth/2", "0"], ["baseWidth/2", "0"], ["topWidth/2", top], ["seatWidth/2", top], ["seatWidth/2", "height"], ["-seatWidth/2", "height"], ["-seatWidth/2", top], ["-topWidth/2", top],
  ], "-baseDepth/2", "baseDepth/2");
  b.prism("Sloping sides", { intersect: "Support" }, { plane: "XZ", span: ["-baseWidth", "baseWidth"], points: [["-baseDepth/2", "0"], ["baseDepth/2", "0"], ["topDepth/2", top], ["-topDepth/2", top]] });
  if (spec.options["opening"] === true) {
    b.derive("archHalf", "min(0.29 * baseWidth, topWidth/2 - 8)", "Half the width of the archway.");
    b.derive("archStraight", "height - 9 - archHalf", "Height of the straight sides of the archway.");
    b.prism("Archway", { cut: "Support" }, { plane: "YZ", span: ["-baseDepth", "baseDepth"], points: [["-archHalf", "-1"], ["archHalf", "-1"], ["archHalf", "archStraight"], ["-archHalf", "archStraight"]], arcs: [{ from: 2, through: ["0", "archStraight + archHalf"] }] });
  }
  b.zone("Support", "seat", [0, 0, "height"], "X", "2 * cheekHeight", "topDepth");
  b.part("Support", { slot: "support", role: "support", print: { at: [0, spec.options["opening"] === true ? "(archHalf + baseWidth/2)/2" : 0, 0], down: "-Z", note: "Stands upright. The archway is round, so it needs no supports." } });
}

export function buffer(b: Builder, spec: PieceSpec): void {
  const join = joinOf(spec, "A");
  endParams(b, [join]);
  b.derive("stopRear", "length - 2", "Rear face of the stop.");
  b.derive("stopFront", "stopRear - stopThickness", "Front of the stop at its top.");
  b.derive("tenonHeight", "trackHeight / 2", "How deep the stop sits in the track.");
  b.derive("padHeight", "trackHeight + min(10, stopHeight / 2)", "Middle of the pad: where the magnets of trains meet it.");
  b.derive("padRadius", "min(7, stopHeight / 2 - 1.5, stopWidth / 2 - 3)", "Radius of the pad.");
  b.derive("padFront", "stopFront - (trackHeight + stopHeight - padHeight) / tan(stopAngle)", "Front of the stop at the middle of the pad.");
  bar(b, "Track body", { body: TRACK }, section({ grooves: true, under: bothSides(spec) }), "0", "length");
  makeEnds(b, TRACK, [{ id: "A", join, out: -1, x: "0" }], { under: bothSides(spec) });
  b.box("Mortise", { cut: TRACK }, ["stopRear - 7 - fitClearance", "stopRear + fitClearance"], ["-6 - fitClearance", "6 + fitClearance"], ["trackHeight - tenonHeight - 0.3", "trackHeight + 1"]);
  b.zone(TRACK, "mortise", ["stopRear - 3.5", 0, "trackHeight - tenonHeight/2"], "Z", 12, "tenonHeight");
  b.part(TRACK, { slot: "track", role: "track", print: { at: ["length/2", 0, 0], down: "-Z", note: "Lies flat." } });

  const top = "trackHeight + stopHeight";
  b.prism("Stop block", { body: "Stop" }, { plane: "XZ", span: ["-stopWidth/2", "stopWidth/2"], points: [["stopFront - stopHeight / tan(stopAngle)", "trackHeight"], ["stopRear", "trackHeight"], ["stopRear", top], ["stopFront", top]] });
  b.box("Tenon", { join: "Stop" }, ["stopRear - 7", "stopRear"], ["-6", "6"], ["trackHeight - tenonHeight", "trackHeight + 1"]);
  b.cylinder("Room for the pad", { cut: "Stop" }, { base: ["padFront + 2.5", 0, "padHeight"], axis: "-X", r: "padRadius + fitClearance", h: 30 });
  b.part("Stop", { slot: "stop", role: "stop", print: { at: ["stopRear", "stopWidth/2 - 2", "trackHeight + stopHeight/2"], down: "X", note: "Lies on its back. Glue it into the track." } });
  b.cylinder("Pad disc", { body: "Pad" }, { base: ["padFront + 2.5", 0, "padHeight"], axis: "-X", r: "padRadius", h: "4 + padRadius / tan(stopAngle)" });
  b.part("Pad", { slot: "pad", role: "pad", print: { at: ["padFront + 2.5", 0, "padHeight"], down: "X", note: "Lies flat. Glue it into the stop." } });
}

export function roadcrossing(b: Builder, spec: PieceSpec): void {
  const list: Frame[] = [{ id: "A", join: joinOf(spec, "A"), out: -1, x: "0" }, { id: "B", join: joinOf(spec, "B"), out: 1, x: "length" }];
  endParams(b, list.map((f) => f.join));
  b.derive("lipHeight", "min(4, 0.35 * trackHeight)", "Height of the lip of a ramp, which lies under the edge of the track.");
  bar(b, "Track body", { body: TRACK }, section({ grooves: true, under: false }), "0", "length");
  const along: Span = ["(length - roadWidth)/2 - fitClearance", "(length + roadWidth)/2 + fitClearance"];
  b.box("Room for the left lip", { cut: TRACK }, along, ["trackWidth/2 - 4", "trackWidth/2 + 1"], ["-1", "lipHeight"]);
  b.box("Room for the right lip", { cut: TRACK }, along, ["-trackWidth/2 - 1", "-trackWidth/2 + 4"], ["-1", "lipHeight"]);
  makeEnds(b, TRACK, list, { under: false });
  b.part(TRACK, { slot: "track", role: "track", print: { at: ["length/2", 0, 0], down: "-Z", note: "Lies flat." } });

  const [inner, wall] = ["trackWidth/2 - 4 + fitClearance", "trackWidth/2 + fitClearance"];
  const outer = "trackWidth/2 + rampLength";
  bar(b, "Ramp body", { body: "Left ramp" }, [[inner, "0"], [outer, "0"], [outer, "1.2"], [wall, "trackHeight"], [wall, "lipHeight - fitClearance"], [inner, "lipHeight - fitClearance"]], "(length - roadWidth)/2", "(length + roadWidth)/2");
  b.mirror("Other ramp", ["Left ramp"], "XZ", ["Right ramp"]);
  b.part("Left ramp", { label: "Road ramp", slot: "road", role: "road", copies: ["Right ramp"], print: { at: ["length/2", `${wall} + 10`, 0], down: "-Z", note: "Lies flat. Its lip goes under the edge of the track; a drop of glue keeps it there." } });
}

export function plug(b: Builder): void {
  endParams(b, ["peg"]);
  b.prism("Plug body", { body: "Plug" }, {
    plane: "XY", span: ["0", "height"],
    points: [["-pegReach + pegShoulder", "-pegNeck/2"], ["pegReach - pegShoulder", "-pegNeck/2"], ["pegReach - pegShoulder", "pegNeck/2"], ["-pegReach + pegShoulder", "pegNeck/2"]],
    arcs: [{ from: 1, through: ["pegReach + pegDiameter/2", "0"] }, { from: 3, through: ["-pegReach - pegDiameter/2", "0"] }],
  });
  const rim = (z: string): [Expr, Expr, Expr][] => [["pegReach + pegDiameter/2", 0, z], ["-pegReach - pegDiameter/2", 0, z], [0, "pegNeck/2", z], [0, "-pegNeck/2", z]];
  b.chamfer("Plug rims", "Plug", 0.5, [...rim("0"), ...rim("height")]);
  for (const x of ["pegReach", "-pegReach"]) b.zone("Plug", "peg", [x, 0, "height/2"], "Z", "pegDiameter", "height");
  b.part("Plug", { slot: "plug", role: "plug", print: { at: [0, 0, 0], down: "-Z", note: "Lies flat." } });
}
