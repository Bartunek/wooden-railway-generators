/**
 * The 14 vehicle archetypes: what can be changed, within which limits, and ready-made presets.
 * Lengths in mm, heights measured above the groove floor (Z = 0), angles in degrees measured from the horizontal
 * unless the help text says otherwise. Front is +X.
 *
 * Defaults of quantities that decide compatibility come from compat.ts. Limits and all other sizes are design choices
 * of this app, not facts about BRIO.
 */
import { COMPAT } from "./compat.ts";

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

/** The highest point of one feature, and the parameter that moves it. */
export interface TopPoint {
  z: number;
  param: string;
}

/** A combination of values that cannot be built. */
export interface ShapeProblem {
  param: string;
  message: string;
}

export interface Archetype {
  id: ArchetypeId;
  label: string;
  description: string;
  kind: "loco" | "wagon";
  params: ParamDef[];
  options: OptionDef[];
  colors: ColorSlot[];
  presets: Preset[];
  /** Tops of all features, in no particular order. Expects complete, in-range values. */
  tops(p: Record<string, number>, o: Record<string, OptionValue>): TopPoint[];
  /** Impossible shape combinations. Expects complete, in-range values. */
  problems(p: Record<string, number>, o: Record<string, OptionValue>): ShapeProblem[];
}

export const ARCHETYPE_IDS = [
  "steam", "shunter", "diesel", "electric", "streamliner", "tram",
  "tender", "flat", "gondola", "boxcar", "tanker", "hopper", "coach", "log",
] as const;
export type ArchetypeId = (typeof ARCHETYPE_IDS)[number];

// ---------------------------------------------------------------- definition helpers

type ParamSpec = Omit<ParamDef, "key">;
type OptionSpec = OptionDef extends infer O ? (O extends unknown ? Omit<O, "key"> : never) : never;

const mm = (label: string, group: string, [min, def, max]: [number, number, number], help: string, step = 0.5): ParamSpec =>
  ({ label, group, min, max, step, default: def, unit: "mm", help });
const deg = (label: string, group: string, [min, def, max]: [number, number, number], help: string): ParamSpec =>
  ({ label, group, min, max, step: 1, default: def, unit: "deg", help });
const advanced = <T extends ParamSpec | OptionSpec>(spec: T): T => ({ ...spec, advanced: true });

const pick = (label: string, group: string, def: string, values: Record<string, string>, help: string): OptionSpec =>
  ({ type: "enum", label, group, default: def, values: Object.entries(values).map(([value, l]) => ({ value, label: l })), help });
const flag = (label: string, group: string, def: boolean, help: string): OptionSpec => ({ type: "boolean", label, group, default: def, help });
const count = (label: string, group: string, [min, def, max]: [number, number, number], help: string): OptionSpec =>
  ({ type: "integer", label, group, min, max, default: def, help });
const colour = (label: string, material: MaterialKind, def: string): Omit<ColorSlot, "key"> => ({ label, material, default: def });

// ---------------------------------------------------------------- chassis kit, shared by all archetypes

const c = COMPAT;

export const KIT_PARAMS = {
  bodyLength: mm("Body length", "Size", [45, 70, 160], "Length of the body without the couplers."),
  bodyWidth: mm("Body width", "Size", [30, c.bodyWidthWagon.nominal, 48], "Widest part of the vehicle."),
  height: mm("Height", "Size", [24, 46, 62], "Top of the body above the groove floor. Chimneys, pantographs and loads may reach higher."),
  deckHeight: mm("Deck height", "Size", [18.2, 23, 32], "Top of the chassis above the groove floor. The wheels sit under it.", 0.1),
  cornerRadius: mm("Corner radius", "Size", [0, 3, 12], "Rounds the vertical corners of the body. Also gives more room between coupled vehicles in curves."),
  edgeRadius: mm("Edge rounding", "Size", [0, 1, 1.3], "Rounds the exposed edges so they are pleasant to hold. More would use up the thin edges of deck and roof.", 0.1),
  underbodyHeight: advanced(mm("Underbody height", "Running gear", [4, c.undersideAboveGrooveFloor.nominal, 8], "Underside of the chassis above the groove floor. The track top is at 3.", 0.1)),
  chassisWidth: advanced(mm("Undercarriage width", "Running gear", [14, c.undercarriageWidth.nominal, 22], "Width of the chassis block between the wheels.", 0.1)),
  wheelbase: mm("Wheelbase", "Running gear", [22, c.wheelbaseStrictSmallCurve.nominal, 120], "Distance between the two axles. A long wheelbase binds in curves."),
  wheelDiameter: mm("Wheel diameter", "Running gear", [16, c.wheelDiameter.nominal, 28], "Also sets the axle height, which is always half of it.", 0.1),
  wheelWidth: mm("Wheel tread width", "Running gear", [2.5, c.wheelTreadWidth.nominal, 5.5], "Width of the part that runs in the groove.", 0.1),
  hubWidth: advanced(mm("Wheel width at the hub", "Running gear", [2.5, c.wheelHubWidth.nominal, 7], "Total wheel width with its bosses, which are equal on both sides.", 0.1)),
  hubDiameter: advanced(mm("Hub diameter", "Running gear", [5, 9, 14], "Diameter of the wheel bosses.", 0.1)),
  wheelEdgeRadius: advanced(mm("Wheel edge rounding", "Running gear", [0, c.wheelEdgeRound.nominal, 2], "Rounded tread edges run better in curves.", 0.1)),
  gauge: advanced(mm("Wheel gauge", "Running gear", [23, c.wheelGauge.nominal, 28], "Distance between the middles of the left and right tread.", 0.1)),
  axleDiameter: mm("Axle diameter", "Running gear", [2, c.axleDiameterMetal.nominal, 6], "Diameter of the pin or printed axle.", 0.1),
  axleClearance: advanced(mm("Axle clearance", "Running gear", [0.1, 0.4, 1], "Added to the axle diameter for the bore the axle turns in.", 0.05)),
  magnetDiameter: mm("Magnet diameter", "Coupler", [6, c.magnetDiameter.nominal, 13], "Diameter of the bought magnet.", 0.1),
  magnetThickness: mm("Magnet thickness", "Coupler", [1.5, c.magnetThickness.nominal, 6], "Thickness of the bought magnet.", 0.1),
  magnetClearance: advanced(mm("Magnet pocket clearance", "Coupler", [0, c.magnetPocketClearance.nominal, 0.8], "Added to the magnet diameter for its pocket.", 0.05)),
  couplerWall: advanced(mm("Coupler wall", "Coupler", [0.8, 1.2, 3], "Material around the magnet pocket.", 0.1)),
  couplerHeight: mm("Magnet centre height", "Coupler", [9, c.magnetCentreAboveGrooveFloor.nominal, 18], "Magnet centre above the groove floor. The least certain number here: measure one of your own wagons.", 0.1),
  couplerProtrusion: mm("Coupler protrusion", "Coupler", [4, c.couplerProtrusion.nominal, 16], "How far the magnet face stands out from the body."),
  printClearance: advanced(mm("Fit clearance", "Making", [0, 0.2, 0.6], "Gap on each side between separately made parts.", 0.05)),
} satisfies Record<string, ParamSpec>;
export type KitParam = keyof typeof KIT_PARAMS;

export const KIT_OPTIONS = {
  wheelStyle: pick("Wheel style", "Running gear", "disc", { disc: "Disc", spoked: "Spoked" }, "Spoked wheels look older and use the spoke count."),
  spokeCount: count("Spokes", "Running gear", [4, 6, 10], "Used by spoked wheels only."),
  assembly: pick("Axles", "Running gear", "steel-pin", { "steel-pin": "Steel pin", "printed-axle": "Printed axle", "bought-wheels": "Bought wheel sets" }, "How wheels and axles are made. Steel pins are strongest."),
  coupler: pick("Coupler", "Coupler", "magnet-screw", { "magnet-screw": "Ring magnet with screw", "magnet-press": "Magnet behind a pinned plug", none: "None" }, "A screw through a countersunk ring magnet holds it mechanically. A plain disc magnet goes in from below, behind a closed front, and is locked by a glued plug with a pin through it."),
} satisfies Record<string, OptionSpec>;
export type KitOption = keyof typeof KIT_OPTIONS;

const KIT_COLORS = {
  chassis: colour("Chassis", "painted", "#2f3437"),
  wheels: colour("Wheels", "plastic", "#1f2224"),
  axles: colour("Axles", "metal", "#b8bdc2"),
  magnets: colour("Magnets", "metal", "#9aa0a6"),
};

/** A folded pantograph lies this high on the roof. */
export const FOLDED_PANTOGRAPH_HEIGHT = 2.5;
/** Room kept between the wheels and the body around them. */
export const WHEEL_ROOM = 1;
/** Boards on top of the chassis of a flat wagon. */
export const DECK_BOARDS = 2.4;
/** Thinnest wall this app allows anywhere: a manufacturing choice, not a BRIO figure. */
export const MIN_WALL = 1.2;
/** Closed front that keeps a plain disc magnet in its coupler. It also keeps coupled magnets this much further apart, on each side. */
export const MAGNET_COVER = MIN_WALL;
/** The slot behind such a magnet: longer than the magnet by `play`, and long enough for a plug around its pin. */
export const PLUG_SLOT = { play: 0.6, least: 4.4 };
/** The square part around the plug stands out this much from the round coupler, so that the two never just touch. */
export const KEEL_EXTRA = 0.1;
/** Rounding of the coupler's front edge, as far as its wall allows: it helps at the foot of ramps. */
export const couplerRounding = (couplerWall: number): number => Math.min(1, 0.75 * couplerWall);
/** How far that slot may reach into the body, clear of the axles. */
export const PLUG_REACH = 4;

// ---------------------------------------------------------------- archetype builder

type Num<K extends PropertyKey> = Record<K | KitParam, number>;
type Opt<K extends PropertyKey> = Record<K | KitOption, OptionValue>;

interface Draft<P extends string, O extends string, C extends string> {
  label: string;
  description: string;
  kind: "loco" | "wagon";
  /** Different defaults for kit parameters. */
  defaults?: Partial<Record<KitParam, number>>;
  /** Higher minimums for kit parameters, where the lower values can never be built. */
  least?: Partial<Record<KitParam, number>>;
  params: Record<P, ParamSpec>;
  options: Record<O, OptionSpec>;
  colors: Record<C, Omit<ColorSlot, "key">>;
  presets: {
    id: string;
    name: string;
    description: string;
    params?: Partial<Num<NoInfer<P>>>;
    options?: Partial<Opt<NoInfer<O>>>;
    colors?: Partial<Record<NoInfer<C> | keyof typeof KIT_COLORS, string>>;
  }[];
  tops?(p: Num<P>, o: Opt<O>): TopPoint[];
  problems(p: Num<P>, o: Opt<O>): (ShapeProblem | false)[];
}

const keyed = <T extends object>(record: Record<string, T>): (T & { key: string })[] => Object.entries(record).map(([key, def]) => ({ key, ...def }));

function archetype<P extends string, O extends string, C extends string>(id: ArchetypeId, d: Draft<P, O, C>): Archetype {
  const params = keyed<ParamSpec>({ ...KIT_PARAMS, ...d.params }).map((def) => ({ ...def, min: d.least?.[def.key as KitParam] ?? def.min, default: d.defaults?.[def.key as KitParam] ?? def.default }));
  const options = keyed<OptionSpec>({ ...KIT_OPTIONS, ...d.options }) as OptionDef[];
  const colors = keyed<Omit<ColorSlot, "key">>({ ...d.colors, ...KIT_COLORS });
  const defaultsOf = <T>(defs: { key: string; default: T }[]): Record<string, T> => Object.fromEntries(defs.map((x) => [x.key, x.default]));
  return {
    id, label: d.label, description: d.description, kind: d.kind, params, options, colors,
    presets: d.presets.map((p) => ({
      id: p.id, name: p.name, description: p.description,
      params: { ...defaultsOf(params), ...(p.params as Record<string, number>) },
      options: { ...defaultsOf<OptionValue>(options), ...(p.options as Record<string, OptionValue>) },
      colors: { ...defaultsOf(colors), ...(p.colors as Record<string, string>) },
    })),
    tops: (p, o) => d.tops?.(p as Num<P>, o as Opt<O>) ?? [{ z: p["height"]!, param: "height" }],
    problems: (p, o) => d.problems(p as Num<P>, o as Opt<O>).filter((x) => x !== false),
  };
}

// ---------------------------------------------------------------- checks used by several archetypes

const rad = (degrees: number): number => (degrees * Math.PI) / 180;
const problem = (bad: boolean, param: string, message: string): ShapeProblem | false => bad && { param, message };

/** How much higher the middle of an arched roof is than its eaves. */
export const roofRise = (radius: number, width: number): number => radius - Math.sqrt(Math.max(0, radius ** 2 - (width / 2) ** 2));
/** Height of the straight side wall between the deck and the eaves. */
const sideWall = (p: Num<"roofRadius">): number => p.height - p.deckHeight - roofRise(p.roofRadius, p.bodyWidth);

/** Height of a streamliner's side wall, from the deck to the seam under its rounded roof. The model uses the same formula. */
const streamlinedWall = (p: Num<"roofRadius">): number => {
  const side = p.bodyWidth / 2 - 0.6;
  const shoulder = Math.min(4, 0.25 * side);
  return p.height - p.deckHeight - 1 - p.roofRadius + Math.sqrt(Math.max(0, (p.roofRadius - shoulder) ** 2 - (side - shoulder) ** 2));
};

/** A roof as round as a half pipe has no edge left at the eaves. */
const leastRoof = (p: Num<never>): number => 0.55 * p.bodyWidth;

const bodyAboveDeck = (p: Num<never>, least: number) =>
  problem(p.height < p.deckHeight + least, "height", `The body must rise at least ${least} mm above the deck (${p.deckHeight} mm).`);
const roofFits = (p: Num<"roofRadius">): (ShapeProblem | false)[] => [
  problem(p.roofRadius < leastRoof(p), "roofRadius", `The roof radius must be at least ${Number(leastRoof(p).toFixed(1))} mm for this body width.`),
  problem(p.roofRadius >= leastRoof(p) && sideWall(p) < 6, "roofRadius", "The roof arch leaves less than 6 mm of side wall. Use a larger roof radius or a taller body."),
];
const windowsTall = (p: Num<"roofRadius" | "windowHeight">) =>
  problem(p.windowHeight > sideWall(p) - 4.5, "windowHeight", `The windows are too tall for the side wall (${sideWall(p).toFixed(1)} mm, and 4.5 mm must remain).`);
/** Evenly spread windows with 3 mm posts need at least 3 mm of glass each. */
const windowsSpread = (n: OptionValue, room: number) =>
  problem(Number(n) > 0 && room / Number(n) < 6, "windowCount", `There is only room for ${Math.max(0, Math.floor(room / 6))} windows.`);
const wallsFit = (p: Num<"wallThickness">) =>
  problem(p.wallThickness * 2 > Math.min(p.bodyWidth, p.bodyLength) - 12, "wallThickness", "The walls leave less than 12 mm of space inside.");
const slopeFits = (p: Num<"windscreenAngle">, rise: number, room: number) =>
  problem(rise / Math.tan(rad(p.windscreenAngle)) > room, "windscreenAngle", "The windscreen slopes back further than the cab is long. Use a steeper angle.");

/** Distance between the stakes of a flat wagon. They keep out of the rounded corners. The model uses the same formula. */
const stakePitch = (p: Num<"stakeDiameter">, stakes: number): number => {
  if (stakes < 2) return Infinity;
  const end = Math.max(p.stakeDiameter / 2 + 1.4 + p.printClearance, 0.35 * p.cornerRadius + p.stakeDiameter / 2 + 1.2 + p.printClearance, p.cornerRadius);
  return (p.bodyLength - 2 * end - (stakes < 3 ? 0.24 * p.bodyLength : 0)) / (stakes - 1);
};

/** Width between the stakes of a flat wagon, or of its deck without stakes. */
export const flatLoadWidth = (p: Num<"stakeDiameter">, o: Opt<"stakesPerSide">): number => p.bodyWidth - (Number(o.stakesPerSide) > 0 ? 2 * p.stakeDiameter + 3 + 2 * p.printClearance : 5);

/** Width of the raised bands around boilers and tanks. */
export const BAND_WIDTH = 1.8;
/** How far a band stands out from the boiler or tank. */
const bandRise = (p: Num<never>): number => MIN_WALL + p.printClearance;

/** Order of domes and bands along a boiler, from front to rear, spread as evenly as possible. */
export function boilerLayout(domes: number, bands: number): { order: ("dome" | "band")[]; domes: number; bands: number } {
  const spots = [
    ...Array.from({ length: domes }, (_, i) => ({ kind: "dome" as const, at: (i + 0.5) / domes })),
    ...Array.from({ length: bands }, (_, i) => ({ kind: "band" as const, at: bands === 1 ? 0.75 : i / (bands - 1) })),
  ];
  return { order: spots.sort((a, b) => a.at - b.at).map((s) => s.kind), domes, bands };
}

/** Largest radius of a steam engine's chimney up to a height above the boiler. */
function chimneyRadius(p: Num<"chimneyDiameter" | "chimneyHeight" | "chimneyFlareAngle">, o: Opt<"chimneyStyle">, upTo: number): number {
  const foot = p.chimneyDiameter / 2;
  if (o.chimneyStyle === "flared") return foot + Math.min(upTo, p.chimneyHeight) * Math.tan(rad(p.chimneyFlareAngle));
  if (o.chimneyStyle === "balloon") return upTo < 0.25 * p.chimneyHeight ? foot : 1.7 * foot;
  return upTo < 0.65 * p.chimneyHeight ? foot : 1.18 * foot;
}

// ---------------------------------------------------------------- parameters used by several archetypes

const roofRadius = (def: number) => mm("Roof radius", "Roof", [17, def, 120], "Radius of the roof arch across the vehicle. Larger is flatter.", 1);
const windowHeight = (def: number) => mm("Window height", "Windows", [4, def, 16], "Height of the side windows.");
const wallThickness = mm("Wall thickness", "Shape", [1.6, 2.4, 6], "Thickness of the side and end walls.", 0.1);
const windscreenAngle = (def: number) => deg("Windscreen angle", "Shape", [30, def, 90], "Slope of the front from the horizontal. 90 is upright.");
const loadHeight = (def: number, help: string) => mm("Load height", "Load", [0, def, 14], help);

/** The dark block that shows in the windows of closed bodies. */
const windowsColour = colour("Windows", "plastic", "#27323a");

const LOCO = { bodyLength: 71, bodyWidth: c.bodyWidthLoco.nominal };
const WAGON = { bodyLength: 70, bodyWidth: c.bodyWidthWagon.nominal };

// ---------------------------------------------------------------- the archetypes

const list: Archetype[] = [
  archetype("steam", {
    label: "Steam locomotive", kind: "loco",
    description: "Round boiler, chimney and domes in front of an open-sided cab.",
    defaults: LOCO,
    least: { height: 30 },
    params: {
      boilerDiameter: mm("Boiler diameter", "Boiler", [12, 20, 34], "Diameter of the boiler."),
      boilerSink: advanced(mm("Boiler set into deck", "Boiler", [1, 2, 8], "How much of the boiler is cut flat where it stands on the deck. More gives a wider, stronger joint.")),
      smokeboxLength: mm("Smokebox length", "Boiler", [9, 12.5, 30], "Front section of the boiler, under the chimney."),
      frontDeck: mm("Front deck", "Boiler", [0, 4, 20], "Open deck in front of the boiler."),
      chimneyHeight: mm("Chimney height", "Chimney and domes", [2, 8, 20], "Height above the top of the boiler."),
      chimneyDiameter: mm("Chimney diameter", "Chimney and domes", [4, 8, 16], "Diameter at the foot of the chimney."),
      chimneyFlareAngle: deg("Chimney flare", "Chimney and domes", [0, 15, 45], "Outward lean of a flared chimney from the vertical."),
      domeDiameter: mm("Dome diameter", "Chimney and domes", [5, 9, 18], "Diameter of the steam domes."),
      domeHeight: mm("Dome height", "Chimney and domes", [2, 5, 14], "Height above the top of the boiler."),
      cabLength: mm("Cab length", "Cab", [12, 22, 50], "Length of the cab at the rear."),
      roofRadius: roofRadius(28),
    },
    options: {
      chimneyStyle: pick("Chimney", "Chimney and domes", "flared", { straight: "Straight", flared: "Flared", balloon: "Balloon" }, "Only the flared chimney uses the flare angle."),
      domes: count("Domes", "Chimney and domes", [0, 1, 3], "Number of domes behind the smokebox."),
      cabWindows: flag("Cab windows", "Cab", true, "Openings in the cab sides."),
      boilerBands: count("Boiler bands", "Boiler", [0, 2, 5], "Raised bands around the boiler."),
    },
    colors: {
      boiler: colour("Boiler", "painted", "#2f7d5b"), smokebox: colour("Smokebox", "painted", "#30353a"), cab: colour("Cab", "painted", "#2f7d5b"),
      roof: colour("Roof", "painted", "#e8dcc2"), trim: colour("Chimney, domes and bands", "metal", "#c99a3f"),
    },
    tops: (p, o) => {
      const boilerTop = p.deckHeight - p.boilerSink + p.boilerDiameter;
      return [
        { z: p.height, param: "height" },
        { z: boilerTop + p.chimneyHeight, param: "chimneyHeight" },
        ...(Number(o.domes) > 0 ? [{ z: boilerTop + p.domeHeight, param: "domeHeight" }] : []),
        ...(Number(o.boilerBands) > 0 ? [{ z: boilerTop + bandRise(p), param: "boilerDiameter" }] : []),
      ];
    },
    problems: (p, o) => {
      const boiler = p.bodyLength - p.cabLength - p.frontDeck;
      const widest = chimneyRadius(p, o, p.chimneyHeight);
      const { order, domes, bands } = boilerLayout(Number(o.domes), Number(o.boilerBands));
      const gap = (boiler - p.smokeboxLength - domes * p.domeDiameter - bands * BAND_WIDTH) / (order.length + 1);
      /** From the middle of the chimney to the rear of the smokebox. */
      const behind = (p.smokeboxLength - 1.4) / 2;
      /** From the rear of the smokebox to the first dome or band. */
      const ahead = (kind: "dome" | "band") => order.slice(0, order.indexOf(kind)).reduce((sum, k) => sum + gap + (k === "dome" ? p.domeDiameter : BAND_WIDTH), gap);
      return [
        bodyAboveDeck(p, 10), ...roofFits(p),
        problem(sideWall(p) < 10, "height", "The cab is too low for its openings. Raise the height or use a flatter roof."),
        problem(p.boilerDiameter > p.bodyWidth, "boilerDiameter", "The boiler is wider than the body."),
        problem(Number(o.boilerBands) > 0 && p.boilerDiameter + 2 * bandRise(p) > p.bodyWidth, "boilerDiameter", "The boiler bands are wider than the body."),
        problem(p.boilerSink > p.boilerDiameter / 4, "boilerSink", `The boiler can be set in at most ${p.boilerDiameter / 4} mm, a quarter of its diameter.`),
        problem(p.deckHeight - p.boilerSink + p.boilerDiameter > p.height - 1, "height", "The cab roof must be at least 1 mm higher than the boiler."),
        problem(boiler < p.smokeboxLength + 8, "cabLength", "Cab, front deck and smokebox leave less than 8 mm of boiler."),
        problem(p.chimneyDiameter > Math.min(p.boilerDiameter - 2, p.smokeboxLength - 1.4 - 2 * MIN_WALL - 2 * p.printClearance), "chimneyDiameter", "The chimney does not fit on the smokebox."),
        problem(2 * widest > p.bodyWidth, o.chimneyStyle === "flared" ? "chimneyFlareAngle" : "chimneyDiameter", "The chimney is wider than the body."),
        problem(Number(o.domes) > 0 && p.domeDiameter > p.boilerDiameter - 2, "domeDiameter", "The domes are too wide for the boiler."),
        problem(order.length > 0 && gap < 0.5 + p.printClearance, bands > 0 ? "boilerBands" : "domes", "The domes and bands do not fit on the boiler."),
        problem(widest > p.frontDeck + p.smokeboxLength / 2 + 0.7, "chimneyDiameter", "The chimney leans out past the front of the body."),
        problem(widest + 0.5 > boiler - p.smokeboxLength + behind, "chimneyDiameter", "The chimney touches the cab."),
        problem(order.includes("dome") && chimneyRadius(p, o, p.domeHeight) + 0.3 > behind + ahead("dome"), "chimneyDiameter", "The chimney touches the dome behind it."),
        problem(order.includes("band") && chimneyRadius(p, o, bandRise(p)) + 0.3 > behind + ahead("band"), "chimneyDiameter", "The chimney touches the band behind it."),
      ];
    },
    presets: [
      { id: "steam-fern", name: "Fern", description: "A friendly green engine with a flared brass chimney." },
      { id: "steam-old-copper", name: "Old Copper", description: "A frontier engine with a balloon chimney and two domes.", params: { boilerDiameter: 18, smokeboxLength: 13.5, chimneyDiameter: 9, chimneyHeight: 10, domeDiameter: 8, domeHeight: 6, cabLength: 20, height: 45, roofRadius: 40 }, options: { chimneyStyle: "balloon", domes: 2, wheelStyle: "spoked", spokeCount: 8 }, colors: { boiler: "#7a2e2a", cab: "#a8462f", roof: "#33302e", trim: "#c47a45", wheels: "#8c2f27" } },
      { id: "steam-harbour", name: "Harbour Blue", description: "A stout express engine with a big boiler and a short chimney.", params: { boilerDiameter: 23, smokeboxLength: 13.5, chimneyHeight: 5, chimneyDiameter: 9, domeHeight: 4, domeDiameter: 10, cabLength: 24, height: 47 }, options: { chimneyStyle: "straight", boilerBands: 3 }, colors: { boiler: "#27548a", cab: "#27548a", roof: "#d9e2ec", trim: "#d8b45a" } },
    ],
  }),

  archetype("shunter", {
    label: "Shunter", kind: "loco",
    description: "Short yard engine with a low bonnet and a roomy cab.",
    defaults: { ...LOCO, height: 47 },
    least: { height: 31 },
    params: {
      bonnetHeight: mm("Bonnet height", "Bonnet", [5, 13, 30], "Height of the engine bonnet above the deck."),
      bonnetWidth: mm("Bonnet width", "Bonnet", [12, 26, 44], "Width of the engine bonnet."),
      bonnetAngle: deg("Bonnet front angle", "Bonnet", [45, 90, 90], "Slope of the bonnet front from the horizontal. 90 is upright."),
      cabLength: mm("Cab length", "Cab", [14, 26, 60], "Length of the cab."),
      roofRadius: roofRadius(45),
      windowHeight: windowHeight(9),
      exhaustHeight: mm("Exhaust height", "Details", [1, 5, 16], "Height of the exhaust above the bonnet."),
      exhaustDiameter: mm("Exhaust diameter", "Details", [3, 5, 10], "Diameter of the exhaust."),
    },
    options: {
      cabPosition: pick("Cab position", "Cab", "rear", { rear: "Rear", centre: "Centre" }, "A centre cab has a bonnet at both ends."),
      exhaust: flag("Exhaust", "Details", true, "Exhaust stack on the bonnet."),
      grilleSlots: count("Grille slots", "Details", [0, 4, 8], "Slots in the sides of the bonnet."),
    },
    colors: { bonnet: colour("Bonnet", "painted", "#e8a72c"), cab: colour("Cab", "painted", "#e8a72c"), roof: colour("Roof", "painted", "#3b4046"), trim: colour("Exhaust and details", "metal", "#8f979e"), windows: windowsColour },
    tops: (p, o) => [{ z: p.height, param: "height" }, ...(o.exhaust ? [{ z: p.deckHeight + p.bonnetHeight + p.exhaustHeight, param: "exhaustHeight" }] : [])],
    problems: (p, o) => {
      const bonnet = (p.bodyLength - p.cabLength) / (o.cabPosition === "centre" ? 2 : 1);
      return [
        bodyAboveDeck(p, 12), ...roofFits(p), windowsTall(p),
        problem(p.bonnetWidth > p.bodyWidth, "bonnetWidth", "The bonnet is wider than the body."),
        problem(p.bonnetHeight > sideWall(p) - 2.2, "bonnetHeight", `The bonnet reaches the cab roof. It can be at most ${(sideWall(p) - 2.2).toFixed(1)} mm high here.`),
        problem(bonnet < 10, "cabLength", "The cab leaves less than 10 mm of bonnet."),
        problem(p.bonnetHeight / Math.tan(rad(p.bonnetAngle)) > bonnet - 6, "bonnetAngle", "The bonnet front slopes back too far. Use a steeper angle."),
        problem(Boolean(o.exhaust) && p.exhaustDiameter > p.bonnetWidth - 4, "exhaustDiameter", "The exhaust is too wide for the bonnet."),
        problem(Boolean(o.exhaust) && p.exhaustDiameter > bonnet - p.bonnetHeight / Math.tan(rad(p.bonnetAngle)) - 4, "exhaustDiameter", "The exhaust is too wide for the top of the bonnet."),
        problem(Number(o.grilleSlots) * 1.8 > bonnet - p.bonnetHeight / Math.tan(rad(p.bonnetAngle)) - 4, "grilleSlots", "The grille slots do not fit along the bonnet."),
      ];
    },
    presets: [
      { id: "shunter-marigold", name: "Marigold", description: "A bright yard shunter with its cab at the rear." },
      { id: "shunter-pebble", name: "Pebble", description: "A centre-cab shunter with sloping bonnets.", params: { cabLength: 25, bonnetHeight: 11, bonnetWidth: 28, bonnetAngle: 60, height: 46 }, options: { cabPosition: "centre", grilleSlots: 2 }, colors: { bonnet: "#5f8f8b", cab: "#e9e1cf", roof: "#476b68" } },
    ],
  }),

  archetype("diesel", {
    label: "Diesel locomotive", kind: "loco",
    description: "Long engine body with a nose, a raked windscreen and grilles.",
    defaults: { ...LOCO, height: 47 },
    least: { height: 33 },
    params: {
      noseLength: mm("Nose length", "Shape", [0, 8, 30], "Length of the low nose in front of the cab. Below 1.5 it is left out."),
      noseHeight: mm("Nose height", "Shape", [4, 11, 26], "Height of the nose above the deck."),
      windscreenAngle: windscreenAngle(75),
      cabLength: mm("Cab length", "Cab", [12, 20, 50], "Length of a cab, behind the nose."),
      bodyInset: mm("Walkway width", "Shape", [0, 2, 8], "How far the engine body is set in from each side of the deck."),
      roofRadius: roofRadius(45),
      windowHeight: windowHeight(8),
      fanHeight: mm("Roof fan height", "Details", [0.6, 1.5, 4], "Height of the roof fans.", 0.1),
    },
    options: {
      doubleCab: flag("Cab at both ends", "Cab", false, "Adds a second nose and cab at the rear."),
      grilles: count("Grilles", "Details", [0, 4, 8], "Grilles along each side."),
      roofFans: count("Roof fans", "Details", [0, 2, 3], "Round fans on the roof."),
      stripe: flag("Side stripe", "Details", true, "A raised stripe in the trim colour. Left out where the windows leave no room for it."),
    },
    colors: { body: colour("Body", "painted", "#c8452f"), cab: colour("Cab", "painted", "#c8452f"), roof: colour("Roof", "painted", "#5a6168"), trim: colour("Stripe and details", "painted", "#f1e6cf"), windows: windowsColour },
    tops: (p, o) => [Number(o.roofFans) > 0 ? { z: p.height + p.fanHeight, param: "height" } : { z: p.height, param: "height" }],
    problems: (p, o) => {
      const ends = o.doubleCab ? 2 : 1;
      return [
        bodyAboveDeck(p, 14), ...roofFits(p), windowsTall(p),
        problem(p.noseHeight > sideWall(p) - 6.5, "noseHeight", `The nose hides the windscreen. It can be at most ${(sideWall(p) - 6.5).toFixed(1)} mm high here.`),
        slopeFits(p, p.height - p.deckHeight - p.noseHeight, p.cabLength - 5),
        problem(ends * (p.noseLength + p.cabLength) > p.bodyLength - 8, "cabLength", "Noses and cabs leave less than 8 mm of engine body."),
        problem(Number(o.roofFans) * 6 > p.bodyLength - 1 - ends * (p.noseLength + p.cabLength + 1), "roofFans", "The roof fans do not fit on the engine body."),
        problem(Number(o.grilles) * 4 > p.bodyLength - 3 - ends * (p.noseLength + p.cabLength + 1), "grilles", "The grilles do not fit along the engine body."),
      ];
    },
    presets: [
      { id: "diesel-poppy", name: "Poppy", description: "A red road engine with a cream stripe." },
      { id: "diesel-northern", name: "Northern", description: "A double-ended engine in deep green and grey.", params: { noseLength: 3, noseHeight: 10, cabLength: 17, bodyInset: 1, windscreenAngle: 80 }, options: { doubleCab: true, grilles: 3, roofFans: 1 }, colors: { body: "#2c5a4a", cab: "#2c5a4a", roof: "#a9b2b5", trim: "#e2b64b" } },
    ],
  }),

  archetype("electric", {
    label: "Electric locomotive", kind: "loco",
    description: "Smooth box body with sloping ends and a pantograph.",
    defaults: { ...LOCO, height: 43 },
    least: { height: 33 },
    params: {
      windscreenAngle: windscreenAngle(75),
      roofRadius: roofRadius(50),
      windowHeight: windowHeight(7),
      pantographHeight: mm("Pantograph height", "Roof", [3, 6, 14], "Height of a raised pantograph above the roof."),
      pantographWidth: mm("Pantograph width", "Roof", [8, 20, 34], "Width of the contact bar."),
    },
    options: {
      pantographs: count("Pantographs", "Roof", [0, 1, 2], "Number of pantographs."),
      pantographState: pick("Pantograph position", "Roof", "raised", { raised: "Raised", folded: "Folded" }, "Folded pantographs lie flat and pass low tunnels."),
      windowCount: count("Side windows", "Windows", [0, 3, 6], "Windows between the cabs."),
      stripe: flag("Side stripe", "Details", true, "A raised stripe in the trim colour. Left out where the windows leave no room for it."),
    },
    colors: { body: colour("Body", "painted", "#2b6cb0"), roof: colour("Roof", "painted", "#c9d1d6"), trim: colour("Stripe and lamps", "painted", "#f4efe2"), pantograph: colour("Pantograph", "painted", "#8b949b"), windows: windowsColour },
    tops: (p, o) => [
      { z: p.height, param: "height" },
      ...(Number(o.pantographs) > 0
        ? [o.pantographState === "raised" ? { z: p.height + p.pantographHeight, param: "pantographHeight" } : { z: p.height + FOLDED_PANTOGRAPH_HEIGHT, param: "height" }]
        : []),
    ],
    problems: (p, o) => {
      const slope = (p.height - p.deckHeight) / Math.tan(rad(p.windscreenAngle));
      return [
        bodyAboveDeck(p, 14), ...roofFits(p), windowsTall(p),
        problem(slope > p.bodyLength / 2 - 12, "windscreenAngle", "The sloping ends leave less than 24 mm of roof. Use a steeper angle."),
        windowsSpread(o.windowCount, p.bodyLength - 2 * slope - 24),
        problem(Number(o.pantographs) > 0 && p.pantographWidth > p.bodyWidth, "pantographWidth", "The pantograph is wider than the body."),
      ];
    },
    presets: [
      { id: "electric-alpine", name: "Alpine", description: "A blue mountain engine with one raised pantograph." },
      { id: "electric-night-mail", name: "Night Mail", description: "A plum engine with two folded pantographs that clears low tunnels better.", params: { height: 44, windscreenAngle: 60, windowHeight: 6 }, options: { pantographs: 2, pantographState: "folded", windowCount: 2 }, colors: { body: "#5b3358", roof: "#3a3540", trim: "#d9a441", pantograph: "#d8dce0" } },
    ],
  }),

  archetype("streamliner", {
    label: "Streamliner", kind: "loco",
    description: "Fast train with a long sloping nose and a tapered tail.",
    defaults: { ...LOCO, height: 45, cornerRadius: 6 },
    least: { height: 31 },
    params: {
      noseLength: mm("Nose length", "Shape", [8, 26, 60], "Length of the sloping nose."),
      noseAngle: deg("Nose angle", "Shape", [10, 30, 75], "Slope of the nose from the horizontal. Smaller looks faster."),
      tailLength: mm("Tail length", "Shape", [0, 10, 40], "Length of the tapered tail. Below 2 it is left out."),
      roofRadius: roofRadius(24),
      windowHeight: windowHeight(6),
      finHeight: mm("Roof fin height", "Roof", [0, 2, 8], "Height of the fin along the roof. 0 leaves it out."),
    },
    options: {
      windowCount: count("Side windows", "Windows", [0, 4, 8], "Windows along each side."),
      tailStyle: pick("Tail", "Shape", "round", { round: "Rounded", flat: "Flat" }, "A flat tail suits a wagon close behind it."),
      stripe: flag("Side stripe", "Details", true, "A raised stripe in the trim colour. Left out where the windows leave no room for it."),
    },
    colors: { body: colour("Body", "painted", "#e9edf0"), nose: colour("Nose", "painted", "#d64933"), roof: colour("Roof", "painted", "#aab4bb"), trim: colour("Stripe, fin and lamps", "painted", "#1f4e79"), windows: windowsColour },
    tops: (p) => [{ z: p.height + p.finHeight, param: p.finHeight > 0 ? "finHeight" : "height" }],
    problems: (p, o) => [
      bodyAboveDeck(p, 12), ...roofFits(p),
      problem(p.roofRadius >= leastRoof(p) && streamlinedWall(p) < 6.5, "roofRadius", "The rounded roof leaves too little side wall. Use a larger roof radius or a taller body."),
      problem(streamlinedWall(p) >= 6.5 && p.windowHeight > streamlinedWall(p) - 2.5, "windowHeight", `The windows are too tall for the side wall. They can be at most ${(streamlinedWall(p) - 2.5).toFixed(1)} mm high here.`),
      problem(p.noseLength * Math.tan(rad(p.noseAngle)) > p.height - p.deckHeight - 2, "noseAngle", "The nose drops below the deck. Use a smaller angle or a shorter nose."),
      problem(p.noseLength + p.tailLength > p.bodyLength - 12, "noseLength", "Nose and tail leave less than 12 mm of body."),
      windowsSpread(o.windowCount, p.bodyLength - p.noseLength - p.tailLength),
    ],
    presets: [
      { id: "streamliner-swift", name: "Swift", description: "White and red, with a long low nose." },
      { id: "streamliner-comet", name: "Comet", description: "A rounded retro streamliner in teal and silver.", params: { noseLength: 18, noseAngle: 36, tailLength: 14, finHeight: 3, windowHeight: 5 }, options: { windowCount: 5 }, colors: { body: "#2a7f86", nose: "#2a7f86", roof: "#cfd6da", trim: "#e7c25b" } },
    ],
  }),

  archetype("tram", {
    label: "Tram", kind: "loco",
    description: "City tram with big windows, doors at both ends and a roof lantern.",
    defaults: { ...LOCO, height: 44, cornerRadius: 5 },
    least: { height: 33 },
    params: {
      windscreenAngle: { ...windscreenAngle(85), min: 55 },
      roofRadius: roofRadius(50),
      windowHeight: windowHeight(7.5),
      doorWidth: mm("Door width", "Doors", [5, 9, 18], "Width of the doors at both ends."),
      lanternHeight: mm("Roof lantern height", "Roof", [1, 2, 6], "Height of the raised middle part of the roof."),
      pickupHeight: mm("Current pickup height", "Roof", [3, 3, 12], "Height of the pole or bow above the roof."),
    },
    options: {
      windowCount: count("Side windows", "Windows", [1, 4, 7], "Windows between the doors."),
      doors: flag("Doors", "Doors", true, "Door panels at both ends."),
      lantern: flag("Roof lantern", "Roof", true, "Raised middle part of the roof."),
      pickup: pick("Current pickup", "Roof", "bow", { none: "None", pole: "Pole", bow: "Bow" }, "Reaches up from the roof."),
    },
    colors: { body: colour("Lower body", "painted", "#b23a34"), upper: colour("Upper body", "painted", "#f3ead3"), roof: colour("Roof", "painted", "#6c757b"), pickup: colour("Current pickup", "metal", "#7d858c"), windows: windowsColour },
    tops: (p, o) => {
      const roof = p.height + (o.lantern ? p.lanternHeight : 0);
      return [o.pickup === "none" ? { z: roof, param: "height" } : { z: roof + p.pickupHeight, param: "pickupHeight" }];
    },
    problems: (p, o) => [
      bodyAboveDeck(p, 14), ...roofFits(p), windowsTall(p),
      slopeFits(p, p.height - p.deckHeight, 10),
      windowsSpread(o.windowCount, p.bodyLength - 8 - 0.6 * p.cornerRadius - (2 * (p.height - p.deckHeight)) / Math.tan(rad(p.windscreenAngle)) - (o.doors ? 2 * p.doorWidth + 3.2 : 0)),
    ],
    presets: [
      { id: "tram-old-town", name: "Old Town", description: "A red and cream tram with a roof lantern." },
      { id: "tram-riverside", name: "Riverside", description: "A modern low tram in mint green.", params: { height: 43.5, windscreenAngle: 72, windowHeight: 7.5, doorWidth: 11, pickupHeight: 5.5 }, options: { lantern: false, windowCount: 3, pickup: "pole" }, colors: { body: "#58b09c", upper: "#eef5f1", roof: "#3f5d57" } },
    ],
  }),

  archetype("tender", {
    label: "Tender", kind: "wagon",
    description: "Coal or wood tender that follows a steam locomotive.",
    defaults: { ...WAGON, bodyLength: 60, height: 40 },
    least: { height: 27 },
    params: {
      wallThickness,
      tankLength: mm("Water tank length", "Shape", [6, 16, 60], "Closed tank at the rear of the tender."),
      loadHeight: loadHeight(4, "How far the heap rises above the walls."),
      loadAngle: deg("Heap slope", "Load", [15, 30, 60], "Slope of the sides of the heap."),
    },
    options: { load: pick("Load", "Load", "coal", { coal: "Coal", wood: "Wood", none: "Empty" }, "What the bunker carries.") },
    colors: { body: colour("Body", "painted", "#2f7d5b"), trim: colour("Tank and rim", "painted", "#c99a3f"), load: colour("Load", "plastic", "#25282b") },
    tops: (p, o) => [{ z: p.height, param: "height" }, ...(o.load === "none" ? [] : [{ z: p.height + p.loadHeight, param: "loadHeight" }])],
    problems: (p) => [
      bodyAboveDeck(p, 8), wallsFit(p),
      problem(p.tankLength > p.bodyLength - 2 * p.wallThickness - 15, "tankLength", "The tank leaves less than 15 mm for the bunker."),
    ],
    presets: [
      { id: "tender-fern", name: "Fern's tender", description: "Coal tender that matches Fern." },
      { id: "tender-old-copper", name: "Old Copper's tender", description: "Wood tender that matches Old Copper.", params: { height: 38, tankLength: 12, loadHeight: 6 }, options: { load: "wood", wheelStyle: "spoked", spokeCount: 8 }, colors: { body: "#a8462f", trim: "#c47a45", load: "#a9794a", wheels: "#8c2f27" } },
    ],
  }),

  archetype("flat", {
    label: "Flat wagon", kind: "wagon",
    description: "Open deck with optional stakes and a load.",
    defaults: { ...WAGON, height: 37 },
    params: {
      stakeDiameter: mm("Stake diameter", "Stakes", [2.5, 4, 8], "Diameter of the side stakes, which reach up to the height."),
      loadHeight: { ...loadHeight(14, "Height of the load above the deck boards."), min: 3, max: 30 },
      loadLength: mm("Load length", "Load", [15, 56, 150], "Length of the load."),
    },
    options: {
      stakesPerSide: count("Stakes per side", "Stakes", [0, 3, 6], "Stakes along each side."),
      load: pick("Load", "Load", "planks", { none: "None", planks: "Planks", crates: "Crates", pipes: "Pipes" }, "What the wagon carries."),
      plankGrooves: flag("Deck board grooves", "Details", true, "Grooves that make the deck look like boards."),
    },
    colors: { deck: colour("Deck", "wood", "#c9a26b"), stakes: colour("Stakes", "wood", "#8d6238"), load: colour("Load", "wood", "#e0c18c") },
    tops: (p, o) => [
      { z: p.deckHeight + DECK_BOARDS, param: "deckHeight" },
      ...(Number(o.stakesPerSide) > 0 ? [{ z: p.height, param: "height" }] : []),
      ...(o.load === "none" ? [] : [{ z: p.deckHeight + DECK_BOARDS + p.loadHeight, param: "loadHeight" }]),
    ],
    problems: (p, o) => [
      problem(Number(o.stakesPerSide) > 0 && p.height < p.deckHeight + DECK_BOARDS + 3, "height", `The stakes must rise at least 3 mm above the deck boards (${Number((p.deckHeight + DECK_BOARDS).toFixed(1))} mm).`),
      problem(Number(o.stakesPerSide) * (p.stakeDiameter + 2) > p.bodyLength - 4 || stakePitch(p, Number(o.stakesPerSide)) < p.stakeDiameter + 2 * p.printClearance + MIN_WALL, "stakesPerSide", "The stakes do not fit along the wagon between its rounded corners."),
      problem(o.load !== "none" && p.loadLength > p.bodyLength - 2, "loadLength", "The load is longer than the deck."),
      problem(o.load === "pipes" && p.loadHeight > flatLoadWidth(p, o), "loadHeight", `Pipes this high do not fit on the deck. The load can be at most ${Number(flatLoadWidth(p, o).toFixed(1))} mm high here.`),
    ],
    presets: [
      { id: "flat-timber-yard", name: "Timber Yard", description: "A wooden flat wagon stacked with planks." },
      { id: "flat-crate-runner", name: "Crate Runner", description: "A plain flat wagon with crates and no stakes.", params: { loadHeight: 18, loadLength: 48 }, options: { stakesPerSide: 0, load: "crates" }, colors: { deck: "#6d8791", load: "#d3a566" } },
      { id: "flat-long-pipes", name: "Long Pipes", description: "A 124 mm wagon, as long as bought long wagons. Made for large curves.", params: { bodyLength: 104, wheelbase: 50, loadLength: 92 }, options: { load: "pipes", stakesPerSide: 4 }, colors: { deck: "#4b6b57", stakes: "#33413a", load: "#c4703c" } },
    ],
  }),

  archetype("gondola", {
    label: "Gondola", kind: "wagon",
    description: "Open wagon with walls, for loose loads.",
    defaults: { ...WAGON, height: 38 },
    least: { height: 25 },
    params: {
      wallThickness,
      wallAngle: deg("Wall angle", "Shape", [60, 90, 90], "Slope of the inner side walls from the horizontal. 90 is upright."),
      ribDepth: mm("Rib depth", "Details", [0.4, 0.8, 2], "How far the ribs stand out. The body width includes them.", 0.1),
      loadHeight: loadHeight(3, "How far the load rises above the walls."),
    },
    options: {
      ribs: count("Ribs", "Details", [0, 4, 8], "Vertical ribs along each side."),
      load: pick("Load", "Load", "gravel", { none: "Empty", gravel: "Gravel", coal: "Coal", barrels: "Barrels" }, "What the wagon carries."),
    },
    colors: { body: colour("Body", "painted", "#8a4b33"), ribs: colour("Ribs", "painted", "#4a2a20"), load: colour("Load", "plastic", "#b9b2a3") },
    tops: (p, o) => [{ z: p.height, param: "height" }, ...(o.load === "none" ? [] : [{ z: p.height + p.loadHeight, param: "loadHeight" }])],
    problems: (p) => [
      bodyAboveDeck(p, 6), wallsFit(p),
      problem((p.height - p.deckHeight) / Math.tan(rad(p.wallAngle)) > p.bodyWidth / 2 - p.wallThickness - p.ribDepth - 5, "wallAngle", "The sloping walls leave less than 10 mm of floor. Use a steeper angle."),
    ],
    presets: [
      { id: "gondola-quarry", name: "Quarry", description: "A rust-brown wagon full of gravel." },
      { id: "gondola-barrel", name: "Barrel Wagon", description: "A low blue-grey wagon carrying barrels.", params: { height: 34, loadHeight: 8, wallThickness: 3 }, options: { ribs: 0, load: "barrels" }, colors: { body: "#56707f", load: "#b07a45" } },
    ],
  }),

  archetype("boxcar", {
    label: "Boxcar", kind: "wagon",
    description: "Covered goods wagon with sliding doors.",
    defaults: WAGON,
    least: { height: 31 },
    params: {
      wallThickness,
      roofRadius: roofRadius(35),
      doorWidth: mm("Door width", "Doors", [8, 18, 50], "Width of the door in each side."),
      doorHeight: mm("Door height", "Doors", [6, 14, 30], "Height of the door above the deck."),
      roofWalkHeight: mm("Roof walk height", "Roof", [0.6, 1.5, 4], "Height of the walkway along the roof.", 0.1),
    },
    options: {
      doors: pick("Doors", "Doors", "closed", { closed: "Closed", open: "Open" }, "Open doors show the space inside."),
      hollow: flag("Hollow", "Shape", true, "Saves material and leaves room for a load."),
      plankGrooves: flag("Board grooves", "Details", true, "Grooves that make the walls look like boards."),
      roofWalk: flag("Roof walk", "Roof", true, "Walkway along the top of the roof."),
    },
    colors: { body: colour("Body", "painted", "#b5542f"), doors: colour("Doors", "painted", "#8f3f22"), roof: colour("Roof", "painted", "#4a4f54"), trim: colour("Roof walk", "wood", "#c9a26b") },
    tops: (p, o) => [{ z: p.height + (o.roofWalk ? p.roofWalkHeight : 0), param: "height" }],
    problems: (p, o) => [
      bodyAboveDeck(p, 12), ...roofFits(p), wallsFit(p),
      problem(p.doorHeight > sideWall(p) - 4, "doorHeight", `The door is too tall for the side wall (${sideWall(p).toFixed(1)} mm, and 4 mm must remain for the rail and roof).`),
      problem(p.doorWidth > p.bodyLength - 16, "doorWidth", "The door leaves less than 8 mm of wall on each side."),
      problem(p.doorWidth > p.bodyLength - 2 * p.cornerRadius - (o.doors === "open" ? 7 : 1), "doorWidth", o.doors === "open" ? "There is no room to slide the door open between the rounded corners." : "The door reaches into the rounded corners."),
    ],
    presets: [
      { id: "boxcar-orchard", name: "Orchard", description: "A warm red fruit wagon with a wooden roof walk." },
      { id: "boxcar-snowdrop", name: "Snowdrop", description: "A white cold-store wagon with smooth sides and open doors.", params: { roofRadius: 60, doorWidth: 22, doorHeight: 16 }, options: { plankGrooves: false, roofWalk: false, doors: "open" }, colors: { body: "#eef1ee", doors: "#6fa8c7", roof: "#8fa3ad" } },
    ],
  }),

  archetype("tanker", {
    label: "Tank wagon", kind: "wagon",
    description: "Round tank with a filler dome, resting on saddles.",
    defaults: { ...WAGON, height: 49 },
    least: { height: 34 },
    params: {
      tankDiameter: mm("Tank diameter", "Tank", [14, 26, 36], "Diameter of the tank."),
      tankLength: mm("Tank length", "Tank", [25, 64, 156], "Length of the tank with its rounded ends."),
      tankSink: advanced(mm("Tank set into deck", "Tank", [1, 3, 8], "How much of the tank is cut flat where it stands on the deck. More gives a wider, stronger joint.")),
      endBulge: mm("End bulge", "Tank", [0, 4, 16], "How far the tank ends curve outwards."),
      domeDiameter: mm("Dome diameter", "Dome", [5, 11, 22], "Diameter of the filler dome, which reaches up to the height."),
      saddleWidth: mm("Saddle width", "Tank", [3, 6, 16], "Width of the supports under the tank."),
    },
    options: { bands: count("Bands", "Details", [0, 2, 5], "Raised bands around the tank."), ladder: flag("Ladder", "Details", true, "A ladder on each side, up to the dome.") },
    colors: { tank: colour("Tank", "painted", "#d9dee1"), bands: colour("Bands and dome", "painted", "#d2562e"), saddles: colour("Saddles", "painted", "#3d4348"), ladder: colour("Ladder", "metal", "#8f979e") },
    tops: (p) => [{ z: p.height, param: "height" }],
    problems: (p, o) => {
      const straight = p.tankLength / 2 - p.endBulge;
      /** From the middle of the tank to the inner side of a saddle. */
      const saddle = straight - p.saddleWidth - 1 - p.printClearance;
      /** The dome is the highest point, above the bands as well. */
      const rise = Number(o.bands) > 0 ? Math.max(1.5, bandRise(p) + 0.1) : 1.5;
      const pairs = Math.floor(Number(o.bands) / 2);
      const widest = p.bodyWidth - (o.ladder ? 5 + 4 * p.printClearance : 3 + 2 * p.printClearance);
      const from = Math.max(p.domeDiameter / 2 + p.printClearance, o.ladder ? 4 : 0);
      return [
        problem(p.deckHeight - p.tankSink + p.tankDiameter > p.height - rise + 1e-9, "height", `The dome must rise at least ${Number(rise.toFixed(2))} mm above the tank.`),
        problem(p.tankDiameter > widest, "tankDiameter", `The tank ${o.ladder ? "with its ladders" : "on its saddles"} is wider than the body. It can be at most ${Number(widest.toFixed(1))} mm here.`),
        problem(p.tankSink > p.tankDiameter / 4, "tankSink", `The tank can be set in at most ${p.tankDiameter / 4} mm, a quarter of its diameter.`),
        problem(saddle < (o.ladder ? 4.5 : 3.5) + p.printClearance, "saddleWidth", "The saddles do not fit under the straight part of the tank."),
        problem(p.domeDiameter / 2 + 1 > straight, "domeDiameter", "The dome does not fit on the straight part of the tank."),
        problem(pairs > 0 && saddle - from - pairs * BAND_WIDTH < (pairs + 1) * 0.4, "bands", "The bands do not fit between the dome and the saddles."),
        problem(p.tankLength > p.bodyLength, "tankLength", "The tank is longer than the body."),
        problem(2 * p.endBulge > p.tankLength - 12, "endBulge", "The rounded ends leave less than 12 mm of straight tank."),
        problem(p.endBulge > p.tankDiameter / 2, "endBulge", "The ends cannot bulge more than half the tank diameter."),
        problem(p.domeDiameter > p.tankDiameter - 4, "domeDiameter", "The dome is too wide for the tank."),
      ];
    },
    presets: [
      { id: "tanker-milk-run", name: "Milk Run", description: "A silver tank with orange bands." },
      { id: "tanker-sunflower", name: "Sunflower Oil", description: "A slim yellow tank with rounder ends.", params: { tankDiameter: 23, endBulge: 8, height: 46, domeDiameter: 9 }, options: { bands: 3, ladder: false }, colors: { tank: "#efc53d", bands: "#4b7a47", saddles: "#4b7a47" } },
    ],
  }),

  archetype("hopper", {
    label: "Hopper wagon", kind: "wagon",
    description: "Tall wagon with sloping ends that funnel the load.",
    defaults: { ...WAGON, height: 44 },
    least: { height: 31 },
    params: {
      hopperAngle: deg("Hopper angle", "Shape", [30, 60, 75], "Slope of the funnel ends from the horizontal."),
      rimHeight: mm("Upright rim height", "Shape", [3, 8, 24], "Upright part of the walls above the slopes."),
      wallThickness,
      loadHeight: loadHeight(3, "How far the load rises above the rim."),
    },
    options: {
      ribs: count("Ribs", "Details", [0, 5, 8], "Vertical ribs along each side."),
      load: pick("Load", "Load", "grain", { none: "Empty", coal: "Coal", grain: "Grain", gravel: "Gravel" }, "What the hopper carries."),
    },
    colors: { body: colour("Body", "painted", "#4f7a94"), ribs: colour("Ribs and rim", "painted", "#3a5c70"), load: colour("Load", "plastic", "#e2bd66") },
    tops: (p, o) => [{ z: p.height, param: "height" }, ...(o.load === "none" ? [] : [{ z: p.height + p.loadHeight, param: "loadHeight" }])],
    problems: (p) => {
      const slope = p.height - p.deckHeight - p.rimHeight;
      return [
        bodyAboveDeck(p, 12), wallsFit(p),
        problem(slope < 4, "rimHeight", "The rim leaves less than 4 mm for the sloping part."),
        problem((2 * slope) / Math.tan(rad(p.hopperAngle)) > p.bodyLength - 2 * p.wallThickness - 12, "hopperAngle", "The slopes meet before they reach the bottom. Use a steeper angle."),
      ];
    },
    presets: [
      { id: "hopper-harvest", name: "Harvest", description: "A blue hopper full of golden grain." },
      { id: "hopper-colliery", name: "Colliery", description: "A dark hopper with 45 degree ends and a heap of coal.", params: { hopperAngle: 45, rimHeight: 10, height: 42, loadHeight: 5 }, options: { load: "coal", ribs: 3 }, colors: { body: "#5d5552", ribs: "#b5653a", load: "#25282b" } },
    ],
  }),

  archetype("coach", {
    label: "Passenger coach", kind: "wagon",
    description: "Coach with a row of windows and an arched roof.",
    defaults: WAGON,
    least: { height: 33 },
    params: {
      wallThickness,
      roofRadius: roofRadius(35),
      windowWidth: mm("Window width", "Windows", [4, 8, 24], "Width of each window."),
      windowHeight: windowHeight(9),
      doorWidth: mm("Door width", "Doors", [4, 7, 14], "Width of the doors at both ends."),
      clerestoryHeight: mm("Raised roof height", "Roof", [1, 2.5, 6], "Height of the raised middle part of the roof."),
    },
    options: {
      windowCount: count("Windows per side", "Windows", [1, 4, 10], "Windows along each side."),
      doors: flag("Doors", "Doors", true, "Door panels at both ends."),
      clerestory: flag("Raised roof", "Roof", true, "A raised middle part along the roof."),
      hollow: flag("Hollow", "Shape", true, "Makes the windows see-through and saves material."),
    },
    colors: { body: colour("Lower body", "painted", "#8c2f39"), upper: colour("Upper body", "painted", "#f1e3c6"), roof: colour("Roof", "painted", "#5b6268"), doors: colour("Doors", "wood", "#a8743f") },
    tops: (p, o) => [o.clerestory ? { z: p.height + p.clerestoryHeight, param: "clerestoryHeight" } : { z: p.height, param: "height" }],
    problems: (p, o) => {
      const n = Number(o.windowCount);
      const needed = n * p.windowWidth + (n + 1) * 2 + (o.doors ? 2 * (p.doorWidth + Math.max(2.4 + p.printClearance, p.cornerRadius + 0.5) - 2) : 0);
      return [
        bodyAboveDeck(p, 14), ...roofFits(p), wallsFit(p),
        problem(p.windowHeight > sideWall(p) - 6.2, "windowHeight", `The windows are too tall for the side wall (${sideWall(p).toFixed(1)} mm, and 6.2 mm must remain).`),
        problem(needed > p.bodyLength - 4, "windowCount", `Windows and doors need ${needed} mm, but only ${p.bodyLength - 4} mm are free.`),
      ];
    },
    presets: [
      { id: "coach-heritage", name: "Heritage", description: "A burgundy and cream coach with a raised roof." },
      { id: "coach-seaside", name: "Seaside", description: "A light blue coach with three large windows.", params: { windowWidth: 13, windowHeight: 10, roofRadius: 50 }, options: { windowCount: 3, clerestory: false }, colors: { body: "#4d9cc0", upper: "#f4f7f5", roof: "#e9dcc0", doors: "#e9a13b" } },
    ],
  }),

  archetype("log", {
    label: "Log wagon", kind: "wagon",
    description: "Skeleton wagon with stakes holding a stack of logs.",
    defaults: { ...WAGON, height: 42 },
    params: {
      logDiameter: mm("Log diameter", "Logs", [5, 9, 24], "Diameter of each log."),
      logLength: mm("Log length", "Logs", [20, 66, 156], "Length of the logs."),
      bolsterHeight: mm("Bolster height", "Stakes", [1.5, 3, 8], "Height of the cross beams under the logs. From 2.4 a hidden dowel holds each beam, if it is also 6 wide."),
      bolsterWidth: mm("Bolster width", "Stakes", [3, 6, 14], "Width of the cross beams along the wagon. From 6 a hidden dowel holds each beam, if it is also 2.4 high."),
      stakeThickness: mm("Stake thickness", "Stakes", [2, 3, 6], "Thickness of the stakes across the wagon."),
      stakeAngle: deg("Stake angle", "Stakes", [75, 90, 90], "Slope of the stakes from the horizontal. The body width is measured at their tops."),
    },
    options: { bottomLogs: count("Logs in the bottom row", "Logs", [1, 3, 5], "Each row above has one log fewer."), layers: count("Rows of logs", "Logs", [1, 2, 3], "Rows stacked on each other.") },
    colors: { frame: colour("Bolsters and stakes", "painted", "#a63d2f"), logs: colour("Logs", "wood", "#b98550") },
    tops: (p, o) => [
      { z: p.height, param: "height" },
      { z: p.deckHeight + p.bolsterHeight + p.logDiameter * (1 + ((Number(o.layers) - 1) * Math.sqrt(3)) / 2), param: "logDiameter" },
    ],
    problems: (p, o) => {
      const lean = (p.height - p.deckHeight - p.bolsterHeight) / Math.tan(rad(p.stakeAngle));
      return [
        problem(p.height < p.deckHeight + p.bolsterHeight + p.logDiameter / 2, "height", "The stakes must reach at least the middle of the bottom logs."),
        problem(Number(o.bottomLogs) * p.logDiameter > p.bodyWidth - 2 * p.stakeThickness - 2 * lean, "logDiameter", "The bottom row of logs does not fit between the stakes."),
        problem(Number(o.layers) > Number(o.bottomLogs), "layers", "There are more rows than logs in the bottom row."),
        problem(p.logLength > p.bodyLength, "logLength", "The logs are longer than the wagon."),
        problem(4 * p.bolsterWidth > p.bodyLength, "bolsterWidth", "The bolsters are too wide for this wagon."),
      ];
    },
    presets: [
      { id: "log-pinewood", name: "Pinewood", description: "Five pine logs on a red frame." },
      { id: "log-big-oak", name: "Big Oak", description: "Three thick trunks on a dark frame.", params: { logDiameter: 12, logLength: 62, height: 40 }, options: { bottomLogs: 2 }, colors: { frame: "#3f4a3c", logs: "#8a5a34" } },
    ],
  }),
];

export const CATALOG: Readonly<Record<ArchetypeId, Archetype>> = Object.fromEntries(list.map((a) => [a.id, a])) as Record<ArchetypeId, Archetype>;

/** Safe for untrusted strings: "constructor" and friends are not archetypes. */
export const isArchetypeId = (value: unknown): value is ArchetypeId => (ARCHETYPE_IDS as readonly unknown[]).includes(value);

export const ALL_PRESETS: { archetype: ArchetypeId; preset: Preset }[] = list.flatMap((a) => a.presets.map((preset) => ({ archetype: a.id, preset })));
