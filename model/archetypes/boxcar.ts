/** Boxcar: boarded walls, a sliding door on each side, an arched roof with a walkway. */
import type { TrainSpec } from "../../shared/spec.ts";
import type { Builder, Expr3 } from "../builder.ts";
import { drop, roof, roofParams, roofRibs, roundedBox } from "../kit/bodywork.ts";
import { declareChassis } from "../kit/chassis.ts";
import { dowelJoint } from "../kit/hardware.ts";
import { CHASSIS } from "../kit/names.ts";

const [BODY, ROOF, WALK] = ["Body", "Roof", "Roof walk"];
const SIDES = [{ side: "left", sign: "1", down: "Y" }, { side: "right", sign: "-1", down: "-Y" }] as const;

export function boxcar(b: Builder, spec: TrainSpec): void {
  const o = spec.options;
  roofParams(b);
  b.derive("doorThickness", "1.4 mm", "Thickness of a door");
  b.derive("wallEnd", "bodyLength / 2 - 1 mm", "Outside of the end walls, under the roof's overhang");
  b.derive("wallSide", "bodyWidth / 2 - doorThickness - 0.4 mm", "Outside of the side walls: the doors stay within the body width");
  b.derive("wallCorner", "max(0 mm, cornerRadius - 1 mm)", "Rounding of the wall corners");
  b.derive("floorTop", "deckHeight + 3.6 mm", "Top of the floor, thick enough for the dowels");
  b.derive("doorTop", "deckHeight + doorHeight", "Upper edge of the doors");

  // Walls
  b.box(BODY, { body: BODY }, ["-wallEnd", "wallEnd"], ["-wallSide", "wallSide"], ["deckHeight", "eaves"]);
  const corners = (x: string, y: string, z: string): Expr3[] => [[x, y, z], [x, `-(${y})`, z], [`-(${x})`, y, z], [`-(${x})`, `-(${y})`, z]];
  b.round("Body corners", BODY, "wallCorner", corners("wallEnd", "wallSide", "(deckHeight + eaves) / 2"));
  if (o["plankGrooves"]) boards(b, o["doors"] === "open");
  if (o["hollow"]) {
    const inside = "Body interior";
    b.box(inside, { body: inside }, ["-wallEnd + wallThickness", "wallEnd - wallThickness"], ["-wallSide + wallThickness", "wallSide - wallThickness"], ["floorTop", "eaves + 1 mm"]);
    b.round("Body interior corners", inside, "max(0.6 mm, wallCorner - wallThickness)", corners("wallEnd - wallThickness", "wallSide - wallThickness", "(floorTop + eaves) / 2"));
    b.combine("Body hollow", "cut", BODY, [inside]);
  }

  // Doors slide between a rail above and a sill below
  const open = o["doors"] === "open";
  const room = "wallEnd - wallCorner - doorWidth / 2 - 0.5 mm";
  b.derive("doorSlide", open ? `min(doorWidth + 0.5 mm, ${room})` : "0 mm", "How far the doors are slid open");
  b.derive("doorSill", "deckHeight + 1.2 mm + max(0 mm, printClearance - 0.2 mm)", "Lower edge of the doors");
  if (open) {
    const tool = "Doorway tool";
    roundedBox(b, tool, ["-doorWidth / 2 + 1 mm", "doorWidth / 2 - 1 mm"], ["-bodyWidth", "bodyWidth"], ["floorTop", "doorTop - 0.8 mm"], "Y", "min(1 mm, 0.2 * (doorTop - floorTop))");
    b.combine("Doorway", "cut", BODY, [tool]);
  }
  const doors: string[] = [];
  for (const { side, sign } of SIDES) {
    const y = (from: string, to: string): [string, string] => (sign === "1" ? [`wallSide + ${from}`, `wallSide + ${to}`] : [`-(wallSide + ${to})`, `-(wallSide + ${from})`]);
    const x: [string, string] = [`doorSlide - doorWidth / 2`, `doorSlide + doorWidth / 2`];
    const track: [string, string] = [`-doorWidth / 2 - 0.5 mm`, `doorSlide + doorWidth / 2 + 0.5 mm`];
    b.box(`Door rail ${side}`, { join: BODY }, track, y("-0.8 mm", "doorThickness"), ["doorTop + printClearance", "doorTop + printClearance + 1 mm"]);
    b.box(`Door sill ${side}`, { join: BODY }, track, y("-0.8 mm", "doorThickness"), ["deckHeight", "doorSill - printClearance"]);
    const door = `Door ${side}`;
    roundedBox(b, door, x, y("0 mm", "doorThickness"), ["doorSill", "doorTop"], "Y", "0.6 mm");
    // A framed panel with a handle bar
    const panel = `Door panel ${side}`;
    const cut = y("doorThickness - 0.5 mm", "doorThickness + 1 mm");
    b.box(panel, { cut: door }, [`${x[0]} + 1.6 mm`, "doorSlide - 0.6 mm"], cut, ["doorSill + 1.4 mm", "doorTop - 1.4 mm"]);
    b.box(`${panel} 2`, { cut: door }, ["doorSlide + 0.6 mm", `${x[1]} - 1.6 mm`], cut, ["doorSill + 1.4 mm", "doorTop - 1.4 mm"]);
    doors.push(door);
  }

  // Roof
  b.derive("roofCorner", "cornerRadius", "Rounding of the roof corners");
  roof(b, ROOF, ["-bodyLength / 2", "bodyLength / 2"], { corner: "roofCorner", ends: "both" });
  roofRibs(b, BODY, ROOF, ["-wallEnd + wallCorner + 2 mm", "wallEnd - wallCorner - 2 mm"], { outside: "wallSide", wall: "wallThickness", over: "doorThickness + 0.4 mm" });
  if (o["roofWalk"]) {
    b.derive("walkWidth", "0.24 * bodyWidth", "Width of the roof walk");
    b.derive("walkFoot", `height - ${drop("roofRadius", "walkWidth / 2 + printClearance")} - 0.5 mm`, "Underside of the roof walk, let into the roof");
    b.derive("walkEnd", "bodyLength / 2 - 3 mm", "End of the roof walk");
    b.box("Roof walk slot", { cut: ROOF }, ["-walkEnd - printClearance", "walkEnd + printClearance"], ["-walkWidth / 2 - printClearance", "walkWidth / 2 + printClearance"], ["walkFoot", "height + 5 mm"]);
    roundedBox(b, WALK, ["-walkEnd", "walkEnd"], ["-walkWidth / 2", "walkWidth / 2"], ["walkFoot", "height + roofWalkHeight"], "Z", "0.8 mm");
    b.box("Roof walk board gap", { cut: WALK }, ["-walkEnd - 1 mm", "walkEnd + 1 mm"], ["-0.4 mm", "0.4 mm"], ["height + roofWalkHeight - 0.4 mm", "height + roofWalkHeight + 1 mm"]);
  }

  dowelJoint(b, "Body front", CHASSIS, BODY, ["bodyLength / 4", 0, "deckHeight"]);
  dowelJoint(b, "Body rear", CHASSIS, BODY, ["-bodyLength / 4", 0, "deckHeight"]);

  b.part(BODY, { slot: "body", role: "body", print: { at: [0, "chassisWidth / 4", "deckHeight"], down: "-Z", supports: "none", note: "Stands on its floor. The door rails overhang by 1.4 mm, which prints without supports." } });
  const [left, right] = doors as [string, string];
  for (const [door, { sign, down }] of [[left, SIDES[0]], [right, SIDES[1]]] as const)
    b.part(door, { slot: "doors", role: "detail", print: { at: ["doorSlide", `${sign} * wallSide`, "(doorSill + doorTop) / 2"], down: down === "Y" ? "-Y" : "Y", note: "Lies on its back. Glue it between the rail and the sill." } });
  b.part(ROOF, { slot: "roof", role: "body", print: { at: [0, 0, "eaves"], down: "-Z", note: "Lies on its flat underside, no supports." } });
  if (o["roofWalk"]) b.part(WALK, { slot: "trim", role: "detail", print: { at: [0, 0, "walkFoot"], down: "-Z", note: "Lies flat, no supports." } });
  declareChassis(b, spec);
}

/** Horizontal grooves that make the walls look like boards. They stop short of the rounded corners. */
function boards(b: Builder, open: boolean): void {
  b.count("boardCount", "max(1, floor((eaves - deckHeight - 1.6 mm) / 3.4 mm))", "Number of board grooves, a whole number");
  b.derive("boardPitch", "(eaves - deckHeight) / (boardCount + 1)", "Height of one board");
  const z: [string, string] = ["deckHeight + boardPitch - 0.35 mm", "deckHeight + boardPitch + 0.35 mm"];
  const features: string[] = [];
  const groove = (name: string, x: [string, string], y: [string, string]) => {
    b.box(name, { cut: BODY }, x, y, z);
    features.push(name);
  };
  const [sideEnd, endEnd] = ["wallEnd - max(wallCorner, 1 mm) - 0.4 mm", "wallSide - max(wallCorner, 1 mm) - 0.4 mm"];
  // Beside an open doorway only: grooves that meet its edges would leave slivers.
  const beside = open ? "doorWidth / 2 + 0.6 mm" : "0 mm";
  const parts: [string, [string, string]][] = open ? [[" front", [beside, sideEnd]], [" rear", [`-(${sideEnd})`, `-(${beside})`]]] : [["", [`-(${sideEnd})`, sideEnd]]];
  for (const [end, x] of parts) {
    groove(`Board groove left${end}`, x, ["wallSide - 0.4 mm", "wallSide + 1 mm"]);
    groove(`Board groove right${end}`, x, ["-wallSide - 1 mm", "-wallSide + 0.4 mm"]);
  }
  groove("Board groove front", ["wallEnd - 0.4 mm", "wallEnd + 1 mm"], [`-(${endEnd})`, endEnd]);
  groove("Board groove rear", ["-wallEnd - 1 mm", "-wallEnd + 0.4 mm"], [`-(${endEnd})`, endEnd]);
  b.repeat("Board grooves", features, [0, 0, 1], "boardCount", "boardPitch");
}
