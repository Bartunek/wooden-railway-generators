/** Finds the best way to make a part from flat sheets: which way to stack, where the layers begin, and which section each one gets. */
import { booleanOpD, ClipType, FillRule, simplifyPathsD, type PathsD } from "clipper2-ts";
import type { PartInfo, Vec3 } from "../../model/index.ts";
import type { BodyMesh } from "../glb.ts";
import { area, type P2, type Path } from "./drawing.ts";
import { addMaterial, nest, section, toPath } from "./outline.ts";

export type Axis = "Z" | "Y" | "X";
export const AXES = {
  Z: { index: 2, x: [1, 0, 0], y: [0, 1, 0], name: "bottom to top", from: "the bottom", to: "the top" },
  Y: { index: 1, x: [1, 0, 0], y: [0, 0, 1], name: "side to side", from: "the right side", to: "the left side" },
  X: { index: 0, x: [0, 1, 0], y: [0, 0, 1], name: "rear to front", from: "the rear", to: "the front" },
} as const;

export const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;

export interface Slab {
  outer: Path[];
  holes: Path[];
  /** Real thickness of the material in this layer: less than the sheet where it must be planed down. */
  thickness: number;
}
export interface Stack {
  axis: Axis;
  slabs: Slab[];
  /** Share of the part's volume that is material where there should be none, or missing where there should be some. */
  error: number;
  /** Loose pieces beyond one for each layer. */
  extra: number;
  /** Pieces too small to cut, hold and glue well. */
  tiny: number;
}

/** Pieces smaller than this, in mm2, are hard to cut and to glue. */
export const TINY = 40;
/** Heights within a layer that are looked at, as shares of its thickness. */
const SAMPLES = [0.08, 0.29, 0.5, 0.71, 0.92];

const size = (paths: PathsD): number => Math.abs(paths.reduce((sum, p) => sum + p.reduce((s, { x, y }, i) => { const q = p[(i + 1) % p.length]!; return s + (x * q.y - q.x * y) / 2; }, 0), 0));

/** Sections of one part along one axis, each worked out once. */
class Sections {
  readonly #mesh: BodyMesh;
  readonly #part: PartInfo;
  readonly #axis: Axis;
  readonly #known = new Map<number, { rings: P2[][]; rough: PathsD }>();
  constructor(mesh: BodyMesh, part: PartInfo, axis: Axis) {
    this.#mesh = mesh;
    this.#part = part;
    this.#axis = axis;
  }

  at(height: number): { rings: P2[][]; rough: PathsD } {
    const key = Math.round(height * 1e4);
    const known = this.#known.get(key);
    if (known) return known;
    const { index, x, y } = AXES[this.#axis];
    const origin: Vec3 = [0, 0, 0];
    origin[index] = height;
    let rings = section(this.#mesh, { origin, x: [...x], y: [...y] });
    // A bore that runs along the sheets would cut them in two. It is drilled after gluing instead.
    const bores = this.#part.functionalZones
      .filter((z) => z.kind === "axle-bore" && Math.abs(z.axis[index]) < 0.5 && Math.abs(height - z.centre[index]) < z.size.diameter / 2)
      .map((z): P2[] => {
        const [cx, cy, ax, ay] = [dot(z.centre, x), dot(z.centre, y), Math.abs(dot(z.axis, x)), Math.abs(dot(z.axis, y))];
        const half: P2 = [(ax * z.size.length + ay * z.size.diameter) / 2, (ay * z.size.length + ax * z.size.diameter) / 2];
        return [[cx - half[0], cy - half[1]], [cx + half[0], cy - half[1]], [cx + half[0], cy + half[1]], [cx - half[0], cy + half[1]]];
      });
    if (bores.length) rings = addMaterial(rings, bores);
    const plain = simplifyPathsD(rings.map((r) => r.map(([px, py]) => ({ x: px, y: py }))), 0.02, true);
    const result = { rings, rough: booleanOpD(ClipType.Union, plain, null, FillRule.EvenOdd, 4) };
    this.#known.set(key, result);
    return result;
  }
}

/** Where the leftover goes when the height is no multiple of the sheet: a thinner last layer, first layer, or both. */
function borders(low: number, high: number, sheet: number): number[][] {
  // A remainder thinner than 2 % of a sheet is not worth a layer.
  const count = Math.max(1, Math.ceil((high - low) / sheet - 0.02));
  const spare = count * sheet - (high - low);
  const shifts = count > 1 && spare > 0.05 * sheet ? [0, spare, spare / 2] : [0];
  return shifts.map((shift) => Array.from({ length: count + 1 }, (_, i) => (i === 0 ? low : i === count ? high : low - shift + i * sheet)));
}

function makeStack(sections: Sections, axis: Axis, edges: number[], volume: number): Stack {
  let [wrong, extra, tiny] = [0, 0, 0];
  const slabs = edges.slice(1).map((top, i): Slab => {
    const thickness = top - edges[i]!;
    // Slightly off round heights, so that a cut never runs along a flat face.
    const samples = SAMPLES.map((share) => sections.at(edges[i]! + share * thickness + 0.0037 * Math.min(1, thickness)));
    // The layer gets the section that differs least from all the others.
    const apart = samples.map(() => samples.map(() => 0));
    for (let a = 0; a < samples.length; a++)
      for (let b = a + 1; b < samples.length; b++)
        apart[a]![b] = apart[b]![a] = size(booleanOpD(ClipType.Xor, samples[a]!.rough, samples[b]!.rough, FillRule.EvenOdd, 4));
    const sums = apart.map((row) => row.reduce((s, v) => s + v, 0));
    // The middle wins a draw, an empty section never wins.
    const best = [2, 1, 3, 0, 4].filter((k) => samples[k]!.rings.length > 0).reduce((a, b) => (sums[b]! < sums[a]! - 0.01 ? b : a), 2);
    wrong += (sums[best]! / samples.length) * thickness;
    const { outer, holes } = nest(samples[best]!.rings.map(toPath).filter((p) => Math.abs(area(p)) > 0.05));
    extra += Math.max(0, outer.length - 1);
    tiny += outer.filter((p) => Math.abs(area(p)) < TINY).length;
    return { outer, holes, thickness };
  });
  return { axis, slabs, error: wrong / volume, extra, tiny };
}

/** Lower is better. One loose piece weighs as much as 4 % of the volume in the wrong place, a tiny one twice as much more. */
const cost = (s: Stack): number => s.error + 0.04 * s.extra + 0.08 * s.tiny + 0.005 * s.slabs.length;

export async function bestStack(mesh: BodyMesh, part: PartInfo, box: { min: Vec3; max: Vec3; volume: number }, sheet: number, axes: readonly Axis[], pause: () => Promise<void>): Promise<Stack> {
  let best: Stack | null = null;
  for (const axis of axes) {
    const { index } = AXES[axis];
    const sections = new Sections(mesh, part, axis);
    for (const edges of borders(box.min[index], box.max[index], sheet)) {
      await pause();
      const next = makeStack(sections, axis, edges, box.volume);
      if (!best || cost(next) < cost(best) - 1e-6) best = next;
    }
  }
  return best!;
}

/** False when so much is lost or loose that another way of making the part is better. */
export const suits = (s: Stack): boolean => s.error <= 0.25 && s.extra <= 2 * s.slabs.length && s.tiny <= s.slabs.length;
