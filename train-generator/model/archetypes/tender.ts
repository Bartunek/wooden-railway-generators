/** Tender: a bunker with a heap of coal or wood in front of a closed water tank, under a coloured rim. */
import type { TrainSpec } from "../../shared/spec.ts";
import type { Builder, Span } from "../builder.ts";
import { roundedBox, roundRect } from "../kit/bodywork.ts";
import { heap, type HeapKind } from "../kit/cargo.ts";
import { declareChassis } from "../kit/chassis.ts";
import { dowelJoint } from "../kit/hardware.ts";
import { CHASSIS } from "../kit/names.ts";
import { rim, RIM } from "../kit/walls.ts";

const [BODY, RIM_PART, LOAD, LID] = ["Body", "Tank top and rim", "Load", "Filler lid"];

export function tender(b: Builder, spec: TrainSpec): void {
  b.derive("wallEnd", "bodyLength / 2 - 1 mm", "Outside of the end walls, under the rim's overhang");
  b.derive("wallSide", "bodyWidth / 2 - 1 mm", "Outside of the side walls");
  b.derive("wallCorner", "max(0 mm, cornerRadius - 1 mm)", "Rounding of the wall corners");
  b.derive("lidHeight", "min(1.4 mm, 0.15 * (height - deckHeight))", "How far the filler lid stands above the rim");
  b.derive("rimTop", "height - lidHeight", "Top of the rim");
  b.derive("wallTop", `rimTop - ${RIM}`, "Top of the walls, under the rim");
  b.derive("floorTop", "deckHeight + 3.6 mm", "Floor of the bunker, thick enough for the dowels");
  b.derive("bunkerRear", "-bodyLength / 2 + max(tankLength, wallThickness + 1 mm)", "Where the tank ends and the bunker starts");
  b.derive("bunkerSide", "wallSide - wallThickness", "Half the width of the bunker");
  b.derive("bunkerCorner", "max(0.6 mm, wallCorner - wallThickness)", "Rounding of the bunker's corners");

  roundedBox(b, BODY, ["-wallEnd", "wallEnd"], ["-wallSide", "wallSide"], ["deckHeight", "wallTop"], "Z", "wallCorner");
  const bunker: Span = ["bunkerRear", "wallEnd - wallThickness"];
  const inside = "Bunker space";
  roundedBox(b, inside, bunker, ["-bunkerSide", "bunkerSide"], ["floorTop", "wallTop + 1 mm"], "Z", "bunkerCorner");
  b.combine("Bunker", "cut", BODY, [inside]);
  panels(b);
  dowelJoint(b, "Body front", CHASSIS, BODY, ["bodyLength / 4", 0, "deckHeight"]);
  dowelJoint(b, "Body rear", CHASSIS, BODY, ["-bodyLength / 4", 0, "deckHeight"]);

  const hole = rim(b, RIM_PART, { opening: bunker, side: "bunkerSide", top: "rimTop", corner: "bunkerCorner" });
  // Round filler lid on the tank
  b.derive("lidX", "(bunkerRear - bodyLength / 2) / 2", "Middle of the filler lid");
  b.derive("lidRadius", "min(0.42 * (bunkerRear + bodyLength / 2) - 0.4 mm, 0.3 * bodyWidth, 6 mm)", "Radius of the filler lid");
  b.cylinder("Filler lid seat", { cut: RIM_PART }, { base: ["lidX", 0, "rimTop - 0.8 mm"], axis: "Z", r: "lidRadius + printClearance", h: "40 mm" });
  b.cylinder(LID, { body: LID }, { base: ["lidX", 0, "rimTop - 0.8 mm"], axis: "Z", r: "lidRadius", h: "lidHeight + 0.8 mm" });
  b.round("Filler lid edge", LID, "min(0.6 mm, 0.5 * lidHeight)", [["lidX + lidRadius", 0, "height"]]);

  const load = spec.options["load"];
  if (load !== "none") {
    b.derive("loadTop", "height + loadHeight", "Top of the load");
    b.derive("loadSide", `${hole.side} - printClearance`, "Half the width of the load");
    b.derive("loadRear", `${hole.x[0]} + printClearance`, "Rear end of the load");
    b.derive("loadFront", `${hole.x[1]} - printClearance`, "Front end of the load");
    b.derive("loadCorner", "max(0.6 mm, bunkerCorner - 1.2 mm - 2 * printClearance)", "Rounding of the load's upright corners");
    b.derive("loadEdge", "rimTop - 0.6 mm", "Where the load meets the rim");
    const run = "(loadTop - loadEdge) * cos(loadAngle) / sin(loadAngle)";
    roundedBox(b, LOAD, ["loadRear", "loadFront"], ["-loadSide", "loadSide"], ["floorTop", "loadTop + 2 mm"], "Z", "loadCorner");
    b.derive("loadRun", load === "coal" ? `min(${run}, 0.92 * min(loadSide, (loadFront - loadRear) / 2))` : run, "Length of the heap's slopes");
    heap(b, LOAD, { x: ["loadRear", "loadFront"], side: "loadSide", edge: "loadEdge", top: "loadTop", floor: "floorTop", corner: "loadCorner", run: "loadRun", kind: load as HeapKind });
    b.part(LOAD, { slot: "load", role: "cargo", print: { at: ["(loadRear + loadFront) / 2", 0, "floorTop"], down: "-Z", note: "Stands on its flat underside, no supports." } });
  }
  b.part(BODY, { slot: "body", role: "body", print: { at: [0, "chassisWidth / 4 + 1 mm", "deckHeight"], down: "-Z", note: "Stands on its floor, no supports." } });
  b.part(RIM_PART, { slot: "trim", role: "body", print: { at: [0, "(bodyWidth / 2 + bunkerSide - 1.2 mm - printClearance) / 2", "rimTop"], down: "Z", note: "Print upside down, lip up." } });
  b.part(LID, { slot: "trim", role: "detail", print: { at: ["lidX", 0, "rimTop - 0.8 mm"], down: "-Z", note: "Stands on its flat underside, no supports." } });
  declareChassis(b, spec);
}

/** A shallow framed panel in each side and in the rear. */
function panels(b: Builder): void {
  const z: Span = ["deckHeight + 1.8 mm", "wallTop - 1.6 mm"];
  if (b.v(z[1]) - b.v(z[0]) < 2) return;
  const x = "wallEnd - max(wallCorner, 1 mm) - 1.4 mm";
  const y = "wallSide - max(wallCorner, 1 mm) - 1.4 mm";
  b.derive("panelDepth", "min(0.6 mm, wallThickness - 1.2 mm)", "Depth of the panels in the walls");
  const r = `min(1.4 mm, 0.3 * ((${z[1]}) - (${z[0]})))`;
  b.prism("Side panel left", { cut: BODY }, { plane: "XZ", span: ["wallSide - panelDepth", "bodyWidth"], ...roundRect([`-(${x})`, x], z, r) });
  b.prism("Side panel right", { cut: BODY }, { plane: "XZ", span: ["-bodyWidth", "panelDepth - wallSide"], ...roundRect([`-(${x})`, x], z, r) });
  if (b.v(y) > 3) b.prism("Rear panel", { cut: BODY }, { plane: "YZ", span: ["-bodyLength", "panelDepth - wallEnd"], ...roundRect([`-(${y})`, y], z, r) });
}
