/**
 * The contract between the SolidCraft generators and everything that uses them (server, exporters, web app).
 * All lengths in mm, model coordinates: X forward, Y left, Z up, Z = 0 at the groove floor.
 */
import type { MaterialKind } from "../shared/catalog.ts";

export type Vec3 = [number, number, number];

/** One step of a SolidCraft command script, as `solidcraft-cli run` and MCP `batch` take it. */
export interface Command {
  command: string;
  params: Record<string, unknown>;
}

export type PartRole = "body" | "chassis" | "wheel" | "axle" | "magnet" | "screw" | "detail" | "cargo";

/** Places that must keep their exact shape, for example when a part is reworked in Blender. */
export type ZoneKind =
  | "axle-bore" // the axle turns in it (chassis)
  | "axle-slot" // open slot for a bought wheel set (chassis, closed by a keeper)
  | "wheel-bore" // holds the axle (wheel)
  | "wheel-tread" // runs in the groove
  | "magnet-pocket"
  | "screw-hole" // clearance, countersunk or pilot hole
  | "dowel-socket"; // joins two parts

export interface FunctionalZone {
  kind: ZoneKind;
  /** Middle of the zone. */
  centre: Vec3;
  /** Unit vector along the bore, pocket or hole. */
  axis: Vec3;
  /** Diameter across the axis (the width for a slot) and length along it. */
  size: { diameter: number; length: number };
  note?: string;
}

export interface PrintInfo {
  /** A point on the flat face that lies on the bed, in model coordinates. The same face is marked in the .sc file. */
  facePoint: Vec3;
  /** Outward normal of that face: turn the part so that this points down. */
  down: Vec3;
  /** Rotation about X, then Y, then Z (degrees, fixed axes) that turns `down` to -Z. */
  rotation: Vec3;
  supports: "none" | "small" | "needed";
  note: string;
}

/** One distinct part. Identical copies share one entry. */
export interface PartInfo {
  /** Exact SolidCraft body name (also the GLB node name) of the first copy: export this one, `quantity` times. */
  body: string;
  /** Exact names of all copies in the assembly, `body` first. Length = `quantity`. */
  bodies: string[];
  label: string;
  /** Colour slot of the archetype, a key of `spec.colors`. */
  slot: string;
  material: MaterialKind;
  quantity: number;
  role: PartRole;
  /** Made by the user. Exactly one of `printable` and `purchased` is true. */
  printable: boolean;
  purchased: boolean;
  /** Present when `printable`. */
  print?: PrintInfo;
  /** What to buy. Present when `purchased`. */
  purchase?: string;
  /** Zones of `body`, the first copy. */
  functionalZones: FunctionalZone[];
}

/** Two bodies that share volume on purpose, such as a self-tapping screw in its pilot hole. */
export interface IntendedOverlap {
  a: string;
  b: string;
  reason: string;
}

export interface BuildPlan {
  /** Complete script: parameters, features, colours, print faces. */
  commands: Command[];
  /** Every driving SolidCraft parameter, by name: the spec's own keys with plain numbers (mm or degrees). */
  params: Record<string, number>;
  parts: PartInfo[];
  intendedOverlaps: IntendedOverlap[];
  /**
   * Equal keys mean equal features: a .sc built from one plan can be turned into the other with `rebuild(sc, plan.params)`.
   * With different keys, build from scratch. Colours are part of the key, because they are stored in the .sc.
   */
  structureKey: string;
  /** Where chance can defeat the geometry kernel: if `feature` fails, `build` tries again with `param` made slightly smaller. */
  nudge?: { feature: string; param: string };
}
