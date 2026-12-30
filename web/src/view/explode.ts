/** Where parts go when the piece is taken apart, in mm at full stretch. Pure. */
import type { PartRole, Vec3 } from "../../../model/types.ts";

export function explodeOffset(role: PartRole, centre: Vec3): Vec3 {
  switch (role) {
    case "stop": return [0, 0, 26];
    case "pad": return [-24, 0, 26];
    case "road": return [0, (Math.sign(centre[1]) || 1) * 26, 0];
    default: return [0, 0, 0];
  }
}
