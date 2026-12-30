/** Log wagon: two bolsters with stakes that hold a stack of logs. */
import type { TrainSpec } from "../../shared/spec.ts";
import type { Builder, Expr } from "../builder.ts";
import { stack } from "../kit/cargo.ts";
import { declareChassis } from "../kit/chassis.ts";
import { dowelJoint } from "../kit/hardware.ts";
import { CHASSIS } from "../kit/names.ts";

const [FRONT, REAR] = ["Bolster front", "Bolster rear"];

export function log(b: Builder, spec: TrainSpec): void {
  const [bottom, rows] = [Number(spec.options["bottomLogs"]), Number(spec.options["layers"])];
  b.count("stakeLean", "cos(stakeAngle) / sin(stakeAngle)", "How far the stakes lean outwards for each mm of height");
  b.derive("bolsterTop", "deckHeight + bolsterHeight", "Top of the bolsters, under the logs");
  b.derive("bolsterX", "min(0.3 * bodyLength, bodyLength / 2 - bolsterWidth / 2 - 2 mm, logLength / 2 - bolsterWidth / 2 - 1 mm)", "Distance of the bolsters from the middle");
  b.derive("bolsterPlace", "max(bolsterWidth / 2 + 0.5 mm, bolsterX)", "The same, but never so close that the bolsters meet");
  const x = ["bolsterPlace - bolsterWidth / 2", "bolsterPlace + bolsterWidth / 2"] as [string, string];
  // Stakes and beam are one flat shape. The body width is measured at the stakes' tops.
  const outer = (z: string): Expr => `bodyWidth / 2 - (height - (${z})) * stakeLean`;
  const inner = (z: string): Expr => `${outer(z)} - stakeThickness`;
  const right: [Expr, Expr][] = [[outer("deckHeight"), "deckHeight"], [outer("height"), "height"], [inner("height"), "height"], [inner("bolsterTop"), "bolsterTop"]];
  b.prism(FRONT, { body: FRONT }, { plane: "YZ", span: x, points: [...right, ...right.map(([y, z]): [Expr, Expr] => [`-(${y})`, z]).reverse()] });
  b.round("Stake tops", FRONT, "min(1.4 mm, 0.4 * stakeThickness)", ["", "-1 * "].flatMap((sign) => [outer("height"), inner("height")].map((y): [Expr, Expr, Expr] => ["bolsterPlace", `${sign}(${y})`, "height"])));
  b.mirror("Rear bolster", [FRONT], "YZ", [REAR]);
  // A dowel ends inside the bolster, under the logs.
  if (b.v("bolsterHeight") >= 2.4 && b.v("bolsterWidth - dowelSocket") >= 2.4)
    for (const [name, sign] of [[FRONT, ""], [REAR, "-"]] as const) dowelJoint(b, name, CHASSIS, name, [`${sign}bolsterPlace`, 0, "deckHeight"], "min(1.4 mm, bolsterHeight - 1.2 mm)");

  const names = stack(b, "Log", {
    bottom, rows, diameter: "logDiameter", length: "logLength", z: "bolsterTop",
    finish: (first, { y, z }) => {
      const r = "logDiameter / 2 - 0.01 mm";
      b.round("Log ends", first, "min(0.6 mm, 0.08 * logDiameter)", ["-1 * ", ""].map((sign): [Expr, Expr, Expr] => [`${sign}logLength / 2`, y, `${z} + ${r}`]));
      // A growth ring in both ends
      for (const [end, from] of [["front", "logLength / 2 - 0.4 mm"], ["rear", "-logLength / 2 - 1 mm"]] as const) {
        const tool = `Growth ring ${end}`;
        b.cylinder(tool, { body: tool }, { base: [from, y, z], axis: "X", r: "0.3 * logDiameter", h: "1.4 mm" });
        b.cylinder(`${tool} middle`, { cut: tool }, { base: [`${from} - 1 mm`, y, z], axis: "X", r: "0.3 * logDiameter - min(0.7 mm, 0.12 * logDiameter)", h: "4 mm" });
        b.combine(`${tool} cut`, "cut", first, [tool]);
      }
    },
  });
  b.part(FRONT, { label: "Bolster with stakes", slot: "frame", role: "body", copies: [REAR], print: { at: [x[0], 0, "deckHeight + bolsterHeight / 2"], down: "-X", note: "Lies flat, no supports, and is strongest that way." } });
  b.part(names[0]!, { label: "Log", slot: "logs", role: "cargo", copies: names.slice(1), print: { at: ["-logLength / 2", `(${-(bottom - 1) / 2}) * logDiameter`, "bolsterTop + logDiameter / 2"], down: "-X", note: "Stands on its end, no supports, or cut from round rod. Glue the logs together." } });
  declareChassis(b, spec);
}
