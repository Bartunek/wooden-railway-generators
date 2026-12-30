/**
 * Compatibility hints: how well a piece of track, or a layout, goes together with bought track and bought trains.
 * Functions here expect documents that passed validateSpec / validateLayout.
 * Numbers about BRIO come from compat.ts. Thresholds that are this app's own judgement are named constants below.
 */
import { CATALOG, MIN_WALL, TRACK_PARAMS, type ArchetypeId, type ParamDef } from "./catalog.ts";
import { COMPAT, DOCUMENTED_JOINTS, SMALL_PARTS_CYLINDER, STRAIGHTS, type CompatKey, type Confidence, type Quantity, type SourceId } from "./compat.ts";
import { crowding } from "./crowding.ts";
import { curveClearance, grooveClearance, slopeRoom, type CurveFit } from "./geometry.ts";
import { jointFit, type Peg, type Socket } from "./joint.ts";
import { footprint, isUnder, linesOf, overlaps, pegOf, placeLayout, raisedJoints, socketOf, TRAIN_ROOM } from "./layout.ts";
import { pointOn, rampShape, routeLength, shiftArcs, step } from "./routes.ts";
import { createSpec, validateSpec, type LayoutSpec, type PieceSpec } from "./spec.ts";

export type Severity = "match" | "near" | "ok" | "warn" | "bad";

/**
 * What a usual value rests on. measured: by the user, on their own track, which beats every source. standard: several sources
 * agree on a size of bought track. estimate: few or weak sources. derived: worked out from track sizes. common: what people who
 * build such track use. convention: a drawing habit. Only a standard may be called one.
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
  /** False for ticks that only inform. */
  snap: boolean;
  kind: HintKind;
  confidence: Confidence;
  sourceIds: SourceId[];
}

// This app's own judgement, not from any source.
/** Room on each side that a printed peg needs in a printed socket. */
const LEAST_ROOM = 0.15;
/** A joint that can be pulled apart by more than this is sloppy. */
const MOST_PLAY = 3.5;
/** ibash found 0.1 mm per side too little for a wheel in its groove. */
const GROOVE_CLEARANCE_TOO_LITTLE = 0.1;
/** Wheels tip into grooves much wider than this. */
const WIDEST_GROOVE = 7;
/** Below this radius no bought curve exists, and bought trains have not been seen to run. */
const TIGHTEST = COMPAT.curveSmallRadius.min;
/** Touching a ramp by this much can lift a wheel half way out of its groove. */
const LIFT_TOO_MUCH = COMPAT.grooveDepth.nominal / 2;
/** Two equal arcs for the 216 mm and 64 mm of the bought ramp reach this slope in the middle. */
const STEEP = (2 * Math.atan(64 / 216) * 180) / Math.PI;
/** A loop that misses by less than this closes as if it were exact. */
const EXACT = { distance: 0.3, angle: 0.3 };
/** Two neighbours may differ by this much before a wheel feels the step. */
const STEP = 0.3;

/**
 * Two vehicles to try curves and ramps with. Points are [from the middle, above the groove floor]. The wagon is the ordinary one of
 * the train generator; the locomotive is BRIO 33595, scaled from a photo (docs/research/brio-dimensions.md, section 6).
 */
const VEHICLES: { name: string; wheelbase: number; points: [number, number][] }[] = [
  { name: "an ordinary short wagon", wheelbase: 34, points: [[0, 5.5], [34, 5.5], ...rounded(45, 6.6)] },
  { name: "BRIO's locomotive 33595", wheelbase: 51, points: [[0, 7.7], [35, 7.7], ...rounded(45.5, 6.3)] },
];
/** The lower front edge of a coupler, with a rounding of 0.9. */
function rounded(end: number, bottom: number): [number, number][] {
  const r = 0.9;
  return Array.from({ length: 5 }, (_, i) => {
    const a = (i / 4) * (Math.PI / 2);
    return [end - r + r * Math.sin(a), bottom + r - r * Math.cos(a)];
  });
}

/** How far a published size can be trusted. One lone source is not a standard. */
function kindOf(key: CompatKey): HintKind {
  const q: Quantity = COMPAT[key];
  if (q.derived) return "derived";
  return (q.confidence === "high" || q.confidence === "medium") && q.sources.length > 1 ? "standard" : "estimate";
}
const MATCH: Record<HintKind, string> = { measured: "As you measured", standard: "Standard", estimate: "Best estimate", derived: "Worked out", common: "Common size", convention: "Round angle" };
const NEAR: Record<HintKind, string> = { measured: "Near your measurement", standard: "Nearly standard", estimate: "Near the estimate", derived: "Near a useful size", common: "Near a common size", convention: "Near a round angle" };
/** The label for a hint of this severity. */
const label = (severity: Severity, kind: HintKind, words = MATCH[kind]): Pick<Hint, "kind" | "badge"> =>
  severity === "match" ? { kind, badge: words } : severity === "near" ? { kind, badge: NEAR[kind] } : {};

const EPS = 1e-6;
const num = (v: number, digits = 1): string => String(Number(v.toFixed(digits)));
const same = (a: number, b: number): boolean => Math.abs(a - b) < 1e-3;
const clean = (v: number): number => Number(v.toFixed(6));
const list = (items: string[]): string => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items.join());

function paramDef(archetype: ArchetypeId, key: string): ParamDef {
  const def = CATALOG[archetype].params.find((d) => d.key === key);
  if (!def) throw new Error(`${archetype} has no parameter "${key}"`);
  return def;
}

/** How close a value must be to a standard one to snap to it. */
export const snapTolerance = (def: ParamDef): number => Math.max(def.step, Math.min(0.012 * (def.max - def.min), 6), def.unit === "deg" ? 1.5 : 0);

// ---------------------------------------------------------------- what the user measured

/** The user's own bought track. Every size may be missing. */
export interface Known {
  peg?: Peg;
  socket?: Socket;
}

/** How much larger the default socket is than the default peg. */
const LOOSE = {
  diameter: TRACK_PARAMS.socketDiameter.default - TRACK_PARAMS.pegDiameter.default,
  neck: TRACK_PARAMS.slotWidth.default - TRACK_PARAMS.pegNeck.default,
};
/**
 * Sizes for a joint that goes with the user's own track. A measured half is copied, because the bought halves go together; a half that
 * was not measured is made to suit the other one. Kept inside the limits of the sliders, on whole tenths.
 */
export function jointFor({ peg, socket }: Known): Record<string, number> {
  if (!peg && !socket) return {};
  const ours: Peg = peg ?? { diameter: socket!.diameter - LOOSE.diameter, neck: socket!.slot - LOOSE.neck, reach: socket!.reach };
  const theirs: Socket = socket ?? { diameter: peg!.diameter + LOOSE.diameter, slot: peg!.neck + LOOSE.neck, reach: peg!.reach };
  const put = (key: keyof typeof JOINT_OF, value: number): [string, number] => {
    const { min, max } = TRACK_PARAMS[key];
    return [key, Number(Math.min(max, Math.max(min, value)).toFixed(1))];
  };
  return Object.fromEntries([
    put("pegNeck", ours.neck), put("pegDiameter", Math.max(ours.diameter, ours.neck + 2)), put("pegReach", ours.reach),
    put("slotWidth", theirs.slot), put("socketDiameter", Math.max(theirs.diameter, theirs.slot + 2)), put("socketReach", theirs.reach),
  ]);
}
const JOINT_OF = { pegDiameter: 1, pegNeck: 1, pegReach: 1, socketDiameter: 1, slotWidth: 1, socketReach: 1 } as const;

// ---------------------------------------------------------------- derived sizes

export interface Measures {
  /** Outer sizes with pegs, along X, Y and Z. */
  size: [number, number, number];
  min: [number, number, number];
  max: [number, number, number];
  /** Along the middle of the longest track, without pegs. 0 for pieces without track. */
  trackLength: number;
}

export function measure(spec: PieceSpec): Measures {
  const p = spec.params;
  const { routes, ends } = linesOf(spec);
  const [min, max]: [[number, number, number], [number, number, number]] = [[Infinity, Infinity, 0], [-Infinity, -Infinity, 0]];
  const put = (q: { x: number; y: number }, z = 0) => {
    min[0] = Math.min(min[0], q.x); max[0] = Math.max(max[0], q.x);
    min[1] = Math.min(min[1], q.y); max[1] = Math.max(max[1], q.y);
    max[2] = Math.max(max[2], z);
  };
  if (spec.archetype === "support") {
    put({ x: -p["baseDepth"]! / 2, y: -p["baseWidth"]! / 2 });
    put({ x: p["baseDepth"]! / 2, y: p["baseWidth"]! / 2 }, p["height"]! + p["cheekHeight"]!);
  } else if (spec.archetype === "plug") {
    put({ x: -p["pegReach"]! - p["pegDiameter"]! / 2, y: -p["pegDiameter"]! / 2 });
    put({ x: p["pegReach"]! + p["pegDiameter"]! / 2, y: p["pegDiameter"]! / 2 }, p["height"]!);
  } else {
    const [half, H] = [p["trackWidth"]! / 2, p["trackHeight"]!];
    for (const r of routes) {
      const total = routeLength(r);
      const count = Math.max(1, Math.ceil(total / 1.5));
      for (let i = 0; i <= count; i++) {
        const at = pointOn(r, (i * total) / count);
        put(step(at, 0, half), at.z + H);
        put(step(at, 0, -half), at.z + H);
      }
    }
    for (const e of ends) {
      if (e.join !== "peg") continue;
      const [head, r] = [step(e.pose, p["pegReach"]!), p["pegDiameter"]! / 2];
      put({ x: head.x - r, y: head.y - r });
      put({ x: head.x + r, y: head.y + r });
    }
    if (spec.archetype === "buffer") max[2] = H + p["stopHeight"]!;
    if (spec.archetype === "roadcrossing") {
      put({ x: 0, y: half + p["rampLength"]! });
      put({ x: 0, y: -half - p["rampLength"]! });
    }
  }
  return { size: [0, 1, 2].map((k) => clean(max[k as 0] - min[k as 0])) as Measures["size"], min, max, trackLength: routes.length ? clean(Math.max(...routes.map(routeLength))) : 0 };
}

const joins = (spec: PieceSpec, kind: "peg" | "socket"): boolean => spec.archetype !== "plug" ? linesOf(spec).ends.some((e) => e.join === kind) : kind === "peg";
const hasTrack = (spec: PieceSpec): boolean => linesOf(spec).routes.length > 0;

/** Every curve of a piece: its radius and the parameter that decides it. */
function curvesOf(spec: PieceSpec): { radius: number; param: string } | null {
  if (["curve", "sbend", "switch", "wye"].includes(spec.archetype)) return { radius: spec.params["radius"]!, param: "radius" };
  return spec.archetype === "splitter" ? { radius: shiftArcs(spec).radius, param: "length" } : null;
}

// ---------------------------------------------------------------- ticks and snapping

/** Parameters with one published standard value each. */
const STANDARDS: Record<string, { quantity: CompatKey; why: string; max?: number }> = {
  trackWidth: { quantity: "trackWidth", why: "Bridges, supports and stations for bought track may not take it." },
  trackHeight: { quantity: "trackThickness", why: "Wheels meet a step where it joins bought track." },
  grooveWidth: { quantity: "grooveWidth", why: "Wheels bind in narrow grooves and wander in wide ones.", max: WIDEST_GROOVE },
  grooveDepth: { quantity: "grooveDepth", why: "Wheels meet a step where it joins bought track, or the train scrapes along the top." },
  grooveSpacing: { quantity: "grooveSpacing", why: "The grooves do not line up with those of bought track." },
};

const tick = (value: number, text: string, key: CompatKey, snaps = true, kind = kindOf(key)): Tick =>
  ({ value: clean(value), label: text, snap: snaps, kind, confidence: COMPAT[key].confidence, sourceIds: COMPAT[key].sources });
const derived = (value: number, text: string, sourceIds: SourceId[], snaps = true): Tick => ({ value: clean(value), label: text, snap: snaps, kind: "derived", confidence: "medium", sourceIds });

const straightTicks = (): Tick[] => [...STRAIGHTS.common, ...STRAIGHTS.rare].map((v) =>
  ({ value: v, label: `As long as the bought straight ${STRAIGHTS.names[v]}`, snap: true, kind: "standard", confidence: STRAIGHTS.confidence, sourceIds: STRAIGHTS.sources }));

/** Usual values on a parameter's slider. Some depend on the other values: pass the current spec to place them exactly. */
export function paramTicks(archetype: ArchetypeId, key: string, spec: PieceSpec = createSpec(archetype), known: Known = {}): Tick[] {
  const def = paramDef(archetype, key);
  let ticks: Tick[] = [];
  const [small, large, lane] = [COMPAT.curveSmallRadius.nominal, COMPAT.curveLargeRadius.nominal, COMPAT.doubleTrackSpacing.nominal];
  if (Object.hasOwn(JOINT_OF, key) && (known.peg || known.socket)) {
    const value = jointFor(known)[key]!;
    ticks = [{ value, label: "Suits the joint you measured", snap: true, kind: "measured", confidence: "high", sourceIds: [] }];
  } else if (Object.hasOwn(STANDARDS, key) && !(archetype === "gauge" && key === "trackHeight")) ticks = [tick(COMPAT[STANDARDS[key]!.quantity].nominal, "Like bought track", STANDARDS[key]!.quantity)];
  else if (key === "length" || key === "across") {
    if (archetype === "ramp") ticks = [tick(216, "As long as the bought ramp N", "levelRise"), derived(324, "One and a half long straights", ["woodenrailway-track"]), derived(432, "Two long straights", ["woodenrailway-track"])];
    else if (archetype !== "gauge" && archetype !== "buffer") {
      ticks = straightTicks();
      if (def.max >= 432) ticks.push(derived(324, "One and a half long straights", ["woodenrailway-track"]), derived(432, "Two long straights", ["woodenrailway-track"]));
      if (def.max === 324) ticks.push(derived(324, "One and a half long straights", ["woodenrailway-track"]));
    } else if (archetype === "buffer") ticks = straightTicks().filter((t) => t.value <= 144);
  } else if (key === "radius")
    ticks = [
      tick(small, "Bought small curve, E1", "curveSmallRadius"), tick(large, "Bought large curve, E", "curveLargeRadius"),
      ...(["curve"].includes(archetype) ? [derived(small + lane, "Outer lane around a small curve", ["woodenrailway-track"]), derived(large - lane, "Inner lane of a large curve", ["woodenrailway-track"]), derived(large + lane, "Outer lane around a large curve", ["woodenrailway-track"])] : []),
    ];
  else if (key === "spacing") ticks = [tick(lane, "Spacing of bought double track", "doubleTrackSpacing"), ...(archetype === "sbend" ? [derived(2 * lane, "Two lanes over", ["woodenrailway-track"])] : [])];
  else if (key === "rise" || (key === "height" && archetype === "support")) {
    const { nominal, min } = COMPAT.levelRise;
    ticks = [tick(nominal, "One level of bought bridges", "levelRise"), tick(min, "One level of other brands, and Honza's pylon", "levelRise", true, "common"), derived(2 * nominal, "Two levels", COMPAT.levelRise.sources)];
  } else if (key === "angle") {
    const unit = COMPAT.curveAngle.nominal;
    const round = (value: number, text: string): Tick => ({ value, label: text, snap: true, kind: "derived", confidence: "high", sourceIds: COMPAT.curveAngle.sources });
    ticks = archetype === "crossing" ? [tick(unit, "45°, like the bought slanted crossing", "curveAngle"), round(90, "A square crossing")]
      : [round(unit / 2, "Half a bought curve"), tick(unit, "Bought curves turn 45°", "curveAngle"), round(2 * unit, "Two bought curves")];
  } else if (key === "easing") {
    const { largest } = rampShape({ length: spec.params["length"]!, rise: spec.params["rise"]!, easing: 1 });
    const best = Math.floor(largest - 1);
    ticks = [derived(best, "The gentlest bends that fit", ["research-track"])];
  } else if (key === "baseWidth" && archetype === "support") ticks = [tickOfSketch(55)];
  else if (key === "baseDepth") ticks = [tickOfSketch(29)];
  else if (key === "topDepth") ticks = [tickOfSketch(22)];
  else if (key === "cheekHeight") ticks = [tickOfSketch(5)];
  const inside = ticks.filter((t) => t.value >= def.min && t.value <= def.max).sort((a, b) => a.value - b.value || Number(b.snap) - Number(a.snap));
  return inside.filter((t, i) => i === 0 || !same(t.value, inside[i - 1]!.value));
}
const tickOfSketch = (value: number): Tick => ({ value, label: "Like the bought pylon in Honza's sketch", snap: true, kind: "common", confidence: "medium", sourceIds: ["own-sketch"] });

/** Pulls a value onto a usual one close by. Holding Alt in the UI passes `disabled`. Other values are untouched. */
export function snap(archetype: ArchetypeId, key: string, value: number, { disabled = false, spec, known }: { disabled?: boolean; spec?: PieceSpec; known?: Known } = {}): { value: number; tick: Tick | null } {
  if (disabled) return { value, tick: null };
  const found = nearest(paramTicks(archetype, key, spec, known), value, snapTolerance(paramDef(archetype, key)));
  return found ? { value: found.value, tick: found } : { value, tick: null };
}
const nearest = (ticks: Tick[], value: number, tolerance: number): Tick | null =>
  ticks.filter((t) => t.snap && Math.abs(t.value - value) <= tolerance + EPS).sort((a, b) => Math.abs(a.value - value) - Math.abs(b.value - value))[0] ?? null;

// ---------------------------------------------------------------- hints for one piece

/** 0 for anything that needs no attention. */
const trouble = (h: Pick<Hint, "severity"> | undefined): number => (h?.severity === "bad" ? 2 : h?.severity === "warn" ? 1 : 0);
const anyWorse = (before: Pick<Hint, "id" | "severity">[], after: Pick<Hint, "id" | "severity">[]): boolean => after.some((x) => trouble(x) > trouble(before.find((y) => y.id === x.id)));

/** All hints. A fix is offered only if it settles its hint and makes nothing else worse. */
export function evaluate(spec: PieceSpec, known: Known = {}): Hint[] {
  const hints = collect(spec, known);
  return hints.map((h) => {
    if (!h.fix) return h;
    const { fix, ...rest } = h;
    const after = collect({ ...spec, params: { ...spec.params, [fix.param]: fix.value } }, known);
    const now = after.find((x) => x.id === h.id);
    return trouble(now) === 0 && now?.severity !== "near" && !anyWorse(hints, after) ? h : rest;
  });
}

/** Pegs and sockets whose sizes are all known. What was not published is taken as the most favourable. */
const pegs = (own: Socket) => DOCUMENTED_JOINTS.flatMap((j) => (j.peg ? [{ label: j.label, sources: j.sources, peg: { diameter: j.peg.diameter, neck: j.peg.neck ?? Math.min(6.5, own.slot), reach: j.peg.reach ?? own.reach } }] : []));
const sockets = (own: Peg) => DOCUMENTED_JOINTS.flatMap((j) => (j.socket ? [{ label: j.label, sources: j.sources, socket: { diameter: j.socket.diameter, slot: j.socket.slot ?? 7.5, reach: j.socket.reach ?? own.reach } }] : []));

function collect(spec: PieceSpec, known: Known): Hint[] {
  const p = spec.params;
  const type = CATALOG[spec.archetype];
  const hints: Hint[] = [];
  const add = (hint: Hint) => hints.push(hint);
  const from = (...keys: CompatKey[]) => ({ confidence: COMPAT[keys[0]!].confidence, sourceIds: [...new Set(keys.flatMap((k) => COMPAT[k].sources as SourceId[]))] });
  const has = (key: string) => key in p;

  /** A fix, rounded to the slider's step in the safe direction, or nothing if it would make the piece impossible. */
  const fix = (param: string, value: number, round: "exact" | "down" | "up" = "exact"): Pick<Hint, "fix"> => {
    const { step: unit, min, max } = paramDef(spec.archetype, param);
    const steps = value / unit;
    const v = clean(round === "exact" ? value : (round === "down" ? Math.floor(steps + EPS) : Math.ceil(steps - EPS)) * unit);
    if (v < min || v > max) return {};
    return validateSpec({ ...spec, name: "x", params: { ...p, [param]: v } }).ok ? { fix: { param, value: v } } : {};
  };
  /** match, near or null, from the ticks of a parameter. */
  const onTick = (param: string): { severity: "match" | "near"; tick: Tick } | null => {
    const t = nearest(paramTicks(spec.archetype, param, spec, known), p[param]!, snapTolerance(paramDef(spec.archetype, param)));
    return t && { severity: same(t.value, p[param]!) ? "match" : "near", tick: t };
  };
  /** A hint for a parameter whose usual values are all on its ticks. */
  const usual = (param: string, words: { match: (t: Tick) => string; free: string; detail: string }) => {
    if (!has(param)) return;
    const found = onTick(param);
    const severity: Severity = found?.severity ?? "ok";
    const kind = found?.tick.kind ?? "derived";
    add({
      id: `usual:${param}`, param, severity, value: p[param]!, ...(found ? { target: found.tick.value } : {}), ...label(severity, kind, kind === "standard" ? "As bought" : MATCH[kind]),
      title: found ? (severity === "match" ? words.match(found.tick) : `Close to ${num(found.tick.value, 2)}: ${found.tick.label.charAt(0).toLowerCase()}${found.tick.label.slice(1)}`) : words.free,
      detail: words.detail, ...(severity === "near" ? fix(param, found!.tick.value) : {}), confidence: found?.tick.confidence ?? "none", sourceIds: found?.tick.sourceIds ?? [],
    });
  };

  // ---- the section
  if (hasTrack(spec) || spec.archetype === "support")
    for (const [param, { quantity, why, max: usable }] of Object.entries(STANDARDS)) {
      if (!has(param) || (spec.archetype === "gauge" && param === "trackHeight")) continue;
      const q = COMPAT[quantity];
      const value = p[param]!;
      const found = onTick(param);
      const outside = value < q.min - EPS || value > (usable ?? q.max) + EPS;
      const severity: Severity = found?.severity ?? (outside ? "warn" : "ok");
      const kind = kindOf(quantity);
      const name = paramDef(spec.archetype, param).label;
      add({
        id: `standard:${param}`, param, severity, value, target: q.nominal, ...label(severity, kind),
        title: { match: `${name} is standard`, near: `${name} is close to the standard, ${num(q.nominal)}`, ok: `${name} is within the usual range`, warn: `${name} is unusual`, bad: "" }[severity],
        detail: `${num(value, 2)} mm; standard ${num(q.nominal)}, seen from ${num(q.min)} to ${num(q.max, 2)}. ${severity === "warn" ? `${why} ` : ""}${q.note}`,
        ...(severity === "near" || severity === "warn" ? fix(param, q.nominal) : {}), ...from(quantity),
      });
    }

  if (hasTrack(spec)) {
    const treads = [COMPAT.wheelTreadWidth.nominal, COMPAT.wheelTreadWidth.max];
    const room = (tread: number) => grooveClearance({ gauge: COMPAT.wheelGauge.nominal, treadWidth: tread, grooveWidth: p["grooveWidth"]!, grooveSpacing: p["grooveSpacing"]! });
    const [usualRoom, wideRoom] = [room(treads[0]!), room(treads[1]!)];
    const severity: Severity = usualRoom < 0 ? "bad" : wideRoom <= GROOVE_CLEARANCE_TOO_LITTLE + EPS ? "warn" : "ok";
    add({
      id: "groove-fit", param: "grooveWidth", severity, value: clean(usualRoom),
      title: severity === "bad" ? "Wheels do not fit the grooves" : severity === "warn" ? "Wide wheels are tight in the grooves" : "Wheels have room in the grooves on straight track",
      detail: `A usual wheel, ${num(treads[0]!)} mm wide, has ${num(usualRoom, 2)} mm on each side; one of ${num(treads[1]!)} mm has ${num(wideRoom, 2)}.`,
      ...(severity === "ok" ? {} : fix("grooveWidth", COMPAT.grooveWidth.nominal)), ...from("wheelTreadWidth", "wheelGauge"),
    });
  }

  // ---- joints
  const straightWidth = p["trackWidth"] ?? COMPAT.trackWidth.nominal;
  for (const side of ["peg", "socket"] as const) {
    if (!joins(spec, side)) continue;
    const other = side === "peg" ? "socket" : "peg";
    const mine = side === "peg" ? pegOf(spec) : socketOf(spec);
    const try_ = (partner: Peg | Socket) => side === "peg" ? jointFit(mine as Peg, partner as Socket, straightWidth) : jointFit(partner as Peg, mine as Socket, straightWidth);
    const main = side === "peg" ? "pegDiameter" : "socketDiameter";
    const measured = known[other];
    if (measured) {
      const f = try_(measured);
      const wanted = jointFor(known);
      const keys = side === "peg" ? ["pegDiameter", "pegNeck", "pegReach"] : ["socketDiameter", "slotWidth", "socketReach"];
      const off = keys.filter((k) => !same(p[k]!, wanted[k]!));
      const tight = f.neckRoom < LEAST_ROOM - EPS || f.headRoom < LEAST_ROOM - EPS;
      const severity: Severity = !f.fits ? "bad" : tight || f.gap > 0.5 || f.play > MOST_PLAY ? "warn" : off.length === 0 ? "match" : "ok";
      add({
        id: `joint-measured:${side}`, param: main, severity, value: clean(f.play), ...label(severity, "measured"),
        title: !f.fits ? `The ${side} does not suit the ${other} you measured` : tight ? `The ${side} is tight for the ${other} you measured` : f.gap > 0.5 ? "A gap stays between this piece and your track" : f.play > MOST_PLAY ? "The joint with your track is very loose" : `The ${side} suits the ${other} you measured`,
        detail: `By calculation: ${num(f.neckRoom, 2)} mm on each side of the neck, ${num(f.headRoom, 2)} around the head; the joint can be pulled ${num(Math.max(0, f.play))} mm apart${f.gap > 0.05 ? `, and a gap of ${num(f.gap)} mm stays` : ""}.${off.length ? ` Suggested: ${list(keys.map((k) => `${paramDef(spec.archetype, k).label.toLowerCase()} ${num(wanted[k]!)}`))}.` : ""}`,
        ...(severity !== "match" && off.length === 1 ? fix(off[0]!, wanted[off[0]!]!) : {}), confidence: "high", sourceIds: [],
      });
    } else {
      const partners = side === "peg" ? sockets(mine as Peg).map((x) => ({ ...x, f: try_(x.socket) })) : pegs(mine as Socket).map((x) => ({ ...x, f: try_(x.peg) }));
      const good = partners.filter((x) => x.f.fits);
      const tight = good.filter((x) => x.f.neckRoom < LEAST_ROOM - EPS || x.f.headRoom < LEAST_ROOM - EPS);
      const gaps = good.filter((x) => x.f.gap > 0.5);
      const all = good.length === partners.length;
      const severity: Severity = good.length === 0 ? "bad" : all && tight.length === 0 && gaps.length === 0 ? "match" : all ? "ok" : "warn";
      add({
        id: `joint:${side}`, param: main, severity, value: good.length, target: partners.length, ...(severity === "match" ? { kind: "derived" as const, badge: "Fits all published" } : severity === "ok" ? { kind: "derived" as const, badge: "Advice" } : {}),
        title: `By calculation the ${side} suits ${all ? `all ${partners.length}` : good.length === 0 ? "none of the" : `${good.length} of ${partners.length}`} published ${other}s`,
        detail: [
          !all && `Does not suit: ${partners.filter((x) => !x.f.fits).map((x) => x.label).join("; ")}.`, tight.length > 0 && `Tight: ${tight.map((x) => x.label).join("; ")}.`,
          gaps.length > 0 && `Leaves a gap: ${gaps.map((x) => x.label).join("; ")}.`,
          "The published sizes disagree with each other, and none is from BRIO. Measure your own track, or print the test piece first.",
        ].filter(Boolean).join(" "),
        ...(severity === "warn" || severity === "bad" ? fix(main, paramDef(spec.archetype, main).default) : {}), confidence: "low", sourceIds: [...new Set(partners.flatMap((x) => x.sources))],
      });
    }
  }
  if (joins(spec, "peg") && joins(spec, "socket")) {
    const f = jointFit(pegOf(spec), socketOf(spec), straightWidth);
    const tight = f.neckRoom < LEAST_ROOM - EPS || f.headRoom < LEAST_ROOM - EPS;
    const severity: Severity = !f.fits ? "bad" : tight || f.gap > 0.3 || f.play > MOST_PLAY ? "warn" : "ok";
    add({
      id: "joint-own", param: "pegNeck", severity, value: clean(f.play),
      title: !f.fits ? "Two of these pieces do not join" : tight ? "Two of these pieces join tightly" : f.gap > 0.3 ? "A gap stays between two of these pieces" : f.play > MOST_PLAY ? "The joint between two of these is very loose" : "Two of these pieces join",
      detail: `By calculation the joint gives ${num(Math.max(0, f.play))} mm along the track and ${num(f.bend)}° to each side. Bought joints are said to give 1 to 3 mm. Printed parts want at least ${LEAST_ROOM} mm of room on each side; here it is ${num(Math.min(f.neckRoom, f.headRoom), 2)}.`,
      ...(severity === "ok" ? {} : f.neckRoom < LEAST_ROOM ? fix("pegNeck", p["slotWidth"]! - 1.2, "down") : fix("pegReach", p["socketReach"]! - 0.4)), confidence: "medium", sourceIds: ["research-track", "woodenrailway-track", "holzeisenbahn"],
    });
  }

  // ---- lengths, radii, angles, lanes and levels
  const lengthWords = {
    match: (t: Tick) => t.label, free: "Length is a free choice",
    detail: `Bought straights are ${list([...STRAIGHTS.common].map(String))} mm long, so pieces in steps of 18 mm help loops to close.`,
  };
  if (["straight", "switch", "splitter", "double", "roadcrossing", "crossing"].includes(spec.archetype)) {
    usual("length", lengthWords);
    if (has("across")) usual("across", lengthWords);
  }
  if (spec.archetype === "straight" && !onTick("length")) {
    // The nearest sums of two bought pieces, for a gap that has to be filled.
    const sums = STRAIGHTS.common.flatMap((a, i) => STRAIGHTS.common.slice(i).map((b) => ({ sum: a + b, text: `${a} + ${b}` })));
    const exact = sums.find((s) => same(s.sum, p["length"]!));
    if (exact) add({ id: "length-sum", param: "length", severity: "ok", kind: "derived", badge: "Two in one", value: p["length"]!, title: `As long as two bought straights, ${exact.text}`, detail: "It can take their place in a layout.", confidence: "high", sourceIds: STRAIGHTS.sources });
  }
  const curve = curvesOf(spec);
  if (curve) {
    const { radius } = curve;
    if (curve.param === "radius") usual("radius", { match: (t) => t.label, free: "Radius is a free choice", detail: `Bought curves have ${num(COMPAT.curveSmallRadius.nominal)} and ${num(COMPAT.curveLargeRadius.nominal)} mm, measured to the middle of the track. Sellers often quote the inner edge, 20 mm less.` });
    const results = VEHICLES.map((v) => {
      const f: CurveFit = {
        radius, grooveSpacing: p["grooveSpacing"]!, grooveWidth: p["grooveWidth"]!, grooveDepth: p["grooveDepth"]!, treadWidth: COMPAT.wheelTreadWidth.nominal,
        wheelDiameter: COMPAT.wheelDiameter.nominal, edgeRadius: COMPAT.wheelEdgeRound.nominal, gauge: COMPAT.wheelGauge.nominal, slop: 0.02,
      };
      return { ...v, room: curveClearance(f, v.wheelbase) };
    });
    const tight = radius < TIGHTEST - EPS;
    const usualGroove = p["grooveWidth"]! >= COMPAT.grooveWidth.nominal - EPS;
    add({
      id: "curve-trains", param: curve.param, value: clean(Math.min(...results.map((r) => r.room))), severity: tight ? "warn" : usualGroove ? "ok" : "warn", ...(tight || !usualGroove ? {} : { kind: "derived" as const, badge: "Advice" }),
      title: tight ? "Tighter than any bought curve" : usualGroove ? (radius >= COMPAT.curveSmallRadius.nominal ? "No tighter than bought curves" : "As tight as bought curves") : "Narrow grooves make this curve hard to pass",
      detail: `${results.map((r) => `${r.name.charAt(0).toUpperCase()}${r.name.slice(1)} ${r.room >= 0 ? `keeps ${num(r.room, 2)} mm of room in the grooves` : `would need ${num(-r.room, 2)} mm more`}.`).join(" ")} That is a strict calculation. Bought trains run on bought curves of ${num(COMPAT.curveSmallRadius.nominal)} mm although it says some do not fit, so only a test decides.${curve.param === "length" ? ` The two curves of this piece have a radius of ${num(radius, 0)} mm.` : ""}`,
      ...(tight && curve.param === "radius" ? fix("radius", COMPAT.curveSmallRadius.nominal) : !tight && !usualGroove ? fix("grooveWidth", COMPAT.grooveWidth.nominal) : {}), confidence: "medium", sourceIds: ["research", ...COMPAT.curveSmallRadius.sources],
    });
  }
  if (["curve", "switch", "wye", "crossing"].includes(spec.archetype)) {
    const whole = 360 / p["angle"]!;
    const closes = Math.abs(whole - Math.round(whole)) < 1e-6;
    usual("angle", {
      match: (t) => t.label, free: closes && spec.archetype === "curve" ? `${Math.round(whole)} of these make a full circle` : "Angle is a free choice",
      detail: spec.archetype === "crossing" ? "Bought crossings meet at 90° or 45°." : `Bought curves turn 45°, eight to a circle.${closes ? ` ${Math.round(whole)} turns of this angle make a full circle.` : " No whole number of these makes a full circle, so a loop needs other curves as well."}`,
    });
  }
  if (has("spacing")) usual("spacing", { match: (t) => t.label, free: "Not the spacing of bought double track", detail: `Bought double tracks are ${COMPAT.doubleTrackSpacing.nominal} mm apart, middle to middle. Trains up to 40 mm wide can pass each other there.` });

  if (spec.archetype === "ramp") {
    usual("length", { match: (t) => t.label, free: "Length is a free choice", detail: "The bought ramp is 216 mm long. A longer one is gentler, but it does not take its place in a layout." });
    usual("rise", { match: (t) => t.label, free: "Not a usual level", detail: `One level is ${COMPAT.levelRise.nominal} mm in BRIO's system and ${COMPAT.levelRise.min} in some others. Supports under the next tracks must have the same height.` });
    const { slope, largest } = rampShape(p as { length: number; rise: number; easing: number });
    const degrees = (slope * 180) / Math.PI;
    const rooms = VEHICLES.map((v) => ({ ...v, ...slopeRoom(v.points, { wheelbase: v.wheelbase, wheelDiameter: COMPAT.wheelDiameter.nominal }, p["easing"]!, p["grooveDepth"]!) }));
    const clearsBoth = rooms.every((r) => r.dip >= -EPS && r.crest >= -EPS);
    for (const [kind, place, does] of [["dip", "foot", "begins"], ["crest", "top", "levels out"]] as const) {
      const worst = rooms.reduce((a, b) => (b[kind] < a[kind] ? b : a));
      const room = worst[kind];
      const touches = room < -EPS;
      const lifts = -room >= LIFT_TOO_MUCH - EPS;
      // The smallest radius that clears both vehicles.
      let enough = Math.ceil(p["easing"]!);
      const clears = (R: number) => VEHICLES.every((v) => slopeRoom(v.points, { wheelbase: v.wheelbase, wheelDiameter: COMPAT.wheelDiameter.nominal }, R, p["grooveDepth"]!)[kind] >= 0);
      while (touches && enough < 1200 && !clears(enough)) enough++;
      const fits = enough <= largest - 1;
      add({
        id: `ramp-${kind}`, param: "easing", severity: lifts ? "warn" : touches || !clearsBoth ? "ok" : "match", value: clean(room), target: 0,
        ...(touches ? (lifts ? {} : { kind: "derived" as const, badge: "Trains may touch" }) : !clearsBoth ? {} : { kind: "derived" as const, badge: "Clears by calculation" }),
        title: !touches ? `Trains clear the ${place} of the ramp, by calculation` : lifts ? `Trains hit the track at the ${place} of the ramp` : `Trains may brush the track at the ${place} of the ramp`,
        detail: [
          `By calculation, not tested: where the ramp ${does}, ${rooms.map((r) => `${r.name} ${r[kind] < -EPS ? `presses ${num(-r[kind], 2)} mm into the track` : `keeps ${num(r[kind], 2)} mm clear`}`).join(" and ")}.`,
          touches && (lifts ? "That can lift wheels out of the grooves." : `The grooves are ${num(p["grooveDepth"]!)} mm deep, so the wheels stay in them.`),
          touches && enough < 1200 && (fits ? `Bends of ${enough} mm would clear it.` : `Bends of ${enough} mm would clear it. They need a longer ramp: at least ${Math.ceil(Math.sqrt(4 * p["rise"]! * (enough + 1) - p["rise"]! ** 2))} mm.`),
        ].filter(Boolean).join(" "),
        ...(touches && fits ? fix("easing", enough, "up") : {}), ...from("rampCrestRadius"),
      });
    }
    add({
      id: "ramp-slope", param: "length", severity: degrees > STEEP + EPS ? "warn" : "ok", value: clean(degrees), target: STEEP, title: degrees > STEEP + EPS ? `Steeper than the bought ramp: ${num(degrees)}° in the middle` : `The ramp climbs at ${num(degrees)}° in the middle`,
      detail: `The bought ramp, 216 mm for 64, comes to about ${num(STEEP)}° if it is made of two equal arcs. What a battery locomotive can climb is not published; a gentler slope is always easier for it.`,
      confidence: "low", sourceIds: ["research-track"],
    });
  }
  if (spec.archetype === "support") {
    usual("height", { match: (t) => t.label, free: "Not a usual level", detail: `Ramps rise ${COMPAT.levelRise.nominal} mm in BRIO's system. The seat must be as high as the end of your ramp. Other brands use ${COMPAT.levelRise.min}, and so does the pylon that Honza measured.` });
    const room = p["height"]! - COMPAT.trackThickness.nominal;
    const enough = room >= TRAIN_ROOM - EPS;
    add({
      id: "support-room", param: "height", severity: "ok", value: clean(room), target: TRAIN_ROOM, title: enough ? "Trains pass under a bridge of this height" : "Too low for trains to pass underneath",
      detail: `Between the lower track and the upper one ${num(room)} mm are left; locomotives need about ${num(TRAIN_ROOM)}. This matters only where a track runs below.`, ...from("topAboveGrooveFloor"),
    });
    const lean = p["height"]! / p["baseDepth"]!;
    add({
      id: "support-stable", param: "baseDepth", severity: lean > 3.2 ? "warn" : "ok", value: clean(lean), target: 3.2, title: lean > 3.2 ? "Tips over easily" : "Stands well",
      detail: `It is ${num(lean)} times as high as its foot is deep. Up to about 3 is advised here; Honza's bought pylon has 2.1.`, ...(lean > 3.2 ? fix("baseDepth", p["height"]! / 3.2, "up") : {}), confidence: "none", sourceIds: [],
    });
    for (const [param, value] of [["baseWidth", 55], ["baseDepth", 29], ["topDepth", 22]] as const) if (same(p[param]!, value)) usual(param, { match: (t) => t.label, free: "", detail: `${value} mm in the sketch.` });
  }
  if (spec.archetype === "buffer") {
    const magnet = COMPAT.magnetCentreAboveGrooveFloor;
    const above = magnet.nominal - COMPAT.grooveDepth.nominal;
    const low = p["stopHeight"]! < above + 5 - EPS;
    add({
      id: "buffer-height", param: "stopHeight", severity: low ? "warn" : "ok", value: p["stopHeight"]!, target: above + 5, title: low ? "Couplers may slip over the stop" : "High enough to stop the couplers",
      detail: `The middle of a magnet is about ${num(above)} mm above the track, which is the least certain size of the trains. The stop should reach at least 5 mm higher.`, ...(low ? fix("stopHeight", above + 5, "up") : {}), ...from("magnetCentreAboveGrooveFloor"),
    });
  }
  if (spec.archetype === "roadcrossing") {
    const degrees = (Math.atan((p["trackHeight"]! - 1.2) / p["rampLength"]!) * 180) / Math.PI;
    add({
      id: "road-slope", param: "rampLength", severity: degrees > 20 ? "warn" : "ok", value: clean(degrees), target: 20, title: degrees > 20 ? "Steep for toy cars" : `The road climbs at ${num(degrees)}°`,
      detail: "Low toy cars may ground at the top of a steep ramp. This is this app's advice; no road sizes were found.", ...(degrees > 20 ? fix("rampLength", (p["trackHeight"]! - 1.2) / Math.tan(Math.PI / 9.2), "up") : {}), confidence: "none", sourceIds: [],
    });
  }
  if (spec.archetype === "plug") {
    const over = p["height"]! > COMPAT.trackThickness.min - EPS + 0.6;
    add({ id: "plug-height", param: "height", severity: p["height"]! > COMPAT.trackThickness.nominal + EPS ? "warn" : "ok", value: p["height"]!, target: COMPAT.trackThickness.nominal, title: p["height"]! > COMPAT.trackThickness.nominal + EPS ? "Stands out of the track" : over ? "Fits track of 12 mm" : "Lower than any track", detail: `Bought track is ${num(COMPAT.trackThickness.nominal)} mm high, some cheap track ${num(COMPAT.trackThickness.min)}.`, ...(p["height"]! > COMPAT.trackThickness.nominal + EPS ? fix("height", 11.5) : {}), ...from("trackThickness") });
    add({
      id: "small-parts", param: "pegDiameter", severity: "warn", value: p["pegDiameter"]!, target: SMALL_PARTS_CYLINDER.diameter, title: "A small part: not for children under three",
      detail: `The plug fits the ${SMALL_PARTS_CYLINDER.diameter} mm test cylinder for small parts. A two-peg adapter does the same job and is larger.`, confidence: "high", sourceIds: ["en71-1", "cfr-1501"],
    });
  }
  if (spec.archetype === "gauge")
    add({
      id: "gauge", param: "trackHeight", severity: "ok", kind: "derived", badge: "Print this first", value: p["trackHeight"]!, title: "Try it on your own track before you print anything else",
      detail: "The peg must drop into a bought socket and the bought peg into this socket, without force. Then push a wagon across both joints. If something binds, change the sizes under Joint here and use the same sizes in your other pieces.", confidence: "none", sourceIds: [],
    });

  // ---- junctions
  if (linesOf(spec).ends.length > 2 && spec.archetype !== "double") {
    const c = crowding(spec);
    if (c.relief > 0) add({
      id: "relief", param: "angle", severity: "ok", value: clean(c.relief), title: "A corner is cut free for the next piece", confidence: "medium", sourceIds: ["research-track", "openscad-brio"],
      detail: `At end ${list(c.relieved)} the corner of the next piece would reach ${num(c.relief)} mm into this one. That much is cut away. Bought short switches have the same tight spot.`,
    });
    add({
      id: "frogs", severity: "ok", value: 0, title: "Thin tips where grooves meet", confidence: "none", sourceIds: [],
      detail: "Between two grooves that run together the material ends in a sharp tip, as on bought switches. Printers leave out the thinnest end of it. Break off loose threads before a child plays with it.",
    });
  }
  // ---- making
  if (hasTrack(spec)) {
    const web = p["trackHeight"]! - p["grooveDepth"]! * (spec.options["both"] === true ? 2 : 1);
    const thin = web < 2 * MIN_WALL - EPS && spec.archetype !== "gauge";
    add({
      id: "web", param: "trackHeight", severity: thin ? "warn" : "ok", value: clean(web), target: 2 * MIN_WALL, title: thin ? "Little material under the grooves" : "Enough material under the grooves",
      detail: `${num(web)} mm are left${spec.options["both"] === true ? " between the upper and lower grooves" : " under the grooves"}. A child may step on it.`, ...(thin ? fix("trackHeight", p["trackHeight"]! + 2 * MIN_WALL - web, "up") : {}), confidence: "none", sourceIds: [],
    });
  }
  return hints.filter((h) => !h.param || type.params.some((d) => d.key === h.param)).concat(hints.filter((h) => h.param && !type.params.some((d) => d.key === h.param)).map(({ param: _param, ...h }) => h));
}

const RANK: Severity[] = ["ok", "match", "near", "warn", "bad"];
/** The most important severity among a parameter's hints, or null if it has none. */
export function paramSeverity(hints: Hint[], param: string): Severity | null {
  return hints.filter((h) => h.param === param).reduce<Severity | null>((worst, h) => (worst === null || RANK.indexOf(h.severity) > RANK.indexOf(worst) ? h.severity : worst), null);
}

// ---------------------------------------------------------------- hints for a layout

export interface LayoutHint extends Omit<Hint, "fix"> {
  /** Indexes of the pieces concerned. Empty for the whole layout. */
  pieces: number[];
}
export interface LayoutReport {
  /** Along the middle of all tracks, in mm. */
  trackLength: number;
  /** Outer size on the table: along X, along Y. */
  size: [number, number];
  openEnds: number;
  loops: number;
  hints: LayoutHint[];
}

/** Hints about how the pieces go together. Hints about each piece alone come from evaluate(). */
export function evaluateLayout(layout: LayoutSpec): LayoutReport {
  const { pieces } = layout;
  const placed = placeLayout(layout);
  const hints: LayoutHint[] = [];
  const name = (i: number) => `piece ${i + 1}`;
  const pair = (a: number, b: number) => `${name(a)} and ${name(b)}`;
  const up = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const own = { confidence: "medium" as const, sourceIds: ["research-track"] as SourceId[] };

  for (const { a, b, fit } of [...placed.joints, ...placed.loops]) {
    const key = `${a.piece}${a.end}-${b.piece}${b.end}`;
    const both = [a.piece, b.piece];
    if (!fit) {
      const two = a.join === b.join && a.join !== "plain";
      hints.push({
        id: `join:${key}`, pieces: both, severity: "bad", value: 0, title: two ? `${up(pair(a.piece, b.piece))} meet with two ${a.join}s` : `${up(pair(a.piece, b.piece))} meet at a plain end`,
        detail: two ? (a.join === "socket" ? "Change one end to a peg, turn a piece round, or join them with the joining plug." : "Change one end to a socket, or turn a piece round.") : "A plain end has no joint. Choose a peg or a socket for it.", confidence: "high", sourceIds: [],
      });
      continue;
    }
    if (!fit.fits || fit.gap > 0.5) hints.push({
      id: `join:${key}`, pieces: both, severity: fit.fits ? "warn" : "bad", value: clean(fit.play), title: fit.fits ? `A gap stays between ${pair(a.piece, b.piece)}` : `The peg does not suit the socket between ${pair(a.piece, b.piece)}`,
      detail: `Their joints have different sizes: ${num(fit.neckRoom, 2)} mm of room beside the neck, ${num(fit.headRoom, 2)} around the head. Give all pieces the same joint.`, ...own,
    });
    const [p, q] = [pieces[a.piece]!.spec.params, pieces[b.piece]!.spec.params];
    const steps = [["trackHeight", "height"], ["grooveDepth", "groove depth"], ["grooveSpacing", "groove spacing"]].filter(([k]) => Math.abs(p[k!]! - q[k!]!) > STEP + EPS);
    if (steps.length) hints.push({
      id: `step:${key}`, pieces: both, severity: "warn", value: Math.max(...steps.map(([k]) => Math.abs(p[k!]! - q[k!]!))), title: `Wheels meet a step between ${pair(a.piece, b.piece)}`,
      detail: `They differ in ${list(steps.map(([k, text]) => `${text} (${num(p[k!]!)} and ${num(q[k!]!)} mm)`))}.`, ...own,
    });
  }

  for (const l of placed.loops) {
    const share = { miss: l.miss / l.joints, bend: l.bend / l.joints };
    const exact = l.miss <= EXACT.distance && l.bend <= EXACT.angle;
    const height = Math.abs(l.a.pose.z - l.b.pose.z);
    const severity: Severity = height > 2 ? "bad" : exact ? "match" : share.miss <= l.play / 2 + EPS && share.bend <= l.give / 2 + EPS ? "ok" : share.miss <= l.play + EPS && share.bend <= l.give + EPS ? "warn" : "bad";
    hints.push({
      id: `loop:${l.a.piece}${l.a.end}-${l.b.piece}${l.b.end}`, pieces: [l.a.piece, l.b.piece], severity, value: clean(l.miss), target: 0, ...(severity === "match" ? { kind: "derived" as const, badge: "Closes" } : severity === "ok" ? { kind: "derived" as const, badge: "Uses the play" } : {}),
      title: { match: `A loop of ${l.joints} joints closes exactly`, ok: `A loop of ${l.joints} joints closes with a little play`, warn: `A loop of ${l.joints} joints closes only under strain`, bad: height > 2 ? "The two ends of a loop are at different heights" : "This loop does not close", near: "" }[severity],
      detail: height > 2 ? `End ${l.a.end} of ${name(l.a.piece)} and end ${l.b.end} of ${name(l.b.piece)} are ${num(height)} mm apart in height.`
        : `End ${l.a.end} of ${name(l.a.piece)} misses end ${l.b.end} of ${name(l.b.piece)} by ${num(l.miss)} mm and ${num(l.bend)}°. Spread over ${l.joints} joints that is ${num(share.miss, 2)} mm and ${num(share.bend, 2)}° each; by calculation each joint can give ${num(l.play)} mm and ${num(l.give)}°.`, ...own,
    });
  }

  for (const o of overlaps(layout, placed)) {
    const both = [o.lower, o.upper];
    const id = `over:${o.lower}-${o.upper}`;
    if (o.room < 0) hints.push({ id, pieces: both, severity: "bad", value: clean(o.room), title: `${up(pair(o.lower, o.upper))} lie on each other`, detail: "Two tracks need the same place. Use a crossing, or take one of them over a bridge.", confidence: "high", sourceIds: [] });
    else hints.push({
      id, pieces: both, severity: o.room < TRAIN_ROOM - EPS ? "warn" : "ok", value: clean(o.room), target: TRAIN_ROOM, title: o.room < TRAIN_ROOM - EPS ? `Little room for trains under ${name(o.upper)}` : `Trains pass under ${name(o.upper)}`,
      detail: `Above ${name(o.lower)} ${num(o.room)} mm are free. Bought locomotives need about ${num(TRAIN_ROOM)}.`, confidence: COMPAT.topAboveGrooveFloor.confidence, sourceIds: COMPAT.topAboveGrooveFloor.sources,
    });
  }

  const raised = raisedJoints(layout, placed);
  const bare = raised.filter((r) => r.support === null && !r.carried);
  if (bare.length) hints.push({
    id: "supports", pieces: [...new Set(bare.flatMap((r) => [r.a.piece, ...(r.b ? [r.b.piece] : [])]))], severity: "warn", value: bare.length,
    title: bare.length === 1 ? "A raised joint has no support" : `${bare.length} raised joints have no support`,
    detail: `Heights: ${list([...new Set(bare.map((r) => num(r.height)))])} mm. Click the open ring at the joint and add a bridge support.`, confidence: "none", sourceIds: [],
  });
  for (const r of raised) {
    if (r.support === null) continue;
    const seat = pieces[r.support]!.spec.params["height"]!;
    const off = seat - r.height;
    if (Math.abs(off) > 0.5) hints.push({
      id: `support:${r.support}`, pieces: [r.support], param: "height", severity: Math.abs(off) > 2 ? "bad" : "warn", value: clean(off), target: r.height, title: `The support, ${name(r.support)}, is ${num(Math.abs(off))} mm too ${off > 0 ? "high" : "low"}`,
      detail: `The track there is ${num(r.height)} mm above the table, and the seat of the support is at ${num(seat)}.`, confidence: "high", sourceIds: [],
    });
  }
  pieces.forEach(({ at, spec }, i) => {
    if (!isUnder(at)) return;
    const target = raised.find((r) => r.support === i);
    if (!target) hints.push({ id: `support:${i}`, pieces: [i], severity: "bad", value: 0, title: `The support, ${name(i)}, stands under a track that lies on the table`, detail: "Move it to a raised joint, or remove it.", confidence: "high", sourceIds: [] });
    void spec;
  });

  const trackLength = clean(pieces.reduce((sum, { spec }) => sum + linesOf(spec).routes.reduce((s, r) => s + routeLength(r), 0), 0));
  const box = footprint(placed.poses, pieces);
  const size: [number, number] = [clean(box.max[0] - box.min[0]), clean(box.max[1] - box.min[1])];
  hints.push({
    id: "layout-size", pieces: [], severity: "ok", value: trackLength, title: `${num(trackLength / 1000, 2)} m of track on ${num(size[0] / 10, 0)} x ${num(size[1] / 10, 0)} cm`,
    detail: `${placed.loops.length === 0 ? "No loop is closed yet." : placed.loops.length === 1 ? "One loop." : `${placed.loops.length} loops.`} ${placed.open.length === 0 ? "No end is open." : `${placed.open.length} ${placed.open.length === 1 ? "end is" : "ends are"} open.`}`, confidence: "none", sourceIds: [],
  });
  return { trackLength, size, openEnds: placed.open.length, loops: placed.loops.length, hints };
}
