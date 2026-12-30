/** Hopper wagon: walls whose ends slope inwards to the bottom, with ribs, a rim and a load. */
import type { TrainSpec } from "../../shared/spec.ts";
import type { Builder, Expr, Span } from "../builder.ts";
import { roundedBox } from "../kit/bodywork.ts";
import { heap, type HeapKind } from "../kit/cargo.ts";
import { declareChassis } from "../kit/chassis.ts";
import { dowelJoint } from "../kit/hardware.ts";
import { CHASSIS } from "../kit/names.ts";
import { rim, RIM, ribFrames } from "../kit/walls.ts";

const [BODY, RIM_PART, LOAD] = ["Hopper", "Rim", "Load"];

export function hopper(b: Builder, spec: TrainSpec): void {
  const ribs = Number(spec.options["ribs"]);
  b.derive("wallEnd", "bodyLength / 2 - 1 mm", "Outside of the upright end walls, under the rim's overhang");
  b.derive("ribDepth", "1 mm", "How far the ribs stand out");
  b.derive("wallSide", "bodyWidth / 2 - ribDepth", "Outside of the side walls");
  b.derive("wallCorner", "max(0 mm, cornerRadius - 1 mm)", "Rounding of the wall corners");
  b.derive("wallTop", `height - ${RIM}`, "Top of the walls, under the rim");
  b.derive("slopeTop", "height - rimHeight", "Where the ends start to slope inwards");
  b.count("slopeRun", "cos(hopperAngle) / sin(hopperAngle)", "How far the ends slope inwards for each mm of depth");
  b.derive("slopeEnd", "wallEnd - (slopeTop - deckHeight) * slopeRun", "Half the length of the hopper at the deck");
  b.derive("floorTop", "deckHeight + 3.6 mm", "Top of the floor, thick enough for the dowels");
  b.derive("wall", ribs > 0 ? "max(wallThickness, 1.8 mm + printClearance)" : "wallThickness", "Thickness of the walls. Thin ones are thicker where ribs are let into them");
  b.derive("insideCorner", "max(0.6 mm, wallCorner - wall)", "Rounding of the corners inside");

  funnel(b, BODY, "0 mm", ["deckHeight", "wallTop"], "wallCorner");
  const inside = "Inside";
  funnel(b, inside, "wall", ["floorTop", "height + 1 mm"], "insideCorner");
  b.combine("Hollow", "cut", BODY, [inside]);
  gussets(b);
  b.derive("dowelReach", "min(bodyLength / 4, slopeEnd - 3 mm)", "Distance of the dowels from the middle");
  if (b.v("dowelReach") >= 3) {
    dowelJoint(b, "Hopper front", CHASSIS, BODY, ["dowelReach", 0, "deckHeight"]);
    dowelJoint(b, "Hopper rear", CHASSIS, BODY, ["-dowelReach", 0, "deckHeight"]);
  } else dowelJoint(b, "Hopper", CHASSIS, BODY, [0, 0, "deckHeight"]);

  if (ribs > 0) {
    const names: [string, string] = ["Ribs left", "Ribs right"];
    b.derive("ribEnd", "wallEnd - max(1.2 mm + max(0 mm, printClearance - 0.2 mm), wallCorner) - 0.3 mm", "End of the rib frames, from the middle");
    ribFrames(b, names, BODY, {
      x: ["-ribEnd", "ribEnd"], z: ["deckHeight", "wallTop"], rail: "min(1.6 mm, 0.4 * rimHeight)", count: ribs,
      // The ribs end where the slopes do
      trim: (body, gap) => {
        b.prism(`${body} slopes`, { intersect: body }, { plane: "XZ", span: ["-bodyWidth", "2 * bodyWidth"], points: outline(gap === "0 mm" ? "0.3 mm" : "-1 mm", ["deckHeight - 1 mm", "height"]) });
        if (gap === "0 mm") bluntTips(b, body, ribs);
      },
    });
    b.part(names[0], { label: "Ribs", slot: "ribs", role: "detail", copies: [names[1]], print: { at: ["-ribEnd + ribPitch / 2", "bodyWidth / 2", "wallTop - 0.5 mm"], down: "Y", note: "Lies on its outer face, no supports." } });
  }
  const opening: Span = ["wall - wallEnd", "wallEnd - wall"];
  const hole = rim(b, RIM_PART, {
    opening, side: "wallSide - wall", top: "height", corner: "insideCorner",
    trimLip: (lip) => b.prism(`${lip} slopes`, { intersect: lip }, { plane: "XZ", span: ["-bodyWidth", "bodyWidth"], points: outline("wall + printClearance", ["deckHeight", "height + 1 mm"]) }),
  });
  const kind = spec.options["load"];
  if (kind !== "none") {
    b.derive("loadTop", "height + loadHeight", "Top of the load");
    b.derive("loadEnd", `${hole.x[1]} - printClearance`, "Half the length of the load");
    b.derive("loadSide", `${hole.side} - printClearance`, "Half the width of the load");
    b.derive("loadCorner", "max(0.6 mm, insideCorner - 1.2 mm - 2 * printClearance)", "Rounding of the load's upright corners");
    b.derive("loadEdge", "height - 0.8 mm", "Where the load meets the rim");
    b.derive("loadRun", kind === "gravel" ? "0.85 * loadSide" : "0.62 * loadSide", "Length of the heap's slopes");
    roundedBox(b, LOAD, ["-loadEnd", "loadEnd"], ["-loadSide", "loadSide"], ["floorTop", "loadTop + 2 mm"], "Z", "loadCorner");
    b.prism("Load slopes", { intersect: LOAD }, { plane: "XZ", span: ["-bodyWidth", "bodyWidth"], points: outline("wall + printClearance", ["floorTop - 1 mm", "height + 40 mm"]) });
    heap(b, LOAD, { x: ["-loadEnd", "loadEnd"], side: "loadSide", edge: "loadEdge", top: "loadTop", floor: "floorTop", corner: "loadCorner", run: "loadRun", kind: kind as HeapKind });
    b.part(LOAD, { slot: "load", role: "cargo", print: { at: [0, 0, "floorTop"], down: "-Z", supports: b.v("slopeRun") > 1.01 ? "needed" : "none", note: b.v("slopeRun") > 1.01 ? "Stands on its flat underside. Its flat ends need supports." : "Stands on its flat underside, no supports." } });
  }
  const steep = b.v("slopeRun") <= 1.01;
  b.part(BODY, { slot: "body", role: "body", print: { at: [0, "chassisWidth / 4 + 1 mm", "deckHeight"], down: "-Z", supports: steep ? "none" : "needed", note: steep ? "Stands on its floor, no supports." : "Stands on its floor. Ends flatter than 45 degrees need supports." } });
  b.part(RIM_PART, { slot: "ribs", role: "body", print: { at: [0, "(bodyWidth / 2 + wallSide - wall - 1.2 mm - printClearance) / 2", "height"], down: "Z", note: "Print upside down, lip up." } });
  declareChassis(b, spec);
}

/** Side view of the hopper, made smaller by `inset`. */
function outline(inset: Expr, [low, high]: Span): [Expr, Expr][] {
  const end = `wallEnd - (${inset})`;
  const at = (z: Expr) => `wallEnd - (${inset}) * sqrt(1 + slopeRun^2) - (slopeTop - (${z})) * slopeRun`;
  // The inner wall turns upright a little higher than the outer one.
  const bend = `slopeTop + (${inset}) * (sqrt(1 + slopeRun^2) - 1) / slopeRun`;
  const front: [Expr, Expr][] = [[at(low), low], [end, bend], [end, high]];
  return [...front, ...front.map(([x, z]): [Expr, Expr] => [`-(${x})`, z]).reverse()];
}

function funnel(b: Builder, body: string, inset: string, z: Span, corner: string): void {
  const [x, y] = [`wallEnd - ${inset}`, `wallSide - ${inset}`];
  roundedBox(b, body, [`-(${x})`, x], [`-(${y})`, y], z, "Z", corner);
  b.prism(`${body} slopes`, { intersect: body }, { plane: "XZ", span: ["-bodyWidth", "bodyWidth"], points: outline(inset, [`(${z[0]}) - 1 mm`, "height + 2 mm"]) });
}

/** A web under each sloping end carries it on the deck. */
function gussets(b: Builder): void {
  b.derive("gussetFoot", "slopeEnd + 0.7 * (wallEnd - slopeEnd)", "How far the webs under the sloping ends reach");
  const web = "Web";
  const lift = "1 mm";
  const points: [Expr, Expr][] = [["slopeEnd - 1 mm", "deckHeight"], ["gussetFoot", "deckHeight"], ["gussetFoot", `deckHeight + (gussetFoot - slopeEnd) / slopeRun + min(${lift}, 0.4 * wall)`], ["slopeEnd - 1 mm", `deckHeight + min(${lift}, 0.4 * wall)`]];
  if (b.v("gussetFoot - slopeEnd") < 1.5) return;
  for (const [end, sign] of [["front", ""], ["rear", "-1 * "]] as const)
    b.prism(`${web} ${end}`, { join: BODY }, { plane: "XZ", span: ["-1.4 mm", "1.4 mm"], points: points.map(([x, z]) => [`${sign}(${x})`, z]) });
}

/** Ribs that end on a slope above the deck would end in a sharp tip, so the last bit is cut level. */
function bluntTips(b: Builder, frame: string, ribs: number): void {
  for (let i = 0; i < ribs; i++) {
    const place = i - (ribs - 1) / 2;
    if (place <= 0) continue;
    const inner = `${place} * ribPitch - 0.5 * ribWide`;
    // Height of the slope where the tip is 0.7 mm wide
    const cut = `slopeTop - (wallEnd - 0.3 mm * sqrt(1 + slopeRun^2) - (${inner}) - 0.7 mm) / slopeRun`;
    if (b.v(`${cut} - deckHeight`) < 0.3 || b.v(`${cut} - slopeTop`) >= 0) continue;
    for (const [end, x] of [["front", [`${inner} - 0.1 mm`, `${inner} + ribWide + 0.1 mm`]], ["rear", [`-(${inner}) - ribWide - 0.1 mm`, `0.1 mm - (${inner})`]]] as [string, Span][])
      b.box(`${frame} tip ${i + 1} ${end}`, { cut: frame }, x, ["-bodyWidth", "bodyWidth"], ["deckHeight - 1 mm", cut]);
  }
}
