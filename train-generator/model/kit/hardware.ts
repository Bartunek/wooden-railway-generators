/** Bought M3 countersunk screws, and the loose dowels that line up glued parts. */
import { COMPAT } from "../../shared/compat.ts";
import type { Axis, Builder, Expr, Expr3 } from "../builder.ts";

/** Defines the names used below. Sizes of a countersunk M3 screw (ISO 7046 style, 90 degree head). */
export function hardwareParams(b: Builder): void {
  b.derive("screwDiameter", "3 mm", "M3 countersunk screw");
  b.derive("screwHeadDiameter", "5.6 mm", "Head of an M3 countersunk screw");
  b.derive("screwHeadHeight", "(screwHeadDiameter - screwDiameter) / 2", "Height of the 90 degree screw head");
  b.derive("screwPilot", `${COMPAT.screwPilot.nominal} mm`, "Pilot hole the screw cuts its own thread into");
  b.derive("screwHole", `${COMPAT.screwClearance.nominal} mm`, "Hole the screw passes through freely");
  b.derive("dowelDiameter", "3 mm", "Loose dowel between glued parts: printed, or cut from 3 mm rod");
  b.derive("dowelDepth", "2.4 mm", "Depth of a dowel socket in each part");
  b.derive("dowelLength", "2 * dowelDepth - 0.4 mm", "Length of a dowel");
  b.derive("dowelSocket", "dowelDiameter + 2 * min(printClearance, 0.3 mm)", "Diameter of a dowel socket. Dowels are glued, so more room would not help");
}

/** The point `by` further along an axis. */
export const step = (axis: Axis, base: Expr3, by: Expr): Expr3 => {
  const i = "XYZ".indexOf(axis.at(-1)!);
  return base.map((e, j) => (j === i ? `(${e}) ${axis.startsWith("-") ? "-" : "+"} (${by})` : e)) as Expr3;
};

/** A screw whose head is flush with `head`, pointing along `into`. */
export function screw(b: Builder, body: string, head: Expr3, into: Axis, length: Expr): void {
  b.cone(`${body} head`, { body }, { base: head, axis: into, r: "screwHeadDiameter / 2", top: "screwDiameter / 2", h: "screwHeadHeight" });
  b.cylinder(`${body} shank`, { join: body }, { base: step(into, head, "screwHeadHeight - 0.2 mm"), axis: into, r: "screwDiameter / 2", h: `(${length}) - screwHeadHeight + 0.2 mm` });
  b.cylinder(`${body} socket`, { cut: body }, { base: step(into, head, "-1 mm"), axis: into, r: "1 mm", h: "1.8 mm" });
}

/** Countersunk clearance hole through a part of the given thickness. */
export function countersink(b: Builder, name: string, target: string, head: Expr3, into: Axis, through: Expr): void {
  b.cylinder(`${name} hole`, { cut: target }, { base: step(into, head, "-1 mm"), axis: into, r: "screwHole / 2", h: `(${through}) + 2 mm` });
  b.cone(`${name} countersink`, { cut: target }, { base: step(into, head, "-0.5 mm"), axis: into, r: "screwHole / 2 + screwHeadHeight + 0.5 mm", top: "screwHole / 2", h: "screwHeadHeight + 0.5 mm" });
}

/**
 * Lines up two parts that meet at the plane z: a socket in each and a loose dowel between them. `above` is the socket's
 * depth in a thin upper part; the lower socket is then deeper, because all dowels are equally long.
 */
export function dowelJoint(b: Builder, name: string, lower: string, upper: string, [x, y, z]: Expr3, above: Expr = "dowelDepth"): void {
  const body = `Dowel ${b.dowels.length + 1}`;
  const below = above === "dowelDepth" ? above : `2 * dowelDepth - (${above})`;
  const foot = above === "dowelDepth" ? `(${z}) - dowelLength / 2` : `(${z}) - (${below}) + (2 * dowelDepth - dowelLength) / 2`;
  b.cylinder(`${name} socket, lower`, { cut: lower }, { base: [x, y, `(${z}) - (${below})`], axis: "Z", r: "dowelSocket / 2", h: `${below} + 1 mm` });
  b.cylinder(`${name} socket, upper`, { cut: upper }, { base: [x, y, `(${z}) - 1 mm`], axis: "Z", r: "dowelSocket / 2", h: `${above} + 1 mm` });
  b.cylinder(`${name} dowel`, { body }, { base: [x, y, foot], axis: "Z", r: "dowelDiameter / 2", h: "dowelLength" });
  b.zone(lower, "dowel-socket", [x, y, `(${z}) - (${below}) / 2`], "-Z", "dowelSocket", below);
  b.zone(upper, "dowel-socket", [x, y, `(${z}) + (${above}) / 2`], "Z", "dowelSocket", above);
  b.dowels.push(body);
  b.dowelFoot ??= [x, y, foot];
}

/** Declares all dowels as one part. Call after the last joint. */
export function declareDowels(b: Builder): void {
  const [first, ...copies] = b.dowels;
  if (!first || !b.dowelFoot) return;
  b.part(first, {
    label: "Dowel", slot: "chassis", role: "detail", copies,
    print: { at: b.dowelFoot, down: "-Z", note: "Print upright, or cut from 3 mm rod. Glue into both parts." },
  });
}
