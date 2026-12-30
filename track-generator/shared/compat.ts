/**
 * Every Brio-compatibility number the app uses, with its range, confidence and sources.
 * Source documents: docs/research/brio-dimensions.md (a unit test compares this table with the JSON block there) and, for joints
 * and supports, docs/research/track-dimensions.md.
 *
 * HEIGHT DATUM of this table: the GROOVE FLOOR, where the wheel treads run (models of pieces have Z = 0 on the table). The
 * research JSON uses the TRACK TOP. Track top = groove floor + groove depth (3 mm). Every height here is named `...AboveGrooveFloor` and was
 * converted with `aboveGrooveFloor()`; no field holds a height above any other level.
 */

export type Confidence = "high" | "medium" | "medium-low" | "low" | "none";
export type Datum = "groove-floor" | null;

export interface Source {
  title: string;
  url: string | null;
}

export const SOURCES = {
  research: { title: "docs/research/brio-dimensions.md (derived or estimated there)", url: null },
  "research-track": { title: "docs/research/track-dimensions.md (derived or estimated there)", url: null },
  "own-sketch": { title: "Honza's own measurements of a bought pylon", url: null },
  "woodenrailway-track": { title: "woodenrailway.info track guide", url: "https://woodenrailway.info/track/brio-track-guide" },
  "woodenrailway-axle": { title: "woodenrailway.info, single-axle assembly", url: "https://woodenrailway.info/blog/disassembly/the-single-axle-assembly" },
  wikipedia: { title: "Wikipedia: Wooden toy train", url: "https://en.wikipedia.org/wiki/Wooden_toy_train" },
  torwanbukaj: { title: "torwanbukaj track generator", url: "https://github.com/torwanbukaj/ikea-brio-others-compatible-train-tracks-generator/blob/HEAD/src/train_tracks_generator.scad" },
  "openscad-brio": { title: "OpenSCAD-Brio parametric tracks", url: "https://github.com/cj0ne5/OpenSCAD-Brio/blob/HEAD/parametric_tracks.scad" },
  "dotscad-track": { title: "dotscad tracklib", url: "https://github.com/dotscad/trains/blob/HEAD/tracklib.scad" },
  "dotscad-wheel": { title: "dotscad wheel measurements", url: "https://github.com/dotscad/trains/blob/HEAD/parts-wooden/wheel.scad" },
  "wtrak-track": { title: "wTrak track dimensions", url: "https://wtrak.org/cncDimDetails.htm" },
  "wtrak-loco": { title: "wTrak locomotive", url: "https://wtrak.org/locomotive.htm" },
  holzeisenbahn: { title: "deine-holzeisenbahn.de tracks", url: "https://www.deine-holzeisenbahn.de/brio/schienen-weichen/" },
  "holzeisenbahn-compat": { title: "deine-holzeisenbahn.de compatibility", url: "https://www.deine-holzeisenbahn.de/kompatibilitaet/" },
  ibash: { title: "ibash/brio-train (caliper measurements)", url: "https://github.com/ibash/brio-train" },
  "s-light": { title: "s-light/woodtrain-locomotive", url: "https://github.com/s-light/woodtrain-locomotive" },
  teknosofen: { title: "Teknosofen/BrioTrain", url: "https://github.com/Teknosofen/BrioTrain/blob/HEAD/docs/design-description.md" },
  "track-geometry": { title: "brio-track-geometry", url: "https://github.com/pavelsvitek/brio-track-geometry" },
  track60: { title: "cscott/3d-track60", url: "https://github.com/cscott/3d-track60" },
  "brio-pylon": { title: "Brio-Pylon", url: "https://github.com/bickerdyke/Brio-Pylon" },
  dshr: { title: "dshr: Brio-compatible Big Boy", url: "https://blog.dshr.org/2022/12/brio-compatible-big-boy-model.html" },
  coolshop: { title: "Product page and photo of loco 33595", url: "https://www.coolshop.co.uk/product/brio-battery-powered-engine-33595/AK457U/" },
  "rails-of-sheffield": { title: "Product page of lumber wagon 33696", url: "https://railsofsheffield.com/products/brio-33696-brio-world-lumber-loading-wagon" },
  toptoyusa: { title: "Product page of tanker 33472", url: "https://toptoyusa.com/product/brio-33472-safari-world-tanker-wagon/" },
  janhouwers: { title: "JanHouwers/Brio-Train assembly", url: "https://github.com/JanHouwers/Brio-Train/blob/HEAD/docs/assembly.md" },
  brianherbert: { title: "brianherbert box-cab locomotive", url: "https://github.com/brianherbert/3d-models/tree/HEAD/brio-battery-box-cab-locomotive" },
  papas: { title: "Papa's Wooden Toys", url: "https://papaswoodentoys.com/build-your-own-wooden-train-cars/" },
  traination: { title: "Traination", url: "https://github.com/cozyprintedlamps-bit/Traination" },
  freedblog: { title: "freedblog home-made wooden cars", url: "https://freedblog.blogspot.com/2012/09/homemade-wooden-train-cars.html" },
  "us-3850310": { title: "Patent US 3850310", url: "https://patents.google.com/patent/US3850310A/en" },
  "us-6352463": { title: "Patent US 6352463", url: "https://patents.google.com/patent/US6352463B2/en" },
  "en71-1": { title: "EN 71-1:2011+A3", url: "https://law.resource.org/pub/eu/toys/en.71.1.2014.html" },
  "cfr-1501": { title: "16 CFR 1501.4", url: "https://www.law.cornell.edu/cfr/text/16/1501.4" },
  "cfr-1262": { title: "16 CFR 1262.3", url: "https://www.law.cornell.edu/cfr/text/16/1262.3" },
} as const satisfies Record<string, Source>;

export type SourceId = keyof typeof SOURCES;

export interface Quantity {
  label: string;
  nominal: number;
  min: number;
  max: number;
  unit: "mm" | "deg";
  /** "groove-floor" for a height above the groove floor, null for a plain size. */
  datum: Datum;
  confidence: Confidence;
  derived?: boolean;
  note: string;
  sources: SourceId[];
  /** Where the value sits in the research JSON, and that value's own zero level. Empty: from the prose only. */
  research: { path: string; datum: "track-top" | null }[];
}

const GROOVE_DEPTH = 3;

/** Convert a height above the track top into a height above the groove floor. */
export const aboveGrooveFloor = (aboveTop: number): number => aboveTop + GROOVE_DEPTH;
/** Convert a height above the groove floor into a height above the track top. */
export const aboveTrackTop = (aboveFloor: number): number => aboveFloor - GROOVE_DEPTH;

type Range = [nominal: number, min: number, max: number];
type Extra = Partial<Pick<Quantity, "derived" | "unit">>;

const size = (label: string, path: string | null, [nominal, min, max]: Range, confidence: Confidence, sources: SourceId[], note: string, extra: Extra = {}): Quantity =>
  ({ label, nominal, min, max, unit: "mm", datum: null, confidence, note, sources, research: path ? [{ path, datum: null }] : [], ...extra });

/** A height the research states above the TRACK TOP; stored above the groove floor. */
const heightFromTrackTop = (label: string, path: string, range: Range, confidence: Confidence, sources: SourceId[], note: string, extra: Extra = {}): Quantity => {
  const [nominal, min, max] = range.map(aboveGrooveFloor) as Range;
  return { ...size(label, null, [nominal, min, max], confidence, sources, note, extra), datum: "groove-floor", research: [{ path, datum: "track-top" }] };
};

const magnetCentre = heightFromTrackTop("Magnet centre height", "coupler.magnet_centre_z", [10, 9, 13], "medium-low", ["coolshop", "brianherbert", "janhouwers", "papas", "traination"],
  "The weakest critical number. Sources give 10, 13 or 16 above the track; photo evidence supports 13 above the groove floor. Measure one real wagon.");
magnetCentre.research.push({ path: "coupler.magnet_centre_above_groove_floor", datum: null });

export const COMPAT = {
  trackWidth: size("Track width", "track.width", [40, 40, 41.2], "high", ["woodenrailway-track", "wikipedia", "openscad-brio", "wtrak-track"], "US track is slightly wider (41.2)."),
  trackThickness: size("Track thickness", "track.thickness", [12, 11, 12.7], "high", ["woodenrailway-track", "wikipedia", "holzeisenbahn-compat", "wtrak-track"], "Some discount track is 11 thick."),
  grooveWidth: size("Groove width", "track.groove_width", [6, 5.2, 6.75], "high", ["ibash", "s-light", "woodenrailway-track", "torwanbukaj"], "Walls taper, so width depends on where it is measured. Design wheels for 5.2."),
  grooveDepth: size("Groove depth", "track.groove_depth", [GROOVE_DEPTH, 2.9, 3.2], "high", ["ibash", "woodenrailway-track", "holzeisenbahn"], "Converts heights between the track top and the groove floor."),
  grooveSpacing: size("Groove centre spacing", "track.groove_spacing", [25.5, 24.5, 26.2], "medium", ["ibash", "s-light", "openscad-brio", "wtrak-track"], "The popular 26 is not what the documented caliper measurement gives (25.53)."),
  curveLargeRadius: size("Large curve, centreline radius", "track.curve_large_centre_radius", [202, 200, 203], "high", ["woodenrailway-track", "track60", "track-geometry"], "Often quoted as 182, which is the inner edge."),
  curveSmallRadius: size("Small curve, centreline radius", "track.curve_small_centre_radius", [110, 107.5, 110], "medium", ["woodenrailway-track", "track60", "dotscad-track"], "Often quoted as 90, which is the inner edge."),
  curveAngle: size("Curve angle", "track.curve_angle_deg", [45, 45, 45], "high", ["woodenrailway-track", "holzeisenbahn", "track-geometry"], "Eight curves make a full circle.", { unit: "deg" }),
  doubleTrackSpacing: size("Double track spacing", "track.double_track_spacing", [46, 46, 46], "high", ["woodenrailway-track"], "Two vehicles pass on straights only if each is narrower than this."),
  levelRise: size("Level-to-level rise", "track.level_rise", [64, 62, 64], "high", ["woodenrailway-track", "openscad-brio", "brio-pylon", "track60"], "Rise of one ascending track, 216 long."),

  wheelDiameter: size("Wheel diameter", "wheel.diameter", [20.4, 19.4, 24], "high", ["dotscad-wheel", "dshr", "coolshop"], "BRIO 20.4, Thomas 19.4, BigJigs 21.8, Early Engineers 24. Wheels of 24-26 do run."),
  wheelTreadWidth: size("Wheel tread width", "wheel.tread_width", [3.5, 3, 4], "medium", ["dotscad-wheel", "ibash", "teknosofen", "brianherbert"], "A 5.0 tread left only 0.1 per side in a 5.2 groove and did not work."),
  wheelEdgeRound: size("Wheel edge rounding", "wheel.edge_round", [0.8, 0.5, 2], "low", ["janhouwers", "ibash"], "Rounding the edges helps on curves as much as narrowing the tread."),
  wheelGauge: size("Wheel gauge, centre to centre", "wheel.gauge", [25.5, 25, 26], "medium", ["ibash", "s-light"], "Follows the groove spacing."),


  magnetCentreAboveGrooveFloor: magnetCentre,

  undersideAboveGrooveFloor: heightFromTrackTop("Underbody height", "body.underside_z", [2.5, 2, 5], "medium", ["dshr"], "Leaves 2.5 above the track top on a genuine model."),
  topAboveGrooveFloor: heightFromTrackTop("Overall height", "body.top_z", [46, 32, 47], "high", ["coolshop", "rails-of-sheffield", "toptoyusa"], "49 above the groove floor is safe wherever BRIO battery locos go."),
  wheelbase: size("Wheelbase, two rigid axles", "body.wheelbase", [40, 30, 51], "medium", ["ibash", "teknosofen", "brianherbert", "coolshop"], "Loco 33595 has about 51 (from a photo); compatible designs use 32-46."),

  bridgeAboveGrooveFloor: heightFromTrackTop("Clear height under a bridge", "clearance.bridge_z", [52, 48, 52], "medium", ["research", "woodenrailway-track"], "One level (64) minus the upper track (12), if nothing hangs below it.", { derived: true }),

  // From the prose of the research document, not in its JSON block.
  rampCrestRadius: size("Ramp crest radius", null, [198, 198, 198], "medium", ["research"], "Section 8: two equal arcs rising 64 over 216.", { derived: true }),
  tunnelArchRadius: size("Tunnel arch radius", null, [28.5, 28.5, 28.5], "low", ["openscad-brio"], "Section 7: a CAD value; no BRIO tunnel width was found."),
} satisfies Record<string, Quantity>;

export type CompatKey = keyof typeof COMPAT;

/** Lengths of bought straights. */
export const STRAIGHTS = {
  common: [54, 108, 144, 216],
  rare: [72],
  names: { 54: "A2", 72: "A3, rare", 108: "A1", 144: "A", 216: "D" } as Record<number, string>,
  confidence: "high" as Confidence,
  sources: ["woodenrailway-track", "holzeisenbahn", "track-geometry"] as SourceId[],
};

/** Pegs and sockets as published (docs/research/track-dimensions.md, section 1). A missing size was not given. */
export interface DocumentedJoint {
  label: string;
  peg?: { diameter: number; neck?: number; reach?: number };
  socket?: { diameter: number; slot?: number; reach?: number };
  sources: SourceId[];
}
export const DOCUMENTED_JOINTS: DocumentedJoint[] = [
  { label: "BRIO, fan site (peg 11.5, socket 15 or more)", peg: { diameter: 11.5 }, socket: { diameter: 15 }, sources: ["woodenrailway-track"] },
  { label: "BRIO, printed copy by torwanbukaj", peg: { diameter: 12.5, neck: 6.1, reach: 12 }, socket: { diameter: 12.8, slot: 6.3, reach: 12 }, sources: ["torwanbukaj"] },
  { label: "IKEA Lillabo, by torwanbukaj", peg: { diameter: 12.5, neck: 6.1, reach: 11 }, socket: { diameter: 12.8, slot: 6.3, reach: 11 }, sources: ["torwanbukaj"] },
  { label: "dotscad", peg: { diameter: 12, reach: 12 }, socket: { diameter: 12.6, slot: 7.5, reach: 12 }, sources: ["dotscad-track"] },
  { label: "OpenSCAD-Brio", peg: { diameter: 11.5, neck: 6.5, reach: 11.25 }, socket: { diameter: 13, slot: 7.3, reach: 11 }, sources: ["openscad-brio"] },
  { label: "brio-track-geometry", peg: { diameter: 12.7, neck: 7.144 }, sources: ["track-geometry"] },
];

/** The small-parts test cylinder of EN 71-1 and 16 CFR 1501. */
export const SMALL_PARTS_CYLINDER = { diameter: 31.7, depthMin: 25.4, depthMax: 57.1 };
