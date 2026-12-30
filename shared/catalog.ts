/**
 * The 14 kinds of track piece: what can be changed, within which limits, and ready-made presets.
 * Lengths in mm, heights above the table (Z = 0). A piece starts at its end A in the origin and runs along +X; left is +Y.
 *
 * Defaults of sizes that decide compatibility come from compat.ts. Limits and all other sizes are design choices of this app,
 * not facts about BRIO.
 */
import { COMPAT } from "./compat.ts";
import { crowding, MOST_RELIEF } from "./crowding.ts";
import { rampShape, routesOf } from "./routes.ts";

export type Unit = "mm" | "deg";
export type MaterialKind = "painted" | "wood" | "metal" | "plastic" | "rubber";
export type OptionValue = string | boolean | number;

export interface ParamDef {
  key: string;
  label: string;
  group: string;
  min: number;
  max: number;
  step: number;
  default: number;
  unit: Unit;
  help: string;
  advanced?: boolean;
}

interface OptionBase {
  key: string;
  label: string;
  group: string;
  help: string;
  advanced?: boolean;
}
export type OptionDef = OptionBase &
  (
    | { type: "enum"; values: { value: string; label: string }[]; default: string }
    | { type: "boolean"; default: boolean }
    | { type: "integer"; min: number; max: number; default: number }
  );

export interface ColorSlot {
  key: string;
  label: string;
  material: MaterialKind;
  default: string;
}

export interface Preset {
  id: string;
  name: string;
  description: string;
  params: Record<string, number>;
  options: Record<string, OptionValue>;
  colors: Record<string, string>;
}

/** A combination of values that cannot be built. */
export interface ShapeProblem {
  param: string;
  message: string;
}

export const FAMILIES = { track: "Track", junction: "Junctions", extra: "Extras" } as const;
export type Family = keyof typeof FAMILIES;

export interface Archetype {
  id: ArchetypeId;
  label: string;
  description: string;
  family: Family;
  params: ParamDef[];
  options: OptionDef[];
  colors: ColorSlot[];
  presets: Preset[];
  /** Impossible shape combinations. Expects complete, in-range values. */
  problems(p: Record<string, number>, o: Record<string, OptionValue>): ShapeProblem[];
}

export const ARCHETYPE_IDS = [
  "straight", "curve", "sbend", "switch", "wye", "crossing", "splitter", "double",
  "ramp", "support", "buffer", "roadcrossing", "plug", "gauge",
] as const;
export type ArchetypeId = (typeof ARCHETYPE_IDS)[number];

// ---------------------------------------------------------------- definition helpers

type ParamSpec = Omit<ParamDef, "key">;
type OptionSpec = OptionDef extends infer O ? (O extends unknown ? Omit<O, "key"> : never) : never;

const mm = (label: string, group: string, [min, def, max]: [number, number, number], help: string, step = 0.5): ParamSpec =>
  ({ label, group, min, max, step, default: def, unit: "mm", help });
const deg = (label: string, group: string, [min, def, max]: [number, number, number], help: string, step = 0.5): ParamSpec =>
  ({ label, group, min, max, step, default: def, unit: "deg", help });
const advanced = <T extends ParamSpec | OptionSpec>(spec: T): T => ({ ...spec, advanced: true });
const pick = (label: string, group: string, def: string, values: Record<string, string>, help: string): OptionSpec =>
  ({ type: "enum", label, group, default: def, values: Object.entries(values).map(([value, l]) => ({ value, label: l })), help });
const flag = (label: string, group: string, def: boolean, help: string): OptionSpec => ({ type: "boolean", label, group, default: def, help });
const colour = (label: string, material: MaterialKind, def: string): Omit<ColorSlot, "key"> => ({ label, material, default: def });

// ---------------------------------------------------------------- sizes shared by many kinds

const c = COMPAT;

/** Thinnest wall this app allows anywhere: a manufacturing choice, not a BRIO figure. */
export const MIN_WALL = 1.2;
/** The mouth of a socket widens by this much on each side, to catch the peg. */
export const MOUTH = 0.8;

const SECTION = {
  trackWidth: mm("Track width", "Track section", [36, c.trackWidth.nominal, 44], "Width of one track.", 0.1),
  trackHeight: mm("Track height", "Track section", [8, c.trackThickness.nominal, 16], "Thickness of the track, from the table to its top.", 0.1),
  grooveWidth: mm("Groove width", "Track section", [5, c.grooveWidth.nominal, 8], "Width of the groove the wheels run in, below its bevel.", 0.1),
  grooveDepth: mm("Groove depth", "Track section", [2, c.grooveDepth.nominal, 4], "How deep the wheels sink into the track.", 0.1),
  grooveSpacing: mm("Groove spacing", "Track section", [23, c.grooveSpacing.nominal, 28], "Distance between the middles of the two grooves.", 0.1),
  edgeBevel: advanced(mm("Edge bevel", "Track section", [0.3, 1, 2], "Bevel along the four long edges, so they are pleasant to hold.", 0.1)),
  grooveBevel: advanced(mm("Groove bevel", "Track section", [0.2, 0.5, 1], "Bevel along the top of each groove. It guides the wheels in.", 0.1)),
  grooveFlare: advanced(mm("Wider grooves at the ends", "Track section", [0.2, 0.8, 1.5], "The grooves widen by this much on each side at every end, so that wheels do not catch where two pieces do not line up.", 0.1)),
};
const PEG = {
  pegDiameter: mm("Peg diameter", "Joint", [9, 11.5, 14], "Diameter of the round head of a peg.", 0.1),
  pegNeck: mm("Peg neck", "Joint", [4, 6, 9], "Width of the part between the track and the round head.", 0.1),
  pegReach: mm("Peg reach", "Joint", [9, 11.6, 14], "From the end of the track to the middle of the round head.", 0.1),
};
const SOCKET = {
  socketDiameter: mm("Socket diameter", "Joint", [11, 14, 17], "Diameter of the round hole.", 0.1),
  slotWidth: mm("Slot width", "Joint", [5, 7.6, 10], "Width of the opening that the neck passes through.", 0.1),
  socketReach: mm("Socket reach", "Joint", [9, 11.6, 14], "From the end of the track to the middle of the round hole.", 0.1),
};
/** Sizes of the track section and the joints: every piece that trains run on has them. */
export const TRACK_PARAMS = { ...SECTION, ...PEG, ...SOCKET } satisfies Record<string, ParamSpec>;
export type TrackParam = keyof typeof TRACK_PARAMS;

const end = (label: string, def: "socket" | "peg" | "plain") => pick(label, "Ends", def, { socket: "Socket", peg: "Peg", plain: "Plain" }, "Bought pieces mostly have a socket at one end and a peg at the other.");
const both = flag("Grooves on both sides", "Track section", true, "The piece can be turned over. That makes a left curve or switch a right one, too.");
const hand = (help: string) => pick("Direction", "Shape", "left", { left: "Left", right: "Right" }, help);
const fit = advanced(mm("Fit clearance", "Making", [0.05, 0.2, 0.5], "Gap on each side between separately made parts.", 0.05));

const length = (def: number, [min, max] = [30, 432], help = "Length of the track without the peg.") => mm("Length", "Shape", [min, def, max], help);
const radius = (def: number, min = 70) => mm("Curve radius", "Shape", [min, def, 500], "Measured to the middle of the track.", 1);
const angle = (def: number, [min, max] = [10, 90]) => deg("Angle", "Shape", [min, def, max], "How far the track turns.");
const spacing = mm("Track spacing", "Shape", [42, c.doubleTrackSpacing.nominal, 80], "Distance between the middles of the two tracks.");

const WOOD = "#e2c096";
const track = colour("Track", "wood", WOOD);

// ---------------------------------------------------------------- definition of one kind

interface Draft<P extends string, O extends string, C extends string> {
  label: string;
  description: string;
  family: Family;
  /** Shared sizes that this kind has. */
  shared?: TrackParam[];
  /** Other defaults and limits for shared sizes. */
  adapt?: Partial<Record<TrackParam, Partial<Pick<ParamDef, "min" | "max" | "default" | "help" | "advanced">>>>;
  params: Record<P, ParamSpec>;
  options: Record<O, OptionSpec>;
  colors: Record<C, Omit<ColorSlot, "key">>;
  presets: {
    id: string;
    name: string;
    description: string;
    params?: Partial<Record<NoInfer<P> | TrackParam, number>>;
    options?: Partial<Record<NoInfer<O>, OptionValue>>;
    colors?: Partial<Record<NoInfer<C>, string>>;
  }[];
  problems?(p: Record<P | TrackParam, number>, o: Record<O, OptionValue>): (ShapeProblem | false)[];
}

const keyed = <T extends object>(record: Record<string, T>): (T & { key: string })[] => Object.entries(record).map(([key, def]) => ({ key, ...def }));
const ALL = Object.keys(TRACK_PARAMS) as TrackParam[];

function archetype<P extends string, O extends string, C extends string>(id: ArchetypeId, d: Draft<P, O, C>): Archetype {
  const shared = (d.shared ?? ALL).map((key) => [key, { ...(TRACK_PARAMS[key] as ParamSpec), ...d.adapt?.[key] }] as const);
  const params = keyed<ParamSpec>({ ...d.params, ...Object.fromEntries(shared) });
  const options = keyed<OptionSpec>(d.options) as OptionDef[];
  const colors = keyed<Omit<ColorSlot, "key">>(d.colors);
  const defaultsOf = <T>(defs: { key: string; default: T }[]): Record<string, T> => Object.fromEntries(defs.map((x) => [x.key, x.default]));
  return {
    id, label: d.label, description: d.description, family: d.family, params, options, colors,
    presets: d.presets.map((p) => ({
      id: p.id, name: p.name, description: p.description,
      params: { ...defaultsOf(params), ...(p.params as Record<string, number>) },
      options: { ...defaultsOf<OptionValue>(options), ...(p.options as Record<string, OptionValue>) },
      colors: { ...defaultsOf(colors), ...(p.colors as Record<string, string>) },
    })),
    problems: (p, o) => {
      const own = (d.problems?.(p as Record<P | TrackParam, number>, o as Record<O, OptionValue>) ?? []).filter((x) => x !== false);
      const all = [...(d.shared ? [] : trackProblems(p, o)), ...own];
      // The paths can only be worked out for a shape that exists.
      return all.length > 0 || d.shared ? all : pathProblems({ archetype: id, params: p, options: o });
    },
  };
}

// ---------------------------------------------------------------- checks

const problem = (bad: boolean, param: string, message: string): ShapeProblem | false => bad && { param, message };
const n = (v: number): string => String(Math.round(v * 100) / 100);
const EPS = 1e-6;

const pegProblems = (p: Record<string, number>): (ShapeProblem | false)[] => [
  problem(p["pegDiameter"]! < p["pegNeck"]! + 2 - EPS, "pegDiameter", `The head is hardly wider than its neck, so nothing would hold. It must be at least ${n(p["pegNeck"]! + 2)} mm.`),
  problem(p["pegReach"]! < p["pegDiameter"]! / 2 + 2 - EPS, "pegReach", `There is no neck left between the track and the head. The reach must be at least ${n(p["pegDiameter"]! / 2 + 2)} mm.`),
];

/** Section and joints. */
function trackProblems(p: Record<string, number>, o: Record<string, OptionValue>): ShapeProblem[] {
  const ends = Object.entries(o).filter(([key]) => /^end[A-D]$/.test(key)).map(([, v]) => v);
  const [W, H, g, d, s] = [p["trackWidth"]!, p["trackHeight"]!, p["grooveWidth"]!, p["grooveDepth"]!, p["grooveSpacing"]!];
  const edge = W / 2 - (s + g) / 2 - Math.max(p["grooveBevel"]! + p["edgeBevel"]!, p["grooveFlare"]!);
  const web = H - d * (o["both"] === true ? 2 : 1);
  const found = [
    problem(edge < MIN_WALL - EPS, "trackWidth", `Less than ${MIN_WALL} mm is left beside the grooves. The track must be at least ${n(W + 2 * (MIN_WALL - edge))} mm wide.`),
    problem(web < 1.6 - EPS, "trackHeight", `Less than 1.6 mm is left under the grooves. The track must be at least ${n(H + 1.6 - web)} mm high.`),
    problem(p["edgeBevel"]! * 2 > H - 1, "edgeBevel", "The bevels use up the side of the track."),
    ...(ends.includes("peg") ? pegProblems(p) : []),
  ];
  if (ends.includes("socket")) {
    const wall = (s - g) / 2 - p["socketDiameter"]! / 2;
    found.push(
      problem(p["socketDiameter"]! < p["slotWidth"]! + 2 - EPS, "socketDiameter", `The hole is hardly wider than its slot, so nothing would hold. It must be at least ${n(p["slotWidth"]! + 2)} mm.`),
      problem(p["socketReach"]! < p["socketDiameter"]! / 2 + 2 - EPS, "socketReach", `The throat of the socket is too short. The reach must be at least ${n(p["socketDiameter"]! / 2 + 2)} mm.`),
      problem(wall < MIN_WALL - EPS, "socketDiameter", `The hole comes too close to the grooves. It can be at most ${n(2 * ((s - g) / 2 - MIN_WALL))} mm.`),
    );
  }
  return found.filter((x) => x !== false);
}

/** What shows only when the centre lines and ends are known. */
function pathProblems(spec: Parameters<typeof routesOf>[0]): ShapeProblem[] {
  const { params: p } = spec;
  const { routes, ends } = routesOf(spec);
  const out: ShapeProblem[] = [];
  const deep = (id: string) => (ends.find((e) => e.id === id)!.join === "socket" ? p["socketReach"]! + p["socketDiameter"]! / 2 + MIN_WALL : 2);
  for (const r of routes) {
    const total = r.parts.reduce((sum, s) => sum + s.length, 0);
    const least = deep(r.from) + deep(r.to) + 1;
    const param = "length" in p ? "length" : "radius";
    if (total < least - EPS && !out.some((x) => x.param === param)) out.push({ param, message: `The piece is too short for its sockets: the track must be at least ${n(least)} mm long along its middle, and it is ${n(total)}.` });
    // A groove that curves away from the axis of a straight socket comes closer to its hole.
    for (const s of r.parts) {
      if (s.kind !== "arc" || ![r.from, r.to].some((e) => ends.find((x) => x.id === e)!.join === "socket")) continue;
      const wall = s.radius + (p["grooveSpacing"]! - p["grooveWidth"]!) / 2 - Math.hypot(p["socketReach"]!, s.radius) - p["socketDiameter"]! / 2;
      if (wall < MIN_WALL - EPS) {
        out.push({ param: "radius" in p ? "radius" : "socketDiameter", message: "In so tight a curve a groove cuts into the socket. Use a larger radius or a smaller socket." });
        break;
      }
    }
  }
  if (out.length > 0) return out;
  const worst = crowding(spec);
  const param = "angle" in p ? "angle" : "spacing" in p ? "spacing" : "length";
  if (worst.neighbours > 0.05) out.push({ param, message: `The pieces joined to end ${worst.between!.join(" and end ")} would run into each other by ${n(worst.neighbours)} mm. Move these ends further apart with a longer piece or a larger angle.` });
  else if (worst.relief > MOST_RELIEF || worst.onGroove) out.push({ param, message: `A piece joined to end ${worst.end} would lie on this one. Use a longer curve, a larger angle or a shorter straight track.` });
  else if (worst.socket) out.push({ param, message: `The socket at end ${worst.socket} would cut into the grooves of another track. Use a peg there, or move the ends further apart.` });
  return out;
}

const rad = (degrees: number): number => (degrees * Math.PI) / 180;

/** Width over the cheeks at the top of a support. */
export const supportTop = (p: Record<string, number>): number => p["trackWidth"]! + 2 * p["seatPlay"]! + 2 * p["cheekWidth"]!;
/** The opening of a support: half its width, and the height of its straight sides. */
export function supportArch(p: Record<string, number>): { half: number; straight: number } {
  const half = Math.min(0.29 * p["baseWidth"]!, supportTop(p) / 2 - 8);
  return { half, straight: p["height"]! - 9 - half };
}

// ---------------------------------------------------------------- the kinds

const list: Archetype[] = [
  archetype("straight", {
    label: "Straight", family: "track", description: "Straight track of any length, also as an adapter between two pegs or two sockets.",
    params: { length: length(144) },
    options: { endA: end("Rear end (A)", "socket"), endB: end("Front end (B)", "peg"), both },
    colors: { track },
    presets: [
      { id: "straight-long", name: "Long straight", description: "216 mm, like the bought piece D.", params: { length: 216 } },
      { id: "straight-medium", name: "Medium straight", description: "144 mm, like A.", params: { length: 144 } },
      { id: "straight-short", name: "Short straight", description: "108 mm, like A1.", params: { length: 108 } },
      { id: "straight-mini", name: "Mini straight", description: "54 mm, like A2.", params: { length: 54 } },
      { id: "adapter-sockets", name: "Two-socket adapter", description: "Joins two pegs, like C2.", params: { length: 54 }, options: { endB: "socket" } },
      { id: "adapter-pegs", name: "Two-peg adapter", description: "Joins two sockets, like B2.", params: { length: 54 }, options: { endA: "peg" } },
    ],
  }),
  archetype("curve", {
    label: "Curve", family: "track", description: "Part of a circle. Eight curves of 45° make a full one.",
    params: { radius: radius(202, 60), angle: angle(45) },
    options: { hand: hand("Which way the track turns, seen from its rear end."), endA: end("Rear end (A)", "socket"), endB: end("Front end (B)", "peg"), both },
    colors: { track },
    presets: [
      { id: "curve-large", name: "Large curve", description: "Radius 202 mm, 45°, like the bought piece E." },
      { id: "curve-small", name: "Small curve", description: "Radius 110 mm, 45°, like E1.", params: { radius: 110 } },
      { id: "curve-half", name: "Half curve", description: "Half of a large curve, to close awkward gaps.", params: { angle: 22.5 } },
      { id: "curve-quarter", name: "Small quarter turn", description: "Two small curves in one piece.", params: { radius: 110, angle: 90 } },
      { id: "curve-outer", name: "Outer lane curve", description: "Runs around a large curve, 46 mm further out.", params: { radius: 248 } },
    ],
  }),
  archetype("sbend", {
    label: "S-bend", family: "track", description: "Moves the track sideways and carries on in the same direction.",
    params: { radius: radius(202), spacing: mm("Sideways shift", "Shape", [10, c.doubleTrackSpacing.nominal, 160], "How far the track moves sideways.") },
    options: { hand: hand("Which way the track shifts, seen from its rear end."), endA: end("Rear end (A)", "socket"), endB: end("Front end (B)", "peg"), both },
    colors: { track },
    presets: [
      { id: "sbend-lane", name: "Lane shift", description: "Moves over to the other lane of a double track." },
      { id: "sbend-tight", name: "Tight wiggle", description: "A short S-bend with small curves.", params: { radius: 110, spacing: 30 } },
    ],
    problems: (p) => [problem(p.spacing > 1.5 * p.radius, "spacing", `So large a shift needs a larger radius. It can be at most ${n(Math.floor(3 * p.radius) / 2)} mm.`)],
  }),
  archetype("switch", {
    label: "Switch", family: "junction", description: "A straight track with a curve branching off. The train is steered by hand.",
    params: { length: length(144, [80, 324]), radius: radius(202), angle: angle(45, [20, 90]) },
    options: { hand: hand("The side of the branch, seen from the single end."), endA: end("Single end (A)", "socket"), endB: end("Straight end (B)", "peg"), endC: end("Branch end (C)", "peg"), both },
    colors: { track },
    presets: [
      { id: "switch-large", name: "Large switch", description: "144 mm with a large curve, like L and M." },
      { id: "switch-merge", name: "Large joining switch", description: "The same with a peg at the single end.", options: { endA: "peg", endB: "socket", endC: "socket" } },
      { id: "switch-small", name: "Small switch", description: "108 mm with a small curve, like O1 and P1.", params: { length: 108, radius: 110 } },
    ],
  }),
  archetype("wye", {
    label: "Y switch", family: "junction", description: "Splits to both sides at once, with a straight track in the middle if you like.",
    params: { radius: radius(110), angle: angle(45, [20, 90]), length: length(144, [80, 324], "Length of the middle track, if there is one.") },
    options: {
      middle: flag("Middle track", "Shape", false, "Adds a straight track between the two branches."),
      endA: end("Single end (A)", "socket"), endB: end("Left end (B)", "peg"), endC: end("Right end (C)", "peg"), endD: end("Middle end (D)", "peg"), both,
    },
    colors: { track },
    presets: [
      { id: "wye-small", name: "Small Y", description: "Two small curves from one end." },
      { id: "wye-three", name: "Three ways", description: "Left, straight on, or right.", params: { radius: 202, length: 144 }, options: { middle: true } },
    ],
  }),
  archetype("crossing", {
    label: "Crossing", family: "junction", description: "Two straight tracks that cross on one level.",
    params: { length: length(108, [70, 324]), across: mm("Length of the crossing track", "Shape", [70, 108, 324], "Length of the second track."), angle: angle(90, [35, 90]) },
    options: { endA: end("First track, rear (A)", "socket"), endB: end("First track, front (B)", "peg"), endC: end("Second track, rear (C)", "socket"), endD: end("Second track, front (D)", "peg"), both },
    colors: { track },
    presets: [
      { id: "crossing-square", name: "Square crossing", description: "Two tracks of 108 mm at 90°, like H." },
      { id: "crossing-slant", name: "Slanted crossing", description: "Two tracks of 144 mm at 45°, like H2.", params: { length: 144, across: 144, angle: 45 } },
    ],
  }),
  archetype("splitter", {
    label: "Track splitter", family: "junction", description: "One track becomes two that run side by side.",
    params: { length: length(144, [110, 324]), spacing },
    options: { hand: hand("The side of the second track, seen from the single end."), endA: end("Single end (A)", "socket"), endB: end("Straight end (B)", "peg"), endC: end("Second end (C)", "peg"), both },
    colors: { track },
    presets: [
      { id: "splitter-out", name: "Splitter", description: "From one track to two, like F1." },
      { id: "splitter-in", name: "Joiner", description: "The same with a peg at the single end.", options: { endA: "peg", endB: "socket", endC: "socket" } },
    ],
  }),
  archetype("double", {
    label: "Double straight", family: "junction", description: "Two parallel tracks in one piece.",
    params: { length: length(216, [54, 432]), spacing },
    options: { endA: end("First track, rear (A)", "socket"), endB: end("First track, front (B)", "peg"), endC: end("Second track, rear (C)", "socket"), endD: end("Second track, front (D)", "peg"), both },
    colors: { track },
    presets: [
      { id: "double-long", name: "Double straight", description: "216 mm, like K1." },
      { id: "double-short", name: "Short double straight", description: "108 mm.", params: { length: 108 } },
    ],
  }),
  archetype("ramp", {
    label: "Ramp", family: "extra", description: "Climbs to a bridge. The bends at foot and top are arcs.",
    params: {
      length: length(216, [108, 540]),
      rise: mm("Rise", "Shape", [10, c.levelRise.nominal, 140], "How much higher the upper end is."),
      easing: mm("Radius of the bends", "Shape", [60, 190, 1200], "Radius of the bends at the foot and at the top. Larger is gentler for the trains.", 1),
    },
    options: {
      base: pick("Underside", "Shape", "solid", { solid: "Solid down to the table", open: "Only the track itself" }, "The open one needs a support under its upper end."),
      endA: end("Lower end (A)", "socket"), endB: end("Upper end (B)", "peg"),
    },
    colors: { track },
    presets: [
      { id: "ramp-standard", name: "Ramp", description: "216 mm long, rises one level of 64 mm, like N." },
      { id: "ramp-gentle", name: "Gentle ramp", description: "324 mm long. Its wide bends give ordinary wagons room at the foot.", params: { length: 324, easing: 420 } },
      { id: "ramp-slim", name: "Slim ramp", description: "Only the track itself, for use with a bridge support.", options: { base: "open" } },
    ],
    problems: (p) => {
      const { slope, middle, largest } = rampShape(p);
      return [
        problem(p.easing > largest - 1, "easing", `The bends do not fit into this length. Their radius can be at most ${n(Math.floor(largest - 1))} mm.`),
        problem(p.easing <= largest - 1 && slope > rad(40), "length", "The ramp is steeper than 40°. Make it longer or lower."),
        problem(p.easing <= largest - 1 && middle < 0.5, "easing", "The straight part between the bends is too short. Use a slightly smaller radius."),
        problem(p.easing < p.trackHeight * 4, "easing", "The bends are too tight for a track of this height."),
      ];
    },
  }),
  archetype("support", {
    label: "Bridge support", family: "extra", description: "Carries a joint between two raised tracks.",
    shared: ["trackWidth"],
    adapt: { trackWidth: { help: "Width of the track that lies on it." } },
    params: {
      height: mm("Height of the seat", "Shape", [20, c.levelRise.nominal, 200], "From the table to the underside of the track."),
      baseWidth: mm("Foot width", "Shape", [48, 55, 110], "Across the track."),
      baseDepth: mm("Foot depth", "Shape", [18, 29, 70], "Along the track."),
      topDepth: mm("Top depth", "Shape", [14, 22, 60], "Along the track, at the top."),
      cheekHeight: mm("Cheek height", "Shape", [2, 5, 9], "The cheeks keep the track from sliding off."),
      cheekWidth: mm("Cheek width", "Shape", [2.4, 5.5, 12], "Thickness of each cheek at the top.", 0.1),
      seatPlay: advanced(mm("Room beside the track", "Making", [0, 0.4, 1.5], "Gap on each side between the track and a cheek.", 0.1)),
    },
    options: { opening: flag("Archway", "Shape", true, "An opening through the support. It saves material.") },
    colors: { support: colour("Support", "painted", "#a8462f") },
    presets: [
      { id: "support-level", name: "Bridge support", description: "One level of 64 mm, with an archway." },
      { id: "support-sketch", name: "Tapered pylon", description: "After Honza's sketch of a bought one: seat at 62 mm, foot 55 x 29 mm, solid.", params: { height: 62 }, options: { opening: false }, colors: { support: "#dcb488" } },
      { id: "support-tall", name: "Tall support", description: "Two levels, 128 mm, on a wider foot.", params: { height: 128, baseWidth: 76, baseDepth: 44, topDepth: 26 } },
    ],
    problems: (p, o) => {
      const arch = supportArch(p);
      return [
        problem(p.baseWidth < supportTop(p), "baseWidth", `The foot must be at least as wide as the top, ${n(Math.ceil(2 * supportTop(p)) / 2)} mm.`),
        problem(p.baseDepth < p.topDepth, "baseDepth", `The foot must be at least as deep as the top, ${n(p.topDepth)} mm.`),
        problem(o.opening === true && arch.straight < 4, "height", `So low a support has no room for an archway. It must be at least ${n(Math.ceil(2 * (p.height + 4 - arch.straight)) / 2)} mm high.`),
      ];
    },
  }),
  archetype("buffer", {
    label: "End stop", family: "extra", description: "Ends a siding and keeps the train on the track.",
    params: {
      length: length(54, [40, 144]),
      stopHeight: mm("Height of the stop", "Stop", [12, 22, 40], "Above the top of the track. Couplers sit about 10 mm above it."),
      stopWidth: mm("Width of the stop", "Stop", [20, 34, 40], "Across the track."),
      stopThickness: mm("Thickness of the stop", "Stop", [8, 10, 20], "Along the track, at the top."),
      stopAngle: deg("Slope of the front", "Stop", [60, 80, 90], "From the horizontal. 90 is upright.", 1),
      fitClearance: fit,
    },
    options: { endA: end("End (A)", "socket"), both },
    colors: { track, stop: colour("Stop", "painted", "#c8372d"), pad: colour("Pad", "painted", "#f3ead3") },
    presets: [
      { id: "buffer-red", name: "End stop", description: "54 mm with a sloping red block." },
      { id: "buffer-low", name: "Low wooden stop", description: "A plain upright block.", params: { stopHeight: 16, stopAngle: 90, stopWidth: 28 }, colors: { stop: "#7d5638", pad: "#e8a72c" } },
    ],
    problems: (p, o) => {
      const deep = p.stopThickness + p.stopHeight / Math.tan(rad(p.stopAngle)) + 4;
      const used = o.endA === "socket" ? p.socketReach + p.socketDiameter / 2 + 2 : 4;
      return [
        problem(p.length < deep + used + 2, "length", `The stop and the end need more room. The piece must be at least ${n(Math.ceil(deep + used + 2))} mm long.`),
        problem(p.stopWidth > p.trackWidth - 2 * p.edgeBevel, "stopWidth", `The stop is wider than the top of the track, ${n(p.trackWidth - 2 * p.edgeBevel)} mm.`),
      ];
    },
  }),
  archetype("roadcrossing", {
    label: "Level crossing", family: "extra", description: "Lets toy cars drive over the track on two ramps.",
    params: {
      length: length(108, [54, 216]),
      roadWidth: mm("Road width", "Road", [30, 60, 160], "Along the track."),
      rampLength: mm("Ramp length", "Road", [25, 45, 120], "How far each ramp reaches beside the track."),
      fitClearance: fit,
    },
    options: { endA: end("Rear end (A)", "socket"), endB: end("Front end (B)", "peg") },
    colors: { track, road: colour("Ramps", "painted", "#4a4f54") },
    presets: [
      { id: "road-farm", name: "Level crossing", description: "108 mm with a road 60 mm wide." },
      { id: "road-wide", name: "Wide road", description: "Two lanes with long ramps.", params: { length: 144, roadWidth: 110, rampLength: 60 }, colors: { road: "#a9b2b5" } },
    ],
    problems: (p) => [problem(p.roadWidth > p.length - 8, "roadWidth", `The road is wider than the piece is long. It can be at most ${n(p.length - 8)} mm.`)],
  }),
  archetype("plug", {
    label: "Joining plug", family: "extra", description: "A loose double peg that joins two sockets.",
    shared: ["pegDiameter", "pegNeck", "pegReach"],
    params: { height: mm("Height", "Shape", [5, 11.5, 14], "A little less than the track, so that it never stands out.") },
    options: {},
    colors: { plug: colour("Plug", "plastic", "#e8a72c") },
    presets: [{ id: "plug-standard", name: "Joining plug", description: "Turns two sockets into a joint, without an adapter piece." }],
    problems: (p) => pegProblems(p),
  }),
  archetype("gauge", {
    label: "Test piece", family: "extra", description: "Print this first. It shows in a few minutes whether joint and grooves suit your own track.",
    adapt: { trackHeight: { min: 5, default: 5.6, max: 12, help: "The test piece is thin, to print quickly." } },
    params: { length: length(40, [38, 80]) },
    options: { endA: end("Rear end (A)", "socket"), endB: end("Front end (B)", "peg") },
    colors: { track: colour("Test piece", "plastic", "#6fa8c7") },
    presets: [{ id: "gauge-standard", name: "Test piece", description: "A slice of track with a peg, a socket and both grooves." }],
  }),
];

export const CATALOG = Object.fromEntries(list.map((a) => [a.id, a])) as Record<ArchetypeId, Archetype>;
export const isArchetypeId = (value: unknown): value is ArchetypeId => typeof value === "string" && (ARCHETYPE_IDS as readonly string[]).includes(value);
export const ALL_PRESETS: { archetype: ArchetypeId; preset: Preset }[] = ARCHETYPE_IDS.flatMap((id) => CATALOG[id].presets.map((preset) => ({ archetype: id, preset })));
