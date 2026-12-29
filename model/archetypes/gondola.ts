/** Gondola: an open wagon with ribbed walls, filled with gravel, coal or barrels. */
import type { TrainSpec } from "../../shared/spec.ts";
import type { Builder, Expr, Expr3 } from "../builder.ts";
import { roundedBox } from "../kit/bodywork.ts";
import { heap, type HeapKind } from "../kit/cargo.ts";
import { declareChassis } from "../kit/chassis.ts";
import { dowelJoint } from "../kit/hardware.ts";
import { CHASSIS } from "../kit/names.ts";
import { ribCage } from "../kit/walls.ts";

const [BODY, LOAD] = ["Body", "Load"];

export function gondola(b: Builder, spec: TrainSpec): void {
  const ribs = Number(spec.options["ribs"]);
    b.derive("wallInset", ribs > 0 ? "ribDepth" : "0.5 mm", "How far the walls stand inside the body's outline, which includes the ribs");
  b.derive("wallEnd", "bodyLength / 2 - wallInset", "Outside of the end walls");
  b.derive("wallSide", "bodyWidth / 2 - wallInset", "Outside of the side walls");
  b.derive("wallCorner", "max(0 mm, cornerRadius - wallInset)", "Rounding of the wall corners");
  b.derive("floorTop", "deckHeight + 3.6 mm", "Top of the floor, thick enough for the dowels");
  b.derive("wall", ribs > 0 ? "max(wallThickness, 1.8 mm + printClearance)" : "wallThickness", "Thickness of the walls. Thin ones are thicker where ribs are let into them");
  b.derive("insideSide", "wallSide - wall", "Half the width inside, at the top");
  b.derive("insideEnd", "wallEnd - wall", "Half the length inside");
  b.derive("insideCorner", "max(0.6 mm, wallCorner - wall)", "Rounding of the corners inside");
  b.count("wallLean", "cos(wallAngle) / sin(wallAngle)", "How far the inner walls lean for each mm of height");

  roundedBox(b, BODY, ["-wallEnd", "wallEnd"], ["-wallSide", "wallSide"], ["deckHeight", "height"], "Z", "wallCorner");
  const inside = "Inside";
  block(b, inside, "0 mm", "height + 1 mm");
  b.combine("Hollow", "cut", BODY, [inside]);
  const edge: Expr3[] = b.v("wallCorner") >= 0.1 ? [["wallEnd", 0, "height"]] : [["wallEnd", 0, "height"], ["-wallEnd", 0, "height"], [0, "wallSide", "height"], [0, "-wallSide", "height"]];
  if (ribs === 0) b.round("Top edge", BODY, "min(edgeRadius, 0.35 * wall)", edge);
  dowelJoint(b, "Body front", CHASSIS, BODY, ["bodyLength / 4", 0, "deckHeight"]);
  dowelJoint(b, "Body rear", CHASSIS, BODY, ["-bodyLength / 4", 0, "deckHeight"]);

  if (ribs > 0) {
    b.derive("railHeight", "min(2.4 mm, 0.25 * (height - deckHeight))", "Height of the rail above the ribs");
    ribCage(b, "Ribs", BODY, { z: ["deckHeight", "height"], rail: "railHeight", count: ribs });
    b.part("Ribs", { label: "Rail and ribs", slot: "ribs", role: "detail", print: { at: ["bodyLength / 2 - 0.7 * (ribDepth + ribSink)", 0, "height"], down: "Z", note: "Print upside down, on the rail, no supports. Slide it onto the body from above." } });
  }
  load(b, spec);
  b.part(BODY, { slot: "body", role: "body", print: { at: [0, "chassisWidth / 4 + 1 mm", "deckHeight"], down: "-Z", note: "Stands on its floor, no supports." } });
  declareChassis(b, spec);
}

/** The space between the walls, made smaller by `gap`, from the floor up to `top`. */
function block(b: Builder, body: string, gap: Expr, top: Expr): void {
  const [x, y] = [`insideEnd - (${gap})`, `insideSide - (${gap})`];
  roundedBox(b, body, [`-(${x})`, x], [`-(${y})`, y], ["floorTop", top], "Z", `max(0.6 mm, insideCorner - (${gap}))`);
  if (b.v("wallLean") < 0.005) return;
  const at = (z: string) => `insideSide - (${gap}) * sqrt(1 + wallLean^2) - (height - (${z})) * wallLean`;
  const [low, high] = ["floorTop - 1 mm", "height + 30 mm"];
  b.prism(`${body} lean`, { intersect: body }, { plane: "YZ", span: ["-bodyLength", "bodyLength"], points: [[`-(${at(low)})`, low], [at(low), low], [at(high), high], [`-(${at(high)})`, high]] });
}

function load(b: Builder, spec: TrainSpec): void {
  const kind = spec.options["load"];
  if (kind === "none") return;
  b.derive("loadTop", "height + loadHeight", "Top of the load");
  b.derive("loadGap", "max(printClearance, 0.05 mm)", "Gap between the load and the walls");
  const note = "Stands on its flat underside, no supports.";
  if (kind !== "barrels") {
    b.derive("loadEdge", "height - 0.2 * (height - floorTop) - 0.4 mm", "Where the load meets the walls");
    block(b, LOAD, "loadGap", "loadTop + 2 mm");
    b.derive("loadSide", "insideSide - loadGap * sqrt(1 + wallLean^2) - (height - loadEdge + 3 mm) * wallLean", "Half the width of the load a little below its edge, clear of leaning walls");
    b.derive("loadRun", kind === "gravel" ? "0.85 * loadSide" : "0.62 * loadSide", "Length of the heap's slopes");
    heap(b, LOAD, { x: ["loadGap - insideEnd", "insideEnd - loadGap"], side: "loadSide", edge: "loadEdge", top: "loadTop", floor: "floorTop", corner: "insideCorner", run: "loadRun", kind: kind as HeapKind });
    b.part(LOAD, { slot: "load", role: "cargo", print: { at: [0, 0, "floorTop"], down: "-Z", note } });
    return;
  }
  // Barrels on a common tray
  const name = "Barrels";
  b.derive("trayTop", "floorTop + 1 mm", "Top of the tray under the barrels");
  b.derive("barrelHeight", "loadTop - trayTop", "Height of a barrel");
  b.derive("barrelRoom", "2 * (insideSide - loadGap * sqrt(1 + wallLean^2) - (height - floorTop) * wallLean) - 0.4 mm", "Width for the barrels");
  b.derive("barrelRow", "2 * (insideEnd - loadGap - max(0 mm, insideCorner - 3 mm)) - 0.4 mm", "Length for the barrels, clear of the rounded corners");
  b.derive("barrelWanted", "max(6 mm, min(13 mm, 0.72 * barrelHeight))", "Diameter that would look best");
  b.count("barrelsAcross", "max(1, floor(barrelRoom / barrelWanted))", "Barrels side by side, a whole number");
  b.derive("barrelPitch", "barrelRoom / barrelsAcross", "Distance between barrels across the wagon");
  b.count("barrelsAlong", "max(1, floor(barrelRow / barrelPitch))", "Barrels in a row, a whole number");
  b.derive("barrelStep", "barrelRow / barrelsAlong", "Distance between barrels along the wagon");
  b.derive("barrelRadius", "min(7 mm, 0.5 * min(barrelPitch, barrelStep) - 0.3 mm)", "Radius of a barrel at its belly");
  block(b, name, "loadGap", "trayTop");
  const first: Expr3 = ["-(barrelsAlong - 1) / 2 * barrelStep", "-(barrelsAcross - 1) / 2 * barrelPitch", "trayTop"];
  const h = "barrelHeight";
  const r = "barrelRadius";
  const dip = "min(0.7 mm, 0.2 * barrelHeight)";
  b.revolve("Barrel", { join: name }, {
    along: "Z", at: first,
    points: [["-0.5 mm", "0 mm"], ["-0.5 mm", `0.84 * ${r}`], ["0 mm", `0.84 * ${r}`], [h, `0.84 * ${r}`], [h, `0.68 * ${r}`], [`${h} - ${dip}`, `0.68 * ${r}`], [`${h} - ${dip}`, "0 mm"]],
    arcs: [{ from: 2, through: [`${h} / 2`, r] }],
  });

  b.repeatGrid("Barrels repeated", ["Barrel"], { dir: [1, 0, 0], count: "barrelsAlong", spacing: "barrelStep" }, { dir: [0, 1, 0], count: "barrelsAcross", spacing: "barrelPitch" });
  b.part(name, { slot: "load", role: "cargo", print: { at: [0, 0, "floorTop"], down: "-Z", note } });
}
