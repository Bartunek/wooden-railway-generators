/** Where parts go when the vehicle is taken apart, in mm at full stretch. Pure. */
import type { PartRole, Vec3 } from "../../../model/types.ts";

export function explodeOffset(role: PartRole, centre: Vec3, deck: number, top: number): Vec3 {
  const front = Math.sign(centre[0]) || 1;
  const left = Math.sign(centre[1]) || 1;
  const rise = Math.max(0, (centre[2] - deck) / Math.max(1, top - deck));
  switch (role) {
    case "wheel": return [0, left * 26, -14];
    case "axle": return [0, 0, -26];
    case "magnet": return [front * 14, 0, 0];
    case "screw": return Math.abs(centre[1]) < 1 && centre[2] > 6 ? [front * 34, 0, 0] : [0, 0, -20];
    case "chassis": return [0, 0, 0];
    case "body": return [0, 0, 16 + rise * 34];
    case "cargo": return [0, 0, 44 + rise * 22];
    case "detail": return centre[2] < deck + 1 ? [0, 0, centre[2] < deck - 6 ? -12 : 9] : [0, Math.abs(centre[1]) > 12 ? left * 16 : 0, 26 + rise * 40];
  }
}
