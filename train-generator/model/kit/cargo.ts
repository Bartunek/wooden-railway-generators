/** Loads: heaps, round stacks and barrels. */
import type { Arc, Builder, Expr, Expr3, Span } from "../builder.ts";
import type { Vec3 } from "../types.ts";

export type HeapKind = "coal" | "gravel" | "grain" | "wood";

export interface Heap {
  /** Extent of the opening the load fills, already with its gap. Centred on Y = 0. */
  x: Span;
  side: string;
  /** Where the load touches the walls, and its highest point. */
  edge: string;
  top: string;
  /** Underside of the load. Lumps stay above it. */
  floor: string;
  /** Rounding of the block's upright corners. */
  corner: string;
  /** Horizontal length of the slope from the edge to the top. */
  run: string;
  kind: HeapKind;
}

/**
 * Shapes the top of a load. `body` must be a block that fills the opening and reaches 2 mm above `top`.
 * Coal is a hipped heap of angular lumps, gravel a crowned one, covered with cut stones, grain a smooth mound, wood a row of split logs.
 */
export function heap(b: Builder, body: string, h: Heap): void {
  const [x0, x1] = [`(${h.x[0]})`, `(${h.x[1]})`];
  if (h.kind === "wood") return logs(b, body, h);
  b.derive("heapMiddle", `(${x0} + ${x1}) / 2`, "Middle of the heap");
  b.derive("heapLong", `(${x1} - ${x0}) / 2`, "Half the length of the heap");
  b.derive("heapWide", h.side, "Half the width of the heap");
  const lumpy = h.kind !== "grain" && lumpSize(b, h) >= 0.8;
  // Lumps stand out from the flat top, and the highest of them ends at the top of the load.
  b.derive("heapRise", lumpy ? `${h.top} - (${h.edge}) - min(0.45 * lumpSize, 0.6 * (${h.top} - (${h.edge})))` : `${h.top} - (${h.edge})`, "Height of the heap above its edge, without the lumps");
  b.derive("heapRun", `(${h.run}) * heapRise / (${h.top} - (${h.edge}))`, "Length of the heap's slopes");
  const flat = `${h.edge} + heapRise`;
  const low = `${h.edge} - 100 mm`;
  const hip = (name: string, plane: "XZ" | "YZ", middle: string, half: string) => {
    const at = (e: string) => `${middle} + (${e})`;
    const span: Span = plane === "XZ" ? ["-bodyWidth", "bodyWidth"] : ["-bodyLength", "bodyLength"];
    let points: [Expr, Expr][];
    let arcs: Arc[] = [];
    if (h.kind !== "grain") {
      // Sloping sides carried on a little outside the block, so that no cut ends on its faces
      const out = `heapRise / heapRun`;
      points = [[at(`-(${half}) - 1 mm`), low], [at(`${half} + 1 mm`), low], [at(`${half} + 1 mm`), `${h.edge} - ${out} * 1 mm`], [at(`${half} - heapRun`), flat], [at(`heapRun - (${half})`), flat], [at(`-(${half}) - 1 mm`), `${h.edge} - ${out} * 1 mm`]];
    } else {
      points = [[at(`-(${half}) - 0.5 mm`), low], [at(`${half} + 0.5 mm`), low], [at(`${half} + 0.5 mm`), h.edge], [at(`-(${half}) - 0.5 mm`), h.edge]];
      arcs = [{ from: 2, through: [middle, h.top] }];
    }
    b.prism(name, { intersect: body }, { plane, span, points, arcs });
  };
  hip("Heap along", "XZ", "heapMiddle", "heapLong");
  hip("Heap across", "YZ", "0 mm", "heapWide");
  if (lumpy) lumps(b, body, h);
}

function lumpSize(b: Builder, h: Heap): number {
  b.derive("lumpSize", `min(${h.kind === "coal" ? "2.8 mm, 0.19" : "2.7 mm, 0.18"} * min(heapLong, heapWide), 0.5 * (${h.edge} - (${h.floor})), 0.27 * (${h.top} - (${h.floor})))`, "Size of a lump");
  return b.v("lumpSize");
}

/** A box about the origin, turned: half sizes as shares of `lumpSize`. */
interface Turned {
  half: Vec3;
  axis: Vec3;
  angle: number;
}
/** A lump is one turned box, or what two of them have in common: an irregular stone with a dozen faces. */
type Lump = [Turned] | [Turned, Turned];

const COAL: Lump[] = [
  [{ half: [1.05, 0.85, 0.75], axis: [0.3, -0.4, 0.5], angle: 65 }],
  [{ half: [0.95, 0.8, 0.8], axis: [-0.4, 0.2, 0.4], angle: 110 }],
  [{ half: [0.8, 0.75, 0.65], axis: [0.2, 0.45, 0.6], angle: 40 }],
  [{ half: [1.1, 0.75, 0.7], axis: [-0.25, -0.3, 0.7], angle: 140 }],
];
const STONES: Lump[] = [
  [{ half: [1.15, 0.95, 0.9], axis: [0.3, -0.4, 0.5], angle: 65 }, { half: [1.1, 1, 0.9], axis: [0.5, 0.2, 0.3], angle: 48 }],
  [{ half: [0.95, 0.85, 0.75], axis: [-0.4, 0.2, 0.4], angle: 110 }, { half: [0.9, 0.95, 0.8], axis: [0.1, 0.6, 0.3], angle: 41 }],
  [{ half: [1.3, 0.9, 0.8], axis: [0.1, 0.3, 0.8], angle: 25 }, { half: [1.15, 1.05, 0.85], axis: [0.7, 0.1, 0.4], angle: 52 }],
  [{ half: [0.8, 0.75, 0.7], axis: [-0.3, -0.5, 0.6], angle: 80 }, { half: [0.8, 0.8, 0.7], axis: [0.4, -0.1, 0.5], angle: 37 }],
  [{ half: [1.05, 1.1, 0.7], axis: [0.2, -0.1, 0.9], angle: 33 }, { half: [1.05, 0.95, 0.95], axis: [0.3, 0.7, 0.2], angle: 46 }],
];

/** Lumps scattered over the heap, always in the same places. A few shapes are made once, then copied and turned about Z. One is always in the middle. */
function lumps(b: Builder, body: string, h: Heap): void {
  const coal = h.kind === "coal";
  const kinds = (coal ? COAL : STONES).map((lump) => ({ lump, ...extent(lump), first: undefined as { name: string; at: Expr3 } | undefined }));
  const spacing = coal ? 2.3 : 1.85;
  const across = (half: string, most: number) => Math.max(3, Math.min(most, Math.round((2 * b.v(half)) / (spacing * b.v("lumpSize")))));
  const [nx, ny] = [across("heapLong", coal ? 9 : 12), across("heapWide", coal ? 5 : 6)];
  const random = scatter(17);
  const names: string[] = [];
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const central = i === Math.floor(nx / 2) && j === Math.floor(ny / 2);
      const kind = kinds[central ? 0 : Math.floor(random() * kinds.length)]!;
      // From -1 to 1, as far as a lump can go without touching the walls
      const spread = (k: number, n: number, shift: number) => Math.max(-1, Math.min(1, (2 * (k + 0.5 + shift + 0.5 * (random() - 0.5))) / n - 1));
      const u = central ? "0" : (0.97 * spread(i, nx, 0)).toFixed(3);
      const v = central ? "0" : (0.97 * spread(j, ny, i % 2 ? 0.2 : -0.2)).toFixed(3);
      const place = (share: string, half: string) => `(${share}) * (${half} - ${kind.radius.toFixed(3)} * lumpSize - 0.1 mm)`;
      const [dx, y] = [place(u, "heapLong"), place(v, "heapWide")];
      const surface = `${h.edge} + heapRise * min(1, (heapLong - abs(${dx})) / heapRun, (heapWide - abs(${y})) / heapRun)`;
      const at: Expr3 = [`heapMiddle + ${dx}`, y, `min(${surface} - 0.15 * lumpSize, ${h.top} - ${kind.up.toFixed(4)} * lumpSize)`];
      const name = `Lump ${names.length + 1}`;
      names.push(name);
      if (kind.first) b.copy(`${name} placed`, kind.first.name, name, at.map((e, k) => `${e} - (${kind.first!.at[k]})`) as Expr3, { about: kind.first.at, angle: Math.round(360 * random()) });
      else {
        makeLump(b, name, kind.lump, at);
        kind.first = { name, at };
      }
    }
  // All at once: joining one by one takes many times longer.
  b.combine("Lumps joined", "join", body, names);
  // Now and then two corners of different lumps fall within a hair of each other, which the kernel refuses.
  b.nudgeable("Lumps joined", "lumpSize");
}

function makeLump(b: Builder, name: string, lump: Lump, at: Expr3): void {
  lump.forEach(({ half, axis, angle }, i) => {
    const part = i === 0 ? name : `${name} cutter`;
    const side = (k: 0 | 1 | 2): Span => [`${at[k]} - ${half[k]} * lumpSize`, `${at[k]} + ${half[k]} * lumpSize`];
    b.box(part, { body: part }, side(0), side(1), side(2));
    b.turn(`${part} turned`, part, at, axis, angle);
    if (i > 0) b.combine(`${name} cut`, "intersect", name, [part]);
  });
}

/** How far the corners of a lump reach up and sideways from its middle, as shares of `lumpSize`. */
function extent(lump: Lump): { up: number; radius: number } {
  // Every face as a plane: outward direction and distance
  const planes = lump.flatMap((box) => matrix(box).flatMap((n, k) => [1, -1].map((sign) => ({ n: n.map((c) => c * sign) as Vec3, d: box.half[k]! }))));
  let [up, radius] = [0, 0];
  for (let i = 0; i < planes.length; i++)
    for (let j = 0; j < i; j++)
      for (let k = 0; k < j; k++) {
        const [p, q, r] = [planes[i]!, planes[j]!, planes[k]!];
        const [qr, rp, pq] = [cross(q.n, r.n), cross(r.n, p.n), cross(p.n, q.n)];
        const det = dot(p.n, qr);
        if (Math.abs(det) < 1e-9) continue;
        const corner = [0, 1, 2].map((a) => (p.d * qr[a]! + q.d * rp[a]! + r.d * pq[a]!) / det) as Vec3;
        if (planes.some((o) => dot(o.n, corner) > o.d + 1e-9)) continue;
        up = Math.max(up, corner[2]);
        radius = Math.max(radius, Math.hypot(corner[0], corner[1]));
      }
  return { up, radius };
}

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The directions of a turned box's own X, Y and Z axes (Rodrigues' formula). */
function matrix({ axis, angle }: Turned): [Vec3, Vec3, Vec3] {
  const length = Math.hypot(...axis);
  const k = axis.map((a) => a / length) as Vec3;
  const [c, s] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  const turn = (v: Vec3): Vec3 => {
    const side = cross(k, v);
    return v.map((e, i) => e * c + side[i]! * s + k[i]! * dot(k, v) * (1 - c)) as Vec3;
  };
  return [turn([1, 0, 0]), turn([0, 1, 0]), turn([0, 0, 1])];
}

/** A small fixed sequence of numbers between 0 and 1. */
function scatter(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Split logs lying lengthwise side by side, the middle ones highest. */
function logs(b: Builder, body: string, h: Heap): void {
  const [x0, x1] = h.x;
  b.count("woodCount", `max(3, ceil(2 * (${h.side}) / min(5.4 mm, (${h.top} - (${h.floor})) / 1.65)))`, "Logs side by side, a whole number");
  b.derive("woodPitch", `2 * (${h.side}) / woodCount`, "Distance between the logs");
  b.derive("woodRadius", "0.56 * woodPitch", "Radius of a log. Neighbours run into each other, which makes one part. A low bunker gets thinner logs");
  const n = b.v("woodCount");
  b.derive("woodDrop", `min(0.9 * woodRadius, 0.8 * (${h.top} - (${h.edge})))`, "How much lower the outer logs lie than the middle one");
  b.box("Wood bed", { cut: body }, ["-bodyLength", "bodyLength"], ["-bodyWidth", "bodyWidth"], [`${h.top} - woodDrop - woodRadius`, `${h.top} + 10 mm`]);
  for (let i = 0; i < n; i++) {
    const off = Math.abs(i - (n - 1) / 2) / ((n - 1) / 2);
    const away = n % 2 === 0 ? (off - 1 / (n - 1)) / (1 - 1 / (n - 1)) : off;
    const y = `(${i - (n - 1) / 2}) * woodPitch * (1 - 0.12 / woodCount)`;
    // The outer logs end where the corners start to round.
    const inset = i === 0 || i === n - 1 ? h.corner : `0.25 * ${h.corner}`;
    const short = `(${["0 mm", "1.1 mm", "0.4 mm", "1.5 mm", "0.7 mm"][i % 5]!} + ${inset})`;
    const name = `Log ${i + 1}`;
    const outer = `(${h.side}) - woodRadius`;
    b.cylinder(name, { join: body }, { base: [`(${x0}) + ${short}`, `max(-(${outer}), min(${outer}, ${y}))`, `${h.top} - woodRadius - ${away.toFixed(4)} * woodDrop`], axis: "X", r: "woodRadius", h: `(${x1}) - (${x0}) - 2 * ${short}` });
  }
}

/** Equal round bars stacked in rows, each row in the gaps of the one below. Returns the names, the first bar first. */
export function stack(b: Builder, label: string, o: { bottom: number; rows: number; diameter: string; length: string; z: string; finish?: (first: string, at: { y: string; z: string }) => void }): string[] {
  // Kept a hair apart, so that neighbours touch without sharing volume.
  const r = `(${o.diameter}) / 2 - 0.01 mm`;
  const at = (row: number, i: number) => ({ y: `(${i - (o.bottom - row - 1) / 2}) * (${o.diameter})`, z: `(${o.z}) + (${o.diameter}) * (0.5 + ${row} * sqrt(3) / 2)` });
  const first = `${label} 1`;
  const start = at(0, 0);
  b.cylinder(first, { body: first }, { base: [`-(${o.length}) / 2`, start.y, start.z], axis: "X", r, h: o.length });
  o.finish?.(first, start);
  const names = [first];
  for (let row = 0; row < o.rows; row++)
    for (let i = 0; i < o.bottom - row; i++) {
      if (row === 0 && i === 0) continue;
      const to = at(row, i);
      const name = `${label} ${names.length + 1}`;
      b.copy(`${name} placed`, first, name, ["0 mm", `${to.y} - (${start.y})`, `${to.z} - (${start.z})`]);
      names.push(name);
    }
  return names;
}
