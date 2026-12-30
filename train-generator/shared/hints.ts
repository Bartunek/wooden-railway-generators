/**
 * Compatibility hints: how well a vehicle, or a coupled train, plays together with bought parts.
 * Functions here expect a spec that passed validateSpec / validateConsist.
 * Numbers about BRIO come from compat.ts. Thresholds that are this app's own judgement are named constants below.
 */
import { CATALOG, couplerRounding, MAGNET_COVER, MIN_WALL, type ArchetypeId, type ParamDef } from "./catalog.ts";
import { COMPAT, DOCUMENTED_TRACKS, FACTS, MAGNET_STOCK, STRAIGHTS, type CompatKey, type Confidence, type Quantity, type SourceId } from "./compat.ts";
import { curveClearance, curveSweep, fluxIndex, grooveClearance, halfJoint, maxWheelbase, slopeRoom, type Corner, type CurveFit, type HalfJoint } from "./geometry.ts";
import { createSpec, lowestPoints, undersideProfile, validateSpec, type ConsistSpec, type TrainSpec } from "./spec.ts";

export type Severity = "match" | "near" | "ok" | "warn" | "bad";

/**
 * What a usual value rests on. measured: by the user, on a bought wagon, which beats every source. standard: several sources agree on a size of bought track or trains. estimate: few or
 * weak sources. derived: worked out from track sizes. common: what people who build such trains use. convention: a
 * drawing habit. Only a standard may be called one.
 */
export type HintKind = "measured" | "standard" | "estimate" | "derived" | "common" | "convention";

export interface Hint {
  id: string;
  /** The option it also belongs to. */
  option?: string;
  /** Always present with match and near. */
  kind?: HintKind;
  /** One or two words for a label next to the value. Present with match and near, and for advice on a value that is ok. */
  badge?: string;
  param?: string;
  /** match: on a standard value. near: one snap away. ok: free choice or information. warn: works poorly. bad: will not fit. */
  severity: Severity;
  title: string;
  detail: string;
  value: number;
  target?: number;
  /** A change that is known to be valid and to settle this hint. */
  fix?: { param: string; value: number };
  confidence: Confidence;
  sourceIds: SourceId[];
}

export interface Tick {
  value: number;
  label: string;
  /** False for ticks that only inform, such as track lengths. */
  snap: boolean;
  kind: HintKind;
  confidence: Confidence;
  sourceIds: SourceId[];
}

// This app's own judgement, not from any source.
/** Least gap wanted between two coupled bodies in a curve. */
const COMFORTABLE_GAP = 1;
/** Coupler height differences: BRIO's domed contact tolerates some, but nobody published how much. */
const HEIGHT_DIFFERENCE_FINE = 2;
/** ibash found 0.1 mm per side too little for a wheel in its groove. */
const GROOVE_CLEARANCE_TOO_LITTLE = 0.1;
/** A printed axle thicker than the wooden one that snapped in wTrak's child test, with margin. */
const PRINTED_AXLE = 5;
/** Bending strength grows with the cube of the diameter: this is twice that of the axle that snapped. */
const PRINTED_AXLE_LEAST = 4;
/** Less room than this between coupler or hub and the track top is little for uneven joints. Below TRACK_CLEARANCE nothing is built. */
const TRACK_MARGIN = 2;
/** Touching a ramp by this much can lift a wheel half way out of its groove. Less is only worth knowing. */
const LIFT_TOO_MUCH = COMPAT.grooveDepth.nominal / 2;
const ANGLES = [15, 30, 45, 60, 75, 90];
/** Side play and edge rounding that let a longer wheelbase run in tight curves (research, section 8). */
const SIDE_PLAY = 0.5;

/**
 * Magnet centres as the sources give them, all converted to heights above the groove floor
 * (docs/research/brio-dimensions.md, section 5.1). COMPAT holds the narrower range that is worth trying.
 */
export const MAGNET_CENTRE_REPORTS: { value: number; sourceIds: SourceId[] }[] = [
  { value: 12.5, sourceIds: ["traination"] },
  { value: 13, sourceIds: ["brianherbert", "coolshop"] },
  { value: 16, sourceIds: ["janhouwers"] },
  { value: 19, sourceIds: ["papas"] },
];
const reported = MAGNET_CENTRE_REPORTS.map((r) => r.value);
export const MAGNET_CENTRE_RANGE = { min: Math.min(...reported), max: Math.max(...reported) };

/** How far a published size can be trusted. One lone source is not a standard. */
function kindOf(key: CompatKey): HintKind {
  const q: Quantity = COMPAT[key];
  if (q.derived) return "derived";
  return (q.confidence === "high" || q.confidence === "medium") && q.sources.length > 1 ? "standard" : "estimate";
}
const MATCH: Record<HintKind, string> = { measured: "As you measured", standard: "Standard", estimate: "Best estimate", derived: "Worked out", common: "Common size", convention: "Common angle" };
const NEAR: Record<HintKind, string> = { measured: "Near your measurement", standard: "Nearly standard", estimate: "Near the estimate", derived: "Near the limit", common: "Near a common size", convention: "Near a common angle" };
/** The label for a hint of this severity. */
const label = (severity: Severity, kind: HintKind, words = MATCH[kind]): Pick<Hint, "kind" | "badge"> =>
  severity === "match" ? { kind, badge: words } : severity === "near" ? { kind, badge: NEAR[kind] } : {};

const EPS = 1e-6;
const num = (v: number, digits = 1): string => String(Number(v.toFixed(digits)));
const same = (a: number, b: number): boolean => Math.abs(a - b) < 1e-3;

function paramDef(archetype: ArchetypeId, key: string): ParamDef {
  const def = CATALOG[archetype].params.find((d) => d.key === key);
  if (!def) throw new Error(`${archetype} has no parameter "${key}"`);
  return def;
}

/** How close a value must be to a standard one to snap to it. */
export const snapTolerance = (def: ParamDef): number => Math.max(def.step, 0.02 * (def.max - def.min), def.unit === "deg" ? 2 : 0);

// ---------------------------------------------------------------- derived sizes

export interface Measures {
  /** Axle centre above the groove floor. */
  axleHeight: number;
  axleLength: number;
  /** Over the magnet faces, or over the body without couplers. */
  totalLength: number;
  /** Highest point above the groove floor, and the parameter that moves it. */
  overallHeight: number;
  highestParam: string;
  runningBore: number;
  /** Total sideways play of an axle between the hubs and the undercarriage. */
  sidePlay: number;
  magnetPocketDiameter: number;
  couplerHousingDiameter: number;
}

const protrusion = (spec: TrainSpec): number => (spec.options.coupler === "none" ? 0 : spec.params.couplerProtrusion);
const clean = (v: number): number => Number(v.toFixed(6));

export function measure(spec: TrainSpec): Measures {
  const p = spec.params;
  const top = CATALOG[spec.archetype].tops(p, spec.options).reduce((a, b) => (b.z > a.z + EPS ? b : a));
  const pocket = p.magnetDiameter + p.magnetClearance;
  return {
    axleHeight: clean(p.wheelDiameter / 2),
    axleLength: clean(p.gauge + p.hubWidth),
    totalLength: clean(p.bodyLength + 2 * protrusion(spec)),
    overallHeight: clean(top.z),
    highestParam: top.param,
    runningBore: clean(p.axleDiameter + p.axleClearance),
    sidePlay: clean(p.gauge - p.hubWidth - p.chassisWidth),
    magnetPocketDiameter: clean(pocket),
    couplerHousingDiameter: clean(pocket + 2 * p.couplerWall),
  };
}

/**
 * The corners that come closest to the next vehicle in a curve: those of the deck, and whatever stands less rounded above
 * it. A test measures real models of every type against them.
 */
export function outlineCorners(spec: TrainSpec): Corner[] {
  const { params: p, options: o } = spec;
  const [half, side, round] = [p.bodyLength / 2, p.bodyWidth / 2, p.cornerRadius];
  const corner = (x: number, y: number, r: number): Corner => ({ x: x - r, y: y - r, r });
  const corners = [corner(half, side, round)];
  switch (spec.archetype) {
    case "steam": corners.push(corner(half, side, Math.min(round, 0.35 * p["cabLength"]!))); break;
    case "shunter": corners.push(corner(half, side, Math.min(Math.max(0, round - 1), 0.4 * p["cabLength"]!))); break;
    case "streamliner": corners.push(p["tailLength"]! < 2 ? corner(half - 1, side - 0.5, 0) : corner(half - 1, side - 1, 1)); break;
    case "diesel": {
      // Without a nose the cab and its lamps come to the end.
      const nose = p["noseLength"]! >= 1.5 ? p["noseLength"]! : 0;
      corners.push(corner(half - 1 - nose, side - 1, Math.min(Math.max(0, round - 1), 1)), ...(nose === 0 ? [corner(half, 0.7 * side, 0)] : []));
      break;
    }
    case "log": corners.push(corner(p["logLength"]! / 2, (Number(o["bottomLogs"]) * p["logDiameter"]!) / 2, 0)); break;
    case "tanker": corners.push(corner(p["tankLength"]! / 2 - p["endBulge"]!, Math.min(side, p["tankDiameter"]! / 2 + 2), 0)); break;
    case "flat":
      if (o["load"] !== "none") corners.push(corner(p["loadLength"]! / 2, side - (Number(o["stakesPerSide"]) > 0 ? p["stakeDiameter"]! + 1.5 + p.printClearance : 2.5), 0));
      break;
    default: break;
  }
  return corners;
}

/** One side of a coupling in a curve, with the coupler as the model builds it. */
function joint(spec: TrainSpec, radius: number, out = protrusion(spec)): HalfJoint {
  const p = spec.params;
  return halfJoint({
    radius, wheelbase: p.wheelbase, bodyLength: p.bodyLength, protrusion: out, corners: outlineCorners(spec),
    endHalfWidth: measure(spec).couplerHousingDiameter / 2, endRounding: couplerRounding(p.couplerWall), magnetDepth: magnetDepth(spec),
  });
}
/** The plugged coupler has a closed front, which the magnet lies behind. */
const magnetDepth = (spec: TrainSpec): number => (spec.options.coupler === "magnet-press" ? MAGNET_COVER : 0);

const curveFits = new Map<string, number>();
/** Remembered, because it takes a search and most changes do not touch it. */
function limitOf(fit: CurveFit): number {
  const key = Object.values(fit).join();
  let found = curveFits.get(key);
  if (found === undefined) {
    if (curveFits.size > 500) curveFits.clear();
    curveFits.set(key, (found = maxWheelbase(fit)));
  }
  return found;
}

const slopeOf = (spec: TrainSpec) => slopeRoom(undersideProfile(spec).map(({ x, z }): [number, number] => [x, z]), spec.params);

// ---------------------------------------------------------------- ticks and snapping

/** Parameters with one published standard value each. */
const STANDARDS: Record<string, { quantity: CompatKey; why: string; max?: number; kind?: HintKind; note?: string }> = {
  wheelDiameter: { quantity: "wheelDiameter", why: "Wheels outside the common sizes change the axle height and may drag or sit oddly next to bought vehicles.", max: 26 },
  wheelWidth: { quantity: "wheelTreadWidth", why: "A wide tread binds in the groove, a narrow one wanders and wears it." },
  hubWidth: { quantity: "wheelHubWidth", why: "The hub controls the side play of the wheels." },
  wheelEdgeRadius: { quantity: "wheelEdgeRound", why: "Sharp tread edges catch the groove walls in curves." },
  gauge: { quantity: "wheelGauge", why: "The wheels no longer run in the middle of the grooves." },
  chassisWidth: { quantity: "undercarriageWidth", why: "Bought wheel sets expect about 20 mm between the wheels." },
  underbodyHeight: { quantity: "undersideAboveGrooveFloor", why: "The chassis may scrape on track joints and ramps.", note: "Measured under one genuine model." },
  magnetDiameter: { quantity: "magnetDiameter", why: "This is outside the magnet sizes seen in compatible builds.", kind: "common" },
  magnetThickness: { quantity: "magnetThickness", why: "This is outside the magnet sizes seen in compatible builds.", kind: "common" },
  couplerHeight: { quantity: "magnetCentreAboveGrooveFloor", why: "The magnet may miss the magnet of a bought vehicle.",
    note: `The least certain size of all: sources put it from ${MAGNET_CENTRE_RANGE.min} to ${MAGNET_CENTRE_RANGE.max} mm above the groove floor, and a photo supports 13. Measure one real wagon.` },
  couplerProtrusion: { quantity: "couplerProtrusion", why: "Short couplers let bodies touch in curves, long ones swing out." },
};
/** Without a coupler these mean nothing. */
export const COUPLER_PARAMS: ReadonlySet<string> = new Set(["magnetDiameter", "magnetThickness", "magnetClearance", "couplerWall", "couplerHeight", "couplerProtrusion"]);

const tick = (value: number, text: string, key: CompatKey, snaps = true, kind = kindOf(key)): Tick =>
  ({ value: clean(value), label: text, snap: snaps, kind, confidence: COMPAT[key].confidence, sourceIds: COMPAT[key].sources });

/** How far the vehicle's highest point lies above its `height` parameter, if that parameter moves it. */
function heightOffset(spec: TrainSpec): number {
  const top = measure(spec).overallHeight;
  const raised = measure({ ...spec, params: { ...spec.params, height: spec.params.height + 0.01 } }).overallHeight;
  return raised > top + 0.005 ? top - spec.params.height : 0;
}

/**
 * Standard values on a parameter's slider. Length and height standards are overall sizes, so their ticks depend on the
 * couplers and on what stands on the roof: pass the current spec to place them exactly.
 */
export function paramTicks(archetype: ArchetypeId, key: string, spec: TrainSpec = createSpec(archetype), known: Known = {}): Tick[] {
  const def = paramDef(archetype, key);
  const loco = CATALOG[archetype].kind === "loco";
  let ticks: Tick[] = [];
  if (key === "couplerHeight" && known.magnetHeight !== undefined)
    ticks = [{ value: known.magnetHeight, label: "As you measured on a bought wagon", snap: true, kind: "measured", confidence: "high", sourceIds: [] }];
  else if (def.unit === "deg")
    ticks = ANGLES.map((a) => a === COMPAT.curveAngle.nominal
      ? { ...tick(a, "45°, the track curve unit", "curveAngle", true, "convention") }
      : { value: a, label: `${a}°`, snap: true, kind: "convention", confidence: "none", sourceIds: [] });
  else if (key === "axleDiameter")
    ticks = spec.options.assembly === "printed-axle" ? [] : [tick(COMPAT.axleDiameterMetal.nominal, "3 mm rod, usual DIY size", "axleDiameterMetal", true, "common"), tick(COMPAT.axleDiameterBrio.nominal, "BRIO's own axles", "axleDiameterBrio", true, "common")];
  else if (key === "bodyWidth")
    ticks = [tick(COMPAT.bodyWidthWagon.nominal, "Bought wagons", "bodyWidthWagon"), tick(COMPAT.bodyWidthLoco.nominal, "Bought locomotives", "bodyWidthLoco")];
  else if (key === "height") {
    const offset = heightOffset(spec);
    ticks = [
      tick(COMPAT.topAboveGrooveFloor.nominal - offset, "As tall as bought locomotives", "topAboveGrooveFloor"),
      tick(COMPAT.topForIkeaTunnelAboveGrooveFloor.nominal - offset, "Clears low IKEA tunnels", "topForIkeaTunnelAboveGrooveFloor"),
    ];
  } else if (key === "deckHeight") ticks = [tick(COMPAT.deckTopAboveGrooveFloor.nominal, "Deck of a bought locomotive", "deckTopAboveGrooveFloor")];
  else if (key === "bodyLength") {
    const couplers = 2 * protrusion(spec);
    const lengths = loco ? [tick(COMPAT.lengthLoco.nominal - couplers, "Typical locomotive", "lengthLoco", true, "common")]
      : [tick(COMPAT.lengthWagonShort.nominal - couplers, "Typical short wagon", "lengthWagonShort", true, "common"), tick(COMPAT.lengthWagonLong.nominal - couplers, "Typical long wagon", "lengthWagonLong", true, "common")];
    const track = [...STRAIGHTS.common, ...STRAIGHTS.rare].map((t): Tick =>
      ({ value: clean(t - couplers), label: `As long as track ${STRAIGHTS.names[t]} (${t}), for information`, snap: false, kind: "common", confidence: STRAIGHTS.confidence, sourceIds: STRAIGHTS.sources }));
    ticks = [...lengths, ...track];
  } else if (key === "wheelbase")
    ticks = [
      tick(COMPAT.wheelbaseStrictSmallCurve.nominal, "Cautious estimate for small curves", "wheelbaseStrictSmallCurve"),
      tick(COMPAT.wheelbase.nominal, "Common in compatible designs", "wheelbase", false),
      tick(COMPAT.wheelbase.max, "Longest seen on a BRIO locomotive", "wheelbase", false),
      tick(COMPAT.wheelbaseStrictLargeCurve.nominal, "Cautious estimate for large curves", "wheelbaseStrictLargeCurve", false),
    ];
  else if (Object.hasOwn(STANDARDS, key)) {
    const { quantity, kind = kindOf(quantity) } = STANDARDS[key]!;
    ticks = [tick(COMPAT[quantity].nominal, MATCH[kind], quantity, true, kind)];
  }
  const inside = ticks.filter((t) => t.value >= def.min && t.value <= def.max).sort((a, b) => a.value - b.value || Number(b.snap) - Number(a.snap));
  return inside.filter((t, i) => i === 0 || !same(t.value, inside[i - 1]!.value));
}

/** Pulls a value onto a standard one close by. Holding Alt in the UI passes `disabled`. Other values are untouched. */
export function snap(archetype: ArchetypeId, key: string, value: number, { disabled = false, spec, known }: { disabled?: boolean; spec?: TrainSpec; known?: Known } = {}): { value: number; tick: Tick | null } {
  const def = paramDef(archetype, key);
  if (disabled) return { value, tick: null };
  const found = nearest(paramTicks(archetype, key, spec, known), value, snapTolerance(def));
  return found ? { value: found.value, tick: found } : { value, tick: null };
}

const nearest = (ticks: Tick[], value: number, tolerance: number): Tick | null =>
  ticks.filter((t) => t.snap && Math.abs(t.value - value) <= tolerance + EPS).sort((a, b) => Math.abs(a.value - value) - Math.abs(b.value - value))[0] ?? null;

// ---------------------------------------------------------------- hints for one vehicle

const CURVES = [
  { id: "small", label: "small curves", radius: COMPAT.curveSmallRadius },
  { id: "large", label: "large curves", radius: COMPAT.curveLargeRadius },
] as const;

/** What the user found out about their own bought trains. */
export interface Known {
  /** Magnet centre above the table a bought wagon stands on, which is the height above the groove floor. */
  magnetHeight?: number;
}

/** A measured height is the truth for this user. The estimate is only mentioned. */
function measuredHeightHint(value: number, measured: number, found: Severity | undefined, fix: (param: string, value: number) => Pick<Hint, "fix">): Hint {
  const estimate = COMPAT.magnetCentreAboveGrooveFloor;
  const off = clean(Math.abs(value - measured));
  const severity: Severity = same(off, 0) ? "match" : found === "near" ? "near" : off <= HEIGHT_DIFFERENCE_FINE + EPS ? "ok" : "warn";
  return {
    id: "standard:couplerHeight", param: "couplerHeight", severity, value, target: measured, ...label(severity, "measured"),
    title: severity === "match" ? "Magnet height is as you measured" : severity === "warn" ? `Magnet is ${num(off)} mm off the height you measured` : `Magnet is within ${num(off)} mm of the height you measured`,
    detail: `${num(value, 2)} mm; you measured ${num(measured, 2)} mm on a bought wagon, and that counts. For information: published sources put it from ${num(MAGNET_CENTRE_RANGE.min)} to ${num(MAGNET_CENTRE_RANGE.max)} mm above the groove floor, with ${num(estimate.nominal)} as the best estimate.`,
    ...(severity === "match" ? {} : fix("couplerHeight", measured)), confidence: "high", sourceIds: [],
  };
}

/**
 * The hints about one vehicle of a train. A fix that would make the train as a whole worse is left out, too.
 */
export function evaluateIn(train: ConsistSpec, index: number, known: Known = {}): Hint[] {
  const hints = evaluate(train.vehicles[index]!, known);
  if (train.vehicles.length < 2 || !hints.some((h) => h.fix)) return hints;
  const before = collectConsist(train, known).hints;
  return hints.map((h) => {
    if (!h.fix) return h;
    const { fix, ...rest } = h;
    const vehicles = train.vehicles.map((v, i) => (i === index ? { ...v, params: { ...v.params, [fix.param]: fix.value } } : v));
    return anyWorse(before, collectConsist({ ...train, vehicles }, known).hints) ? rest : h;
  });
}

/** All hints. A fix is offered only if it settles its hint and makes nothing else worse. */
export function evaluate(spec: TrainSpec, known: Known = {}): Hint[] {
  const hints = collect(spec, known);
  return hints.map((h) => {
    if (!h.fix) return h;
    const { fix, ...rest } = h;
    const after = collect({ ...spec, params: { ...spec.params, [fix.param]: fix.value } }, known);
    const same = after.find((x) => x.id === h.id);
    const settled = trouble(same) === 0 && same?.severity !== "near";
    return settled && !anyWorse(hints, after) ? h : rest;
  });
}

/** 0 for anything that needs no attention. */
const trouble = (h: Pick<Hint, "severity"> | undefined): number => (h?.severity === "bad" ? 2 : h?.severity === "warn" ? 1 : 0);
const anyWorse = (before: Pick<Hint, "id" | "severity">[], after: Pick<Hint, "id" | "severity">[]): boolean =>
  after.some((x) => trouble(x) > trouble(before.find((y) => y.id === x.id)));

function collect(spec: TrainSpec, known: Known): Hint[] {
  const p = spec.params;
  const type = CATALOG[spec.archetype];
  const m = measure(spec);
  const hints: Hint[] = [];
  const add = (hint: Hint) => hints.push(hint);
  const from = (...keys: CompatKey[]) => ({ confidence: COMPAT[keys[0]!].confidence, sourceIds: [...new Set(keys.flatMap((k) => COMPAT[k].sources as SourceId[]))] });

  /** A fix, rounded to the slider's step in the safe direction, or nothing if it would make the vehicle impossible. */
  const fix = (param: string, value: number, round: "exact" | "down" | "up" = "exact"): Pick<Hint, "fix"> => {
    const { step, min, max } = paramDef(spec.archetype, param);
    const steps = value / step;
    const v = clean(round === "exact" ? value : (round === "down" ? Math.floor(steps + EPS) : Math.ceil(steps - EPS)) * step);
    if (v < min || v > max) return {};
    const changed = { ...spec, params: { ...p, [param]: v } };
    return validateSpec(changed).ok ? { fix: { param, value: v } } : {};
  };

  /** match, near or null, from the ticks of a parameter. */
  const onTick = (param: string): { severity: "match" | "near"; tick: Tick } | null => {
    const def = paramDef(spec.archetype, param);
    const t = nearest(paramTicks(spec.archetype, param, spec, known), p[param]!, snapTolerance(def));
    return t && { severity: same(t.value, p[param]!) ? "match" : "near", tick: t };
  };

  const coupled = spec.options.coupler !== "none";

  // Published values
  for (const [param, { quantity, why, max: usable, kind = kindOf(quantity), note }] of Object.entries(STANDARDS)) {
    if (!coupled && COUPLER_PARAMS.has(param)) continue;
    if (param === "couplerHeight" && known.magnetHeight !== undefined) {
      add(measuredHeightHint(p.couplerHeight, known.magnetHeight, onTick(param)?.severity, fix));
      continue;
    }
    const q = COMPAT[quantity];
    const value = p[param]!;
    const found = onTick(param);
    const outside = value < q.min - EPS || value > (usable ?? q.max) + EPS;
    const severity: Severity = found?.severity ?? (outside ? "warn" : "ok");
    const name = paramDef(spec.archetype, param).label;
    const [is, of] = kind === "standard" ? ["is standard", "standard"] : kind === "common" ? ["is a common size", "common size"] : ["matches the best estimate", "best estimate"];
    const title = { match: `${name} ${is}`, near: `${name} is close to the ${of}, ${num(q.nominal)}`, ok: `${name} is within the usual range`, warn: `${name} is unusual`, bad: "" }[severity];
    add({
      id: `standard:${param}`, param, severity, title, value, target: q.nominal, ...label(severity, kind),
      detail: `${num(value, 2)} mm; ${of} ${num(q.nominal)}, usable ${num(q.min)} to ${num(q.max)}. ${severity === "warn" ? `${why} ` : ""}${note ?? q.note}`,
      ...(severity === "near" || severity === "warn" ? fix(param, q.nominal) : {}), ...from(quantity),
    });
  }
  {
    const found = onTick("deckHeight");
    const severity: Severity = found?.severity ?? "ok";
    const bought = COMPAT.deckTopAboveGrooveFloor.nominal;
    add({
      id: "deck-height", param: "deckHeight", severity, value: p.deckHeight, target: bought, ...label(severity, "estimate"),
      title: severity === "match" ? "Deck as high as on a bought locomotive" : severity === "near" ? `Deck is close to that of a bought locomotive, ${num(bought)}` : "Deck height is a free choice",
      detail: `${num(p.deckHeight, 2)} mm above the groove floor. The deck of one bought locomotive is at about ${num(bought)}, scaled from a photo. It does not affect the fit.`,
      ...(severity === "near" ? fix("deckHeight", bought) : {}), ...from("deckTopAboveGrooveFloor"),
    });
  }

  // Wheels in the groove
  const clearances = (gauge: number, treadWidth: number) => DOCUMENTED_TRACKS.map((t) => ({ ...t, clearance: grooveClearance({ ...t, gauge, treadWidth }) }));
  const runsFreely = (gauge: number, treadWidth: number) => clearances(gauge, treadWidth).every((t) => t.clearance > GROOVE_CLEARANCE_TOO_LITTLE + EPS);
  const tracks = clearances(p.gauge, p.wheelWidth);
  const tread = COMPAT.wheelTreadWidth.nominal;
  const gauge = COMPAT.wheelGauge.nominal;
  const grooveFix = runsFreely(p.gauge, p.wheelWidth) ? {} : runsFreely(p.gauge, tread) ? fix("wheelWidth", tread) : runsFreely(gauge, p.wheelWidth) ? fix("gauge", gauge) : {};
  const tightest = tracks.reduce((a, b) => (b.clearance < a.clearance ? b : a));
  add({
    id: "groove-fit", param: "wheelWidth", value: clean(tightest.clearance),
    severity: tightest.clearance < 0 ? "bad" : tightest.clearance <= GROOVE_CLEARANCE_TOO_LITTLE + EPS ? "warn" : "ok",
    title: tightest.clearance < 0 ? "Wheels do not fit all tracks" : tightest.clearance <= GROOVE_CLEARANCE_TOO_LITTLE + EPS ? "Wheels are very tight in the groove" : "Wheels have room in the groove on straight track",
    detail: `Tightest on ${tightest.label}: ${num(tightest.clearance, 2)} mm on each side. On nominal track: ${num(tracks[0]!.clearance, 2)} mm.`,
    ...grooveFix,
    confidence: "medium", sourceIds: [...new Set(DOCUMENTED_TRACKS.flatMap((t) => t.sources))],
  });
  add({
    id: "axle-height", param: "wheelDiameter", severity: "ok", value: m.axleHeight, title: `Axles sit ${num(m.axleHeight, 2)} mm above the groove floor`,
    detail: "The height always follows from the wheel diameter: it is half of it.", ...from("axleCentreAboveGrooveFloor"),
  });

  // Axles
  if (spec.options.assembly === "printed-axle") {
    const wood = COMPAT.axleDiameterWood.nominal;
    const severity = p.axleDiameter < PRINTED_AXLE_LEAST - EPS ? "warn" : p.axleDiameter < PRINTED_AXLE - EPS ? "near" : "ok";
    add({
      id: "printed-axle", param: "axleDiameter", severity, value: p.axleDiameter, target: PRINTED_AXLE, ...(severity === "near" ? { kind: "common" as const, badge: "A little thin" } : {}),
      title: { warn: "Printed axle is too thin", near: `Printed axle is thinner than the advised ${PRINTED_AXLE} mm`, ok: "Printed axle is as thick as advised" }[severity],
      detail: `A ${num(wood)} mm birch axle snapped within a minute in a child test and left a sharp point. By its diameter alone this one is ${num((p.axleDiameter / wood) ** 3)} times as strong in bending; the weakness between printed layers comes on top. ${severity === "ok" ? "No printed axle has been tested, and steel pins are still the stronger choice." : `Use about ${PRINTED_AXLE} mm, or steel pins.`}`,
      ...(severity === "ok" ? {} : fix("axleDiameter", PRINTED_AXLE)), ...from("axleDiameterWood"),
    });
  } else if (spec.options.assembly === "bought-wheels") {
    add({
      id: "bought-wheels", param: "axleDiameter", severity: "ok", value: p.axleDiameter, title: "Check your wheel set",
      detail: "Set the axle diameter, wheel diameter and tread to the wheels you buy. One set seen in a shop listing has 21 mm wheels on 3.8 mm axles, 28 mm long.",
      confidence: "low", sourceIds: ["research"],
    });
  } else {
    const found = onTick("axleDiameter");
    add({
      id: "steel-axle", param: "axleDiameter", severity: found?.severity ?? "ok", value: p.axleDiameter, target: found?.tick.value ?? COMPAT.axleDiameterMetal.nominal,
      title: found?.severity === "match" ? "Common axle size" : found ? `Axle is close to ${num(found.tick.value)} mm` : "Uncommon axle size",
      detail: `${num(p.axleDiameter, 2)} mm pin, at least ${num(m.axleLength)} mm long. 3 mm rod is the usual DIY choice; BRIO's own axles are 2 mm.`,
      ...label(found?.severity ?? "ok", "common"), ...(found?.severity === "near" ? fix("axleDiameter", found.tick.value) : {}), ...from("axleDiameterMetal", "axleDiameterBrio"),
    });
  }
  const bore = COMPAT.runningBoreFor3mm;
  const [tight, ideal, loose] = [bore.min - 3, bore.nominal - 3, bore.max - 3];
  const boreFits = p.axleClearance >= tight - EPS && p.axleClearance <= loose + EPS;
  add({
    id: "axle-bore", param: "axleClearance", severity: same(p.axleClearance, ideal) ? "match" : boreFits ? "ok" : "warn", ...label(same(p.axleClearance, ideal) ? "match" : "ok", "common", "Common fit"), value: p.axleClearance, target: clean(ideal),
    title: boreFits ? "Axles turn freely" : p.axleClearance < tight ? "Axles may stick" : "Axles may wobble",
    detail: `The bore is ${num(m.runningBore, 2)} mm for a ${num(p.axleDiameter, 2)} mm axle. Printed builds run a 3 mm axle in a 3.4 mm bore.`,
    ...(boreFits ? {} : fix("axleClearance", ideal)), ...from("runningBoreFor3mm"),
  });

  // Curves
  for (const curve of CURVES) {
    const R = curve.radius.nominal;
    const fitOn = (t: { grooveWidth: number; grooveSpacing: number }, change: Partial<CurveFit> = {}): CurveFit => ({
      radius: R, grooveSpacing: t.grooveSpacing, grooveWidth: t.grooveWidth, grooveDepth: COMPAT.grooveDepth.nominal,
      treadWidth: p.wheelWidth, wheelDiameter: p.wheelDiameter, edgeRadius: p.wheelEdgeRadius, gauge: p.gauge, slop: p.axleClearance / p.chassisWidth, ...change,
    });
    const clearedWith = (change: Partial<CurveFit> = {}) => DOCUMENTED_TRACKS.filter((t) => curveClearance(fitOn(t, change), p.wheelbase) >= -EPS);
    const cleared = clearedWith();
    const all = DOCUMENTED_TRACKS.length;
    const nominal = DOCUMENTED_TRACKS[0]!;
    const limit = limitOf(fitOn(nominal));
    const real = COMPAT.wheelbase.max;
    const everywhere = cleared.length === all;
    const inUse = p.wheelbase <= real + EPS || cleared.includes(nominal);
    // What the owner can do better.
    const standardGauge = COMPAT.wheelGauge.nominal;
    const offGauge = !same(p.gauge, standardGauge) && clearedWith({ gauge: standardGauge }).length > cleared.length;
    const wide = p.wheelWidth > COMPAT.wheelTreadWidth.nominal + EPS;
    const sharp = p.wheelEdgeRadius < COMPAT.wheelEdgeRound.min - EPS;
    const stiff = m.sidePlay < SIDE_PLAY - EPS;
    // Large curves are the easy ones: clearing them must not outshine what is said about small ones.
    const severity: Severity = everywhere ? (curve.id === "small" ? "match" : "ok") : !inUse ? "bad" : offGauge || wide || sharp || stiff ? "warn" : "ok";
    const list = (tracks: typeof DOCUMENTED_TRACKS) => tracks.map((t) => t.label).join("; ");
    const reasons = [offGauge && `set the gauge to ${num(standardGauge)} mm (now ${num(p.gauge, 2)})`, wide && `keep the tread at ${num(COMPAT.wheelTreadWidth.nominal)} mm or less (now ${num(p.wheelWidth, 2)})`,
      sharp && `round the tread edges (now ${num(p.wheelEdgeRadius, 2)} mm)`, stiff && `leave at least ${SIDE_PLAY} mm of side play (now ${num(m.sidePlay, 2)})`].filter((x) => x !== false);
    const others = DOCUMENTED_TRACKS.filter((t) => !cleared.includes(t));
    add({
      id: `wheelbase-${curve.id}`, param: "wheelbase", severity, value: p.wheelbase, target: Number.isFinite(limit) ? clean(limit) : p.wheelbase,
      ...(severity === "match" ? { kind: "derived" as const, badge: "Clears by calculation" } : everywhere ? {} : severity === "ok" ? { kind: "derived" as const, badge: "Advice" } : {}),
      title: everywhere ? `By calculation the wheels clear ${curve.label} on all ${all} documented tracks`
        : severity === "bad" ? `Wheelbase is too long for ${curve.label}`
        : severity === "warn" ? `Wheels may bind in ${curve.label}`
        : `By calculation the wheels clear ${curve.label} on ${cleared.length === 0 ? "none" : cleared.length} of ${all} documented tracks`,
      detail: [
        cleared.length > 0 && !everywhere && `Clears: ${list(cleared)}.`, others.length > 0 && `Too tight: ${list(others)}.`,
        Number.isFinite(limit) && `The longest wheelbase for nominal track comes out at ${num(limit)} mm, with both wheels fixed on their axle.`,
        !everywhere && (inUse ? `Bought trains commonly have about ${COMPAT.wheelbase.nominal} mm, one has about ${real}, and they run on such tracks, so the estimate is cautious.` : `The longest wheelbase seen on a real locomotive is about ${real} mm.`),
        reasons.length > 0 && `To help: ${reasons.join(", ")}.`, "A test on your own track decides.",
      ].filter(Boolean).join(" "),
      ...(severity === "bad" ? fix("wheelbase", limit, "down") : severity !== "warn" ? {} : offGauge ? fix("gauge", standardGauge) : wide ? fix("wheelWidth", COMPAT.wheelTreadWidth.nominal) : sharp ? fix("wheelEdgeRadius", COMPAT.wheelEdgeRound.nominal) : fix("chassisWidth", p.gauge - p.hubWidth - SIDE_PLAY, "down")),
      confidence: "medium", sourceIds: [...new Set([...DOCUMENTED_TRACKS.flatMap((t) => t.sources), ...COMPAT.wheelbase.sources])],
    });

    const sweep = curveSweep({ radius: R, wheelbase: p.wheelbase, bodyLength: p.bodyLength, totalLength: m.totalLength, width: p.bodyWidth });
    const reach = Math.max(sweep.inner, sweep.outer);
    const arch = COMPAT.tunnelArchRadius.nominal;
    add({
      id: `overhang-${curve.id}`, param: sweep.inner > sweep.outer ? "wheelbase" : "bodyLength", severity: reach > arch ? "warn" : "ok", value: clean(reach), target: arch,
      title: reach > arch ? `Body swings far out in ${curve.label}` : `Overhang in ${curve.label}`,
      detail: `The body reaches ${num(sweep.inner)} mm inwards and its corners ${num(sweep.outer)} mm outwards from the middle of the track, which is ${COMPAT.trackWidth.nominal / 2} mm wide on each side. One published tunnel leaves ${arch} mm.`,
      ...from("tunnelArchRadius"),
    });

    if (!coupled) continue;
    const most = COMPAT.couplerShiftOnCurve.max;
    const far = sweep.couplerShift > most + EPS;
    const y2 = R ** 2 - (p.wheelbase / 2) ** 2;
    add({
      id: `coupler-shift-${curve.id}`, param: "bodyLength", severity: far ? "warn" : "ok", value: clean(sweep.couplerShift), target: most,
      title: far ? `Couplers swing far out in ${curve.label}` : `Couplers swing out ${num(sweep.couplerShift)} mm in ${curve.label}`,
      detail: `The magnets move ${num(sweep.couplerShift)} mm sideways from the track. Up to ${most} is comfortable, judging by BRIO's own proportions. A shorter body or longer wheelbase reduces it.`,
      ...(far ? fix("bodyLength", 2 * Math.sqrt((R + most) ** 2 - y2) - 2 * p.couplerProtrusion, "down") : {}), ...from("couplerShiftOnCurve"),
    });
    const gapWith = (out: number) => 2 * joint(spec, R, out).bodyGap;
    const gap = gapWith(p.couplerProtrusion);
    const { step, max } = paramDef(spec.archetype, "couplerProtrusion");
    let enough = p.couplerProtrusion;
    while (enough <= max && gapWith(enough) < COMFORTABLE_GAP) enough = (Math.floor(enough / step + EPS) + 1) * step;
    add({
      id: `coupled-gap-${curve.id}`, param: "couplerProtrusion", severity: gap < 0 ? "bad" : gap < COMFORTABLE_GAP ? "warn" : "ok", value: clean(gap), target: COMFORTABLE_GAP,
      title: gap < 0 ? `Coupled bodies collide in ${curve.label}` : gap < COMFORTABLE_GAP ? `Coupled bodies nearly touch in ${curve.label}` : `Coupled bodies stay apart in ${curve.label}`,
      detail: `Between two of these vehicles the inner corners are ${gap < 0 ? `${num(-gap)} mm into each other` : `${num(gap)} mm apart`}. Longer couplers or rounder corners give more room.`,
      ...(gap < COMFORTABLE_GAP ? fix("couplerProtrusion", enough) : {}), ...from("couplerProtrusion", curve.id === "small" ? "curveSmallRadius" : "curveLargeRadius"),
    });
  }
  // Ramps and joints
  const track = COMPAT.grooveDepth.nominal;
  const under = undersideProfile(spec);
  const slope = slopeOf(spec);
  for (const { id, kind, place } of [{ id: "ramp-crest", kind: "crest", place: "top" }, { id: "ramp-dip", kind: "dip", place: "foot" }] as const) {
    const room = slope[kind];
    const { part } = under.find((u) => slopeRoom([[u.x, u.z]], p)[kind] <= room + EPS)!;
    const touches = room < -EPS;
    const lifts = -room >= LIFT_TOO_MUCH - EPS;
    /** The smallest change of one parameter that clears it, if that vehicle can be built. */
    const clears = (param: string, sign: 1 | -1): number | null => {
      const { step, min, max } = paramDef(spec.archetype, param);
      for (let n = Math.floor(p[param]! / step + EPS) + (sign === 1 ? 1 : 0); ; n += sign) {
        const value = clean(n * step);
        if (value < min - EPS || value > max + EPS) return null;
        const changed = { ...spec, params: { ...p, [param]: value } };
        if (slopeOf(changed)[kind] >= 0) return validateSpec(changed).ok ? value : null;
      }
    };
    const longer = touches ? clears("wheelbase", kind === "dip" ? 1 : -1) : null;
    const shorter = touches && part === "coupler" ? clears("couplerProtrusion", -1) : null;
    // Never argue with a height that was measured.
    const higher = touches && part === "coupler" && known.magnetHeight === undefined ? clears("couplerHeight", 1) : null;
    const ways = [longer !== null && `a wheelbase of ${num(longer)} mm`, shorter !== null && `a coupler standing out only ${num(shorter)} mm`,
      higher !== null && `a magnet centre at ${num(higher)} mm, if your own wagons measure so`].filter((x) => x !== false);
    add({
      id, param: part === "coupler" ? "couplerProtrusion" : "wheelbase", severity: lifts ? "warn" : "ok", value: clean(room), target: 0,
      ...(touches && !lifts ? { kind: "derived" as const, badge: "Advice" } : {}),
      title: !touches ? `Clears the ${place} of ramps, by calculation` : lifts ? `The ${part} hits the ${place} of ramps` : `The ${part} may brush the track at the ${place} of a steep ramp`,
      detail: [
        `By calculation, not tested: where a ramp ${kind === "crest" ? "levels out" : "begins"}, the ${part} ${touches ? `would press ${num(-room, 2)} mm into the track` : `keeps ${num(room, 2)} mm clear of the track`}.`,
        lifts ? `That can lift wheels out of the groove, which is only ${num(track)} mm deep. As it is, this vehicle suits flat layouts.` : touches && `The groove is ${num(track)} mm deep, so the wheels stay in it.`,
        touches && (ways.length > 0 ? `This would clear it: ${ways.join(", or ")}.` : `No single change clears it; a shorter vehicle${kind === "dip" ? " with a longer wheelbase" : ""} helps.`),
      ].filter(Boolean).join(" "),
      ...(lifts && longer !== null ? { fix: { param: "wheelbase", value: longer } } : {}), ...from("rampCrestRadius"),
    });
  }
  const lowest = lowestPoints(spec);
  const [what, z, moves] = lowest.coupler !== null && lowest.coupler <= lowest.hub ? ["coupler", lowest.coupler, "couplerHeight"] : ["hubs", lowest.hub, "hubDiameter"];
  const above = z - track;
  const little = above < TRACK_MARGIN - EPS;
  add({
    id: "track-clearance", param: moves, severity: little ? "warn" : "ok", value: clean(above), target: TRACK_MARGIN,
    title: little ? `The ${what} ${what === "hubs" ? "come" : "hangs"} close to the track` : "Coupler and hubs clear level track",
    detail: `The lowest point of the ${what} is ${num(above, 2)} mm above level track.${little ? ` Track joints are rarely even, so leave at least ${TRACK_MARGIN} mm. That is this app's advice, not a tested figure.` : ""}`,
    ...(!little || (moves === "couplerHeight" && known.magnetHeight !== undefined) ? {} : moves === "couplerHeight" ? fix(moves, p.couplerHeight + TRACK_MARGIN - above, "up") : fix(moves, p.hubDiameter - 2 * (TRACK_MARGIN - above), "down")), confidence: "none", sourceIds: [],
  });
  if (coupled) {
    const small = joint(spec, COMPAT.curveSmallRadius.nominal);
    const large = joint(spec, COMPAT.curveLargeRadius.nominal);
    const depth = magnetDepth(spec);
    add({
      id: "magnet-gap", param: "couplerProtrusion", option: "coupler", severity: "ok", kind: "derived", badge: "Not tested", value: clean(2 * small.magnetGap), target: 2 * depth,
      title: `Magnets are ${num(2 * small.magnetGap)} mm apart in small curves${depth > 0 ? `, and ${num(2 * depth)} mm on straight track` : ""}`,
      detail: `Two of these vehicles meet at an angle of ${num((2 * small.angle * 180) / Math.PI, 0)}° in a small curve. Flat couplers then touch only at their inner edge, with the middles of the magnets ${num(2 * small.magnetGap)} mm apart, and ${num(2 * large.magnetGap)} mm in a large curve.${depth > 0 ? ` The closed front adds ${num(depth)} mm for each magnet, so ${num(2 * depth)} mm even on straight track.` : ""} A magnet pulls much less at a distance, and nobody has tested yet whether this holds a train.`,
      confidence: "none", sourceIds: [],
    });
  }

  // Overall size
  const top = COMPAT.topAboveGrooveFloor;
  const bridge = COMPAT.bridgeAboveGrooveFloor;
  const over = m.overallHeight - top.nominal;
  // Lowering one feature may only reveal another tall one; then no single change is enough.
  const lowered = over > EPS ? fix(m.highestParam, p[m.highestParam]! - over, "down") : {};
  const settles = lowered.fix && measure({ ...spec, params: { ...p, [lowered.fix.param]: lowered.fix.value } }).overallHeight <= top.nominal + EPS;
  const heightSeverity: Severity = same(over, 0) ? "match" : m.overallHeight > bridge.nominal + EPS ? "bad" : m.overallHeight > top.max + EPS ? "warn" : over > EPS ? "near" : "ok";
  add({
    id: "height", param: m.highestParam, severity: heightSeverity, ...label(heightSeverity, "standard", "As bought ones"), value: m.overallHeight, target: top.nominal,
    title: { match: "As tall as bought locomotives", near: "Slightly taller than bought locomotives", ok: "Fits under bridges and tunnels", warn: "May touch bridges and tunnels", bad: "Too tall for bridges" }[heightSeverity],
    detail: `The highest point is ${num(m.overallHeight)} mm above the groove floor. ${num(top.nominal)} is safe wherever BRIO battery locomotives go; a bridge leaves about ${num(bridge.nominal)}, in places only ${num(bridge.min)}.`,
    ...(settles ? lowered : {}), ...from("topAboveGrooveFloor", "bridgeAboveGrooveFloor"),
  });
  const low = COMPAT.topForIkeaTunnelAboveGrooveFloor;
  add({
    id: "height-low-tunnel", param: m.highestParam, severity: "ok", value: m.overallHeight, target: low.nominal,
    title: m.overallHeight <= low.nominal + EPS ? "Clears low IKEA tunnels" : "Too tall for low IKEA tunnels", detail: `They need ${num(low.nominal)} mm or less. ${low.note}`, ...from("topForIkeaTunnelAboveGrooveFloor"),
  });
  const widthKey: CompatKey = type.kind === "loco" ? "bodyWidthLoco" : "bodyWidthWagon";
  const widthTick = onTick("bodyWidth");
  const beside = COMPAT.doubleTrackSpacing.nominal;
  const widthSeverity: Severity = widthTick?.severity ?? (p.bodyWidth >= beside ? "bad" : p.bodyWidth > COMPAT[widthKey].max + EPS ? "warn" : "ok");
  add({
    id: "width", param: "bodyWidth", severity: widthSeverity, ...label(widthSeverity, "standard"), value: p.bodyWidth, target: widthTick?.tick.value ?? COMPAT[widthKey].nominal,
    title: { match: "Same width as bought vehicles", near: "Close to the width of bought vehicles", ok: "Width is fine", warn: "Wider than any bought vehicle", bad: "Too wide to pass another train" }[widthSeverity],
    detail: `Bought wagons are ${COMPAT.bodyWidthWagon.nominal} mm wide and locomotives ${COMPAT.bodyWidthLoco.nominal}. Keep it at ${COMPAT[widthKey].max} or less; double tracks are ${beside} mm apart. No tunnel width was found.`,
    ...(widthTick?.severity === "near" ? fix("bodyWidth", widthTick.tick.value) : widthSeverity === "warn" || widthSeverity === "bad" ? fix("bodyWidth", COMPAT[widthKey].nominal) : {}), ...from(widthKey, "doubleTrackSpacing"),
  });
  const lengthTick = onTick("bodyLength");
  const seen = (key: CompatKey) => `${COMPAT[key].nominal} (${COMPAT[key].min} to ${COMPAT[key].max})`;
  add({
    id: "length", param: "bodyLength", severity: lengthTick?.severity ?? "ok", ...label(lengthTick?.severity ?? "ok", "common", "Typical length"), value: m.totalLength,
    title: lengthTick?.severity === "match" ? "As long as bought vehicles" : lengthTick ? "Close to the length of bought vehicles" : "Length is a free choice",
    detail: `${num(m.totalLength)} mm over the couplers. ${type.kind === "loco" ? `Bought locomotives are about ${seen("lengthLoco")}.` : `Bought wagons are about ${seen("lengthWagonShort")} or ${seen("lengthWagonLong")}.`}`,
    ...(lengthTick ? { target: clean(lengthTick.tick.value + 2 * protrusion(spec)) } : {}), ...(lengthTick?.severity === "near" ? fix("bodyLength", lengthTick.tick.value) : {}),
    ...(type.kind === "loco" ? from("lengthLoco") : from("lengthWagonShort", "lengthWagonLong")),
  });
  const piece = [...STRAIGHTS.common, ...STRAIGHTS.rare].reduce((a, b) => (Math.abs(b - m.totalLength) < Math.abs(a - m.totalLength) ? b : a));
  add({
    id: "length-track", param: "bodyLength", severity: "ok", value: m.totalLength, target: piece, title: "Length compared with track pieces",
    detail: `The nearest straight is ${piece} mm (${STRAIGHTS.names[piece]}). For information only: there is no evidence that bought trains follow track lengths, and it does not affect the fit.`,
    confidence: "none", sourceIds: STRAIGHTS.sources,
  });

  // Angles
  for (const def of type.params.filter((d) => d.unit === "deg")) {
    const found = onTick(def.key);
    const value = p[def.key]!;
    const curveUnit = found?.tick.value === COMPAT.curveAngle.nominal;
    add({
      id: `angle:${def.key}`, param: def.key, severity: found?.severity ?? "ok", ...label(found?.severity ?? "ok", "convention"), value, ...(found ? { target: found.tick.value } : {}),
      title: found?.severity === "match" ? (curveUnit ? "45°, like a curved track" : `Round angle, ${value}°`) : found ? `Close to ${found.tick.value}°` : "Free angle",
      detail: curveUnit ? "Track curves turn 45° each, eight to a circle. This angle is a matter of looks, not of fit." : "15° steps are a drawing convention, not a train standard. This angle does not affect the fit.",
      ...(found?.severity === "near" ? fix(def.key, found.tick.value) : {}), ...(curveUnit ? from("curveAngle") : { confidence: "none" as const, sourceIds: [] }),
    });
  }

  // Coupler, making and safety
  if (coupled) {
    const { magnetDiameter: d, magnetThickness: t } = p;
    const stock = MAGNET_STOCK.some(([sd, st]) => same(sd, d) && same(st, t));
    add({
      id: "magnet-stock", param: "magnetDiameter", severity: stock ? "match" : "ok", ...label(stock ? "match" : "ok", "common"), value: d, title: stock ? "Common magnet size" : "Less common magnet size",
      detail: `${num(d)} x ${num(t)} mm. Sizes seen in builds: ${MAGNET_STOCK.map(([a, b]) => `${a} x ${b}`).join(", ")}.${spec.options.coupler === "magnet-screw" ? " Buy a ring magnet that is countersunk for an M3 screw." : ""}`, ...from("magnetDiameter"),
    });
    const thin = p.couplerWall < MIN_WALL - EPS;
    add({
      id: "coupler-wall", param: "couplerWall", severity: thin ? "warn" : "ok", value: p.couplerWall, target: MIN_WALL, title: thin ? "Thin wall around the magnet" : "Wall around the magnet",
      detail: `At least ${MIN_WALL} mm is this app's advice for printed parts.`, ...(thin ? fix("couplerWall", MIN_WALL) : {}), confidence: "none", sourceIds: [],
    });
    const times = Math.round(fluxIndex(d, t) / FACTS.fluxIndexLimitKG2mm2);
    const loose = spec.options.coupler === "magnet-press";
    add({
      id: "magnet-safety", param: "magnetDiameter", severity: loose ? "warn" : "ok", value: clean(fluxIndex(d, t)), target: FACTS.fluxIndexLimitKG2mm2,
      title: loose ? "Lock every magnet plug with its pin" : "Magnets are held by a screw",
      detail: `Swallowed magnets can cause severe injury. A neodymium magnet of this size is about ${times} times over the toy limit for a loose magnet, so it must never come off. ${loose ? `It sits behind a closed ${MAGNET_COVER} mm front and a plug. Glue alone is not enough: the pin through the plug must be in. A ring magnet with a screw is easier to check.` : "Check regularly that the screws are tight."} This is not a safety certificate.`,
      confidence: "high", sourceIds: ["en71-1", "cfr-1262"],
    });
    add({
      id: "polarity", param: "couplerHeight", severity: "ok", value: p.couplerHeight, title: "Check the polarity before fixing magnets",
      detail: "Front and rear magnets face outwards with opposite poles. Which pole goes in front is not documented, so test against a bought wagon: let the magnet snap onto the wagon's front coupler and mark the touching face. That face points outwards at your rear.",
      confidence: "high", sourceIds: ["us-6352463", "brianherbert"],
    });
  }
  else
    add({
      id: "no-coupler", severity: "warn", value: 0, title: "Cannot couple to bought wagons",
      detail: "This vehicle has no magnets, so it can only run alone or be pushed. Choose a coupler to join it to bought wagons.", confidence: "high", sourceIds: [],
    });
  const cylinder = FACTS.smallPartsCylinder;
  const smallWheel = p.wheelDiameter < cylinder.diameter;
  if (smallWheel)
    add({
      id: "small-parts", param: "wheelDiameter", severity: "ok", value: p.wheelDiameter, target: cylinder.diameter, title: "Loose wheels are small parts",
      detail: `Wheels fit the ${cylinder.diameter} mm test cylinder for small parts, as bought ones do. Make sure they cannot be pulled off, above all for children under three.`, confidence: "high", sourceIds: ["en71-1", "cfr-1501"],
    });
  return hints;
}

const RANK: Severity[] = ["ok", "match", "near", "warn", "bad"];
/** The most important severity among a parameter's hints, or null if it has none. */
export function paramSeverity(hints: Hint[], param: string): Severity | null {
  return hints.filter((h) => h.param === param).reduce<Severity | null>((worst, h) => (worst === null || RANK.indexOf(h.severity) > RANK.indexOf(worst) ? h.severity : worst), null);
}

// ---------------------------------------------------------------- hints for a coupled train

export interface ConsistHint extends Omit<Hint, "fix"> {
  /** Indexes of the vehicles concerned. Empty for the whole train. */
  vehicles: number[];
  fix?: { vehicle: number; param: string; value: number };
}
export interface ConsistReport {
  /** Over the outermost magnet faces, with all couplers touching. */
  totalLength: number;
  hints: ConsistHint[];
}

/** Hints about how the vehicles fit each other. Hints about each vehicle alone come from evaluate(). */
export function evaluateConsist(train: ConsistSpec, known: Known = {}): ConsistReport {
  const report = collectConsist(train, known);
  return {
    ...report,
    hints: report.hints.map((h) => {
      if (!h.fix) return h;
      const { fix, ...rest } = h;
      const old = train.vehicles[fix.vehicle]!;
      const changed = { ...old, params: { ...old.params, [fix.param]: fix.value } };
      if (!validateSpec(changed).ok || anyWorse(collect(old, known), collect(changed, known))) return rest;
      // The vehicle has another neighbour, too.
      const after = collectConsist({ ...train, vehicles: train.vehicles.map((v, i) => (i === fix.vehicle ? changed : v)) }, known).hints;
      return trouble(after.find((x) => x.id === h.id)) === 0 && !anyWorse(report.hints, after) ? h : rest;
    }),
  };
}

function collectConsist(train: ConsistSpec, known: Known): ConsistReport {
  const { vehicles } = train;
  const hints: ConsistHint[] = [];
  const totalLength = clean(vehicles.reduce((sum, v) => sum + measure(v).totalLength, 0));
  const R = COMPAT.curveSmallRadius.nominal;
  const reference = known.magnetHeight ?? COMPAT.magnetCentreAboveGrooveFloor.nominal;

  for (let i = 0; i + 1 < vehicles.length; i++) {
    const [a, b] = [vehicles[i]!, vehicles[i + 1]!];
    const pair = [i, i + 1];
    const names = `Vehicles ${i + 1} and ${i + 2}`;
    if (a.options.coupler === "none" || b.options.coupler === "none") {
      hints.push({ id: `coupling-missing:${i}`, vehicles: pair, severity: "bad", title: `${names} cannot couple`, detail: "At least one of them has no coupler.", value: 0, confidence: "high", sourceIds: [] });
      continue;
    }
    const difference = clean(Math.abs(a.params.couplerHeight - b.params.couplerHeight));
    const half = Math.min(a.params.magnetDiameter, b.params.magnetDiameter) / 2;
    const severity: Severity = same(difference, 0) ? "match" : difference <= HEIGHT_DIFFERENCE_FINE + EPS ? "ok" : difference <= half + EPS ? "warn" : "bad";
    const off = Math.abs(a.params.couplerHeight - reference) > Math.abs(b.params.couplerHeight - reference) ? i : i + 1;
    const other = vehicles[off === i ? i + 1 : i]!.params.couplerHeight;
    hints.push({
      id: `coupling-height:${i}`, vehicles: pair, param: "couplerHeight", severity, ...(severity === "match" ? { kind: "derived" as const, badge: "Same height" } : {}), value: difference, target: 0,
      title: severity === "match" ? `${names} have their magnets at the same height` : severity === "ok" ? `${names} have their magnets at nearly the same height` : severity === "warn" ? `${names} may couple weakly` : `${names} miss each other's magnets`,
      detail: `The magnet centres differ by ${num(difference)} mm. Domed couplers tolerate some difference; how much is this app's estimate.`,
      ...(severity === "warn" || severity === "bad" ? { fix: { vehicle: off, param: "couplerHeight", value: other } } : {}),
      confidence: "low", sourceIds: ["dshr"],
    });

    const [front, rear] = [joint(a, R), joint(b, R)];
    const shift = (v: TrainSpec) => curveSweep({ radius: R, wheelbase: v.params.wheelbase, bodyLength: v.params.bodyLength, totalLength: measure(v).totalLength, width: v.params.bodyWidth }).couplerShift;
    const gap = front.bodyGap + rear.bodyGap;
    hints.push({
      id: `coupled-gap:${i}`, vehicles: pair, param: "couplerProtrusion", severity: gap < 0 ? "bad" : gap < COMFORTABLE_GAP ? "warn" : "ok", value: clean(gap), target: COMFORTABLE_GAP,
      title: gap < 0 ? `${names} collide in small curves` : gap < COMFORTABLE_GAP ? `${names} nearly touch in small curves` : `${names} stay apart in small curves`,
      detail: `Their inner corners are ${gap < 0 ? `${num(-gap)} mm into each other` : `${num(gap)} mm apart`} on the small curve.`, confidence: "medium", sourceIds: COMPAT.curveSmallRadius.sources,
    });
    const magnets = front.magnetGap + rear.magnetGap;
    const closed = magnetDepth(a) + magnetDepth(b);
    hints.push({
      id: `coupled-magnets:${i}`, vehicles: pair, severity: "ok", kind: "derived", badge: "Not tested", value: clean(magnets), target: closed,
      title: `Magnets of ${names.toLowerCase()} are ${closed > 0 ? `${num(closed)} mm apart on straight track` : "together on straight track"} and ${num(magnets)} mm apart in small curves`,
      detail: "Worked out from the shapes. How well the magnets hold at that distance has not been tested.", confidence: "none", sourceIds: [],
    });
    const apart = Math.abs(shift(a) - shift(b));
    hints.push({
      id: `coupled-shift:${i}`, vehicles: pair, param: "bodyLength", severity: apart > half + EPS ? "warn" : "ok", value: clean(apart), target: half,
      title: apart > half + EPS ? `${names} may uncouple in small curves` : `${names} swing out about equally in small curves`,
      detail: `In a small curve their magnets sit ${num(apart)} mm apart sideways. Vehicles of similar length and wheelbase follow each other best.`, confidence: "low", sourceIds: ["research"],
    });
  }

  const longest = Math.max(...STRAIGHTS.common);
  hints.push({
    id: "train-straights", vehicles: [], severity: "ok", value: totalLength, title: `The train is ${num(totalLength)} mm long`,
    detail: `It covers ${num(totalLength / longest)} long straights of ${longest} mm, or ${num(totalLength / 144)} of 144 mm.`, confidence: STRAIGHTS.confidence, sourceIds: STRAIGHTS.sources,
  });
  const small = 2 * Math.PI * R;
  const large = 2 * Math.PI * COMPAT.curveLargeRadius.nominal;
  hints.push({
    id: "train-loop", vehicles: [], severity: totalLength > small ? "warn" : "ok", value: totalLength, target: clean(small),
    title: totalLength > large ? "Longer than a circle of large curves" : totalLength > small ? "Longer than a circle of small curves" : "Fits a circle of small curves",
    detail: `A circle of eight small curves is ${num(small, 0)} mm around, one of large curves ${num(large, 0)} mm.`, confidence: "medium", sourceIds: COMPAT.curveSmallRadius.sources,
  });
  if (vehicles.some((v) => v.options.coupler !== "none"))
    hints.push({
      id: "polarity", vehicles: [], severity: "ok", value: 0, title: "Use the same polarity on every vehicle",
      detail: "Front and rear magnets of each vehicle face outwards with opposite poles, the same way round on all of them. Vehicles with fixed magnets couple only when they face the same direction. Test against a bought wagon first.",
      confidence: "high", sourceIds: ["us-6352463", "brianherbert"],
    });
  return { totalLength, hints };
}
