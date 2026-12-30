/** Collects the commands, parameters and parts of one piece. Formulas are SolidCraft expressions throughout. */
import type { ColorSlot, MaterialKind, ParamDef } from "../shared/catalog.ts";
import { evaluate } from "./expr.ts";
import type { BuildPlan, Command, FunctionalZone, IntendedOverlap, PartInfo, PartRole, PrintInfo, Vec3, ZoneKind } from "./types.ts";

/** A SolidCraft expression, or a plain number. */
export type Expr = string | number;
export type Expr3 = [Expr, Expr, Expr];
/** From, to. */
export type Span = [Expr, Expr];
export type Axis = "X" | "Y" | "Z" | "-X" | "-Y" | "-Z";

/** With `body` a new body is made; with `join`, `cut` or `intersect` the named bodies are changed. */
export type Target = { body: string } | { join: string } | { cut: string | string[] } | { intersect: string };

export type Plane = "XY" | "XZ" | "YZ";
/** Replaces the side that starts at point `from` by an arc through `through`. */
export interface Arc {
  from: number;
  through: [Expr, Expr];
}
export interface PartSpec {
  label?: string;
  slot: string;
  role: PartRole;
  /** Names of identical copies made by `copies`. */
  copies?: string[];
  /** A point on the flat face that lies on the bed, and the face's outward direction. */
  print: { at: Expr3; down: Axis; supports?: PrintInfo["supports"]; note: string };
}

const AXES: Record<Axis, Vec3> = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1], "-X": [-1, 0, 0], "-Y": [0, -1, 0], "-Z": [0, 0, -1] };
const DOWN_ROTATION: Record<Axis, Vec3> = { "-Z": [0, 0, 0], Z: [180, 0, 0], X: [0, 90, 0], "-X": [0, -90, 0], Y: [-90, 0, 0], "-Y": [90, 0, 0] };
const PBR: Record<MaterialKind, [metallic: number, roughness: number]> = {
  painted: [0, 0.38], wood: [0, 0.65], metal: [0.85, 0.3], plastic: [0, 0.45], rubber: [0, 0.85],
};
/** Rounds smaller than this are left out: they cannot be made, and tiny faces upset meshes. */
export const LEAST_ROUND = 0.1;

export class Builder {
  readonly #commands: Command[] = [];
  readonly #scope = new Map<string, number>();
  readonly #params: Record<string, number> = {};
  readonly #features = new Set<string>();
  readonly #bodies = new Set<string>();
  readonly #parts = new Map<string, PartInfo>();
  readonly #zones: { body: string; zone: FunctionalZone }[] = [];
  readonly #overlaps: IntendedOverlap[] = [];
  readonly #colors: Record<string, string>;
  readonly #slots: ColorSlot[];

  /** Only the features count, not where picks lie: used to try out many values quickly. */
  readonly trial: boolean;

  constructor(slots: ColorSlot[], colors: Record<string, string>, trial = false) {
    this.trial = trial;
    this.#slots = slots;
    this.#colors = colors;
  }

  // -------------------------------------------------------------- parameters

  /** A parameter the user drives, straight from the catalog. */
  drive(def: ParamDef, value: number): void {
    this.do("parameters.add", { name: def.key, expression: `${value} ${def.unit}`, unit: def.unit, comment: `${def.label} (${def.unit}). ${def.help}`, favorite: !def.advanced });
    this.#scope.set(def.key, def.unit === "deg" ? (value * Math.PI) / 180 : value);
    this.#params[def.key] = value;
  }

  /** A named length worked out from other parameters. */
  derive(name: string, expression: string, comment: string): void {
    this.do("parameters.add", { name, expression, unit: "mm", comment });
    this.#scope.set(name, this.v(expression));
  }

  /** A named angle worked out from other parameters. */
  deriveAngle(name: string, expression: string, comment: string): void {
    this.do("parameters.add", { name, expression, unit: "deg", comment });
    this.#scope.set(name, this.v(expression));
  }

  /** The value of an expression now. */
  v(expression: Expr): number {
    return typeof expression === "number" ? expression : evaluate(expression, this.#scope);
  }
  v3(p: Expr3): Vec3 {
    return [this.v(p[0]), this.v(p[1]), this.v(p[2])];
  }

  // -------------------------------------------------------------- features

  do(command: string, params: Record<string, unknown>): void {
    this.#commands.push({ command, params });
  }

  #feature(name: string, target?: Target): Record<string, unknown> {
    if (this.#features.has(name)) throw new Error(`Two features are called "${name}"`);
    this.#features.add(name);
    if (!target) return { name };
    if ("body" in target) {
      if (this.#bodies.has(target.body)) throw new Error(`Two bodies are called "${target.body}"`);
      this.#bodies.add(target.body);
      return { name, operation: "new", body_name: target.body };
    }
    const [operation, bodies] = Object.entries(target)[0] as [string, string | string[]];
    const targets = [bodies].flat();
    for (const body of targets) if (!this.#bodies.has(body)) throw new Error(`Feature "${name}" changes the unknown body "${body}"`);
    return { name, operation, targets };
  }

  box(name: string, target: Target, x: Span, y: Span, z: Span): void {
    const size = ([from, to]: Span) => `(${to}) - (${from})`;
    this.do("solid.box", { ...this.#feature(name, target), corner: [x[0], y[0], z[0]].map(String), length: size(x), width: size(y), height: size(z) });
  }

  cylinder(name: string, target: Target, o: { base: Expr3; axis: Axis; r: Expr; h: Expr }): void {
    this.do("solid.cylinder", { ...this.#feature(name, target), base: o.base.map(String), axis: AXES[o.axis], radius: String(o.r), height: String(o.h) });
  }

  cone(name: string, target: Target, o: { base: Expr3; axis: Axis; r: Expr; top: Expr; h: Expr }): void {
    this.do("solid.cone", { ...this.#feature(name, target), base: o.base.map(String), axis: AXES[o.axis], radius: String(o.r), top_radius: String(o.top), height: String(o.h) });
  }

  /**
   * An outline across the X axis, with points [y, z], turned about an axis through `centre`: a curved piece of track.
   * `at` is the place of the outline along X. SolidCraft turns towards +X whichever way the axis points; `back` turns towards -X.
   */
  bend(name: string, target: Target, o: { at: Expr; points: [Expr, Expr][]; centre: Expr3; dir: Vec3; angle: Expr; back?: boolean }): void {
    const sketch = this.#outline(name, "YZ", o.at, o.points);
    this.do("solid.revolve", { ...this.#feature(name, target), sketch, axis: { origin: o.centre.map(String), dir: o.dir }, angle: o.back ? `-1 * (${o.angle})` : String(o.angle) });
  }

  /**
   * A closed outline drawn in a main plane and pushed along the third axis, from `span[0]` to `span[1]`.
   * Points are [x, y], [x, z] or [y, z]. `taper` leans the sides (an angle, negative: narrower at the far end).
   */
  prism(name: string, target: Target, o: { plane: Plane; span: Span; points: [Expr, Expr][]; arcs?: Arc[]; taper?: Expr }): void {
    const sketch = this.#outline(name, o.plane, o.span[0], o.points, o.arcs);
    this.do("solid.extrude", { ...this.#feature(name, target), sketch, distance: `(${o.span[1]}) - (${o.span[0]})`, ...(o.taper === undefined ? {} : { taper: String(o.taper) }) });
  }

  /** Draws a closed outline and returns the name of its sketch. */
  #outline(name: string, plane: Plane, offset: Expr, points: [Expr, Expr][], bows: Arc[] = []): string {
    const sketch = `${name} profile`;
    this.#feature(sketch);
    // On XZ, sketch y is world -Z.
    const put = (p: [Expr, Expr]): string[] => {
      const [u, v] = p;
      return [String(u), plane === "XZ" ? `-1*(${v})` : String(v)];
    };
    this.do("sketch.create", { plane, offset: String(offset), name: sketch });
    const n = points.length;
    const arcs = new Map(bows.map((a) => [a.from, a.through]));
    let [lines, curves] = [0, 0];
    let [first, last] = ["", ""];
    for (let i = 0; i < n; i++) {
      const through = arcs.get(i);
      const id = through ? `a${++curves}` : `l${++lines}`;
      const start = last || put(points[i]!);
      const end = i === n - 1 ? first : put(points[i + 1]!);
      if (through) this.do("sketch.arc.three_point", { start, through: put(through), end });
      else this.do("sketch.line", { points: [start, end] });
      first ||= `${id}.start`;
      last = `${id}.end`;
    }
    this.do("sketch.finish", {});
    return sketch;
  }

  /** Turns bodies about a line through `origin`. The angle is a number of degrees or an expression. */
  turn(name: string, bodies: string[], origin: Expr3, axis: Vec3, angle: Expr): void {
    this.do("solid.move", { ...this.#feature(name), bodies, origin: origin.map(String), axis, angle: typeof angle === "number" ? `${angle} deg` : angle });
  }

  /** Bevels the edges through the given points (each picks its whole smooth chain). */
  chamfer(name: string, body: string, distance: Expr, edges: Expr3[]): void {
    this.do("solid.chamfer", { ...this.#feature(name), body, distance: String(distance), edges: edges.map((e) => this.v3(e)) });
  }

  /** Rounds the edges through the given points (each picks its whole smooth chain). Left out when the radius is next to nothing. */
  round(name: string, body: string, radius: Expr, edges: Expr3[]): void {
    if (this.v(radius) < LEAST_ROUND) return;
    this.do("solid.fillet", { ...this.#feature(name), body, radius: String(radius), edges: edges.map((e) => this.v3(e)) });
  }

  combine(name: string, operation: "join" | "cut" | "intersect", target: string, tools: string[], keepTools = false): void {
    this.do("solid.combine", { ...this.#feature(name), operation, target, tools, keep_tools: keepTools });
    if (!keepTools) for (const tool of tools) this.#bodies.delete(tool);
  }

  mirror(name: string, bodies: string[], plane: "XZ" | "YZ", names: string[]): void {
    for (const body of names) {
      if (this.#bodies.has(body)) throw new Error(`Two bodies are called "${body}"`);
      this.#bodies.add(body);
    }
    this.do("solid.mirror", { ...this.#feature(name), bodies, plane, body_names: names });
  }

  // -------------------------------------------------------------- parts

  /** Declares a finished body as a part, colours it and marks its print face. Every body must be declared. */
  part(body: string, spec: PartSpec): void {
    const slot = this.#slots.find((s) => s.key === spec.slot);
    if (!slot) throw new Error(`"${body}" uses the unknown colour slot "${spec.slot}"`);
    const bodies = [body, ...(spec.copies ?? [])];
    for (const b of bodies) if (!this.#bodies.has(b)) throw new Error(`Part "${b}" does not exist`);
    const [metallic, roughness] = PBR[slot.material];
    this.do("appearance.assign", { bodies, color: this.#colors[spec.slot]!.toLowerCase(), opacity: 1, pbr: { metallic, roughness, dielectric_ior: 1.5 } });
    const { at, down, supports = "none", note } = spec.print;
    const print: PrintInfo = { facePoint: this.v3(at), down: AXES[down], rotation: DOWN_ROTATION[down], supports, note };
    this.do("body.print_face", { body, point: print.facePoint });
    this.#parts.set(body, { body, bodies, label: spec.label ?? body, slot: spec.slot, material: slot.material, quantity: bodies.length, role: spec.role, print, functionalZones: [] });
  }

  /** `turn`: about an upright line, as the body it lies in was turned. */
  zone(body: string, kind: ZoneKind, centre: Expr3, axis: Axis, diameter: Expr, length: Expr, turn?: { origin: Expr3; axis: Vec3; angle: Expr }): void {
    let at = this.v3(centre);
    if (turn) {
      const [ox, oy] = this.v3(turn.origin);
      const a = this.v(turn.angle) * turn.axis[2];
      const [dx, dy] = [at[0] - ox, at[1] - oy];
      at = [ox + dx * Math.cos(a) - dy * Math.sin(a), oy + dx * Math.sin(a) + dy * Math.cos(a), at[2]];
    }
    this.#zones.push({ body, zone: { kind, centre: at, axis: AXES[axis], size: { diameter: this.v(diameter), length: this.v(length) } } });
  }

  overlapOnPurpose(a: string, b: string, reason: string): void {
    this.#overlaps.push({ a, b, reason });
  }

  finish(): BuildPlan {
    const parts = [...this.#parts.values()];
    const declared = new Set(parts.flatMap((p) => p.bodies));
    for (const body of this.#bodies) if (!declared.has(body)) throw new Error(`The body "${body}" is not declared as a part`);
    for (const { body, zone } of this.#zones) {
      const part = this.#parts.get(body);
      if (part) part.functionalZones.push(zone);
      // A copy has the same zones as the first one, which speaks for all.
      else if (!declared.has(body)) throw new Error(`Zone on the unknown part "${body}"`);
    }
    return { commands: this.#commands, params: this.#params, parts, intendedOverlaps: this.#overlaps, structureKey: structureKey(this.#commands, this.#params) };
  }
}

/** The commands without the values that a parameter change carries over: driving values and resolved picks. */
function structureKey(commands: Command[], params: Record<string, number>): string {
  return JSON.stringify(commands.map(({ command, params: p }) => {
    if (command === "parameters.add" && Object.hasOwn(params, String(p["name"]))) return [command, p["name"]];
    if (command === "solid.fillet" || command === "solid.chamfer") return [command, { ...p, edges: (p["edges"] as unknown[]).length }];
    if (command === "body.print_face") return [command, p["body"]];
    return [command, p];
  }));
}
