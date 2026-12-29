/** Loads: heaps, round stacks and barrels. */
import type { Arc, Builder, Expr, Span } from "../builder.ts";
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
 * Coal is a hipped heap of angular lumps, gravel one of pebbles, grain a smooth mound, wood a row of split logs.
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
  b.derive("lumpSize", `min(${h.kind === "coal" ? "2.8 mm" : "2.7 mm"}, 0.19 * min(heapLong, heapWide), 0.5 * (${h.edge} - (${h.floor})), 0.27 * (${h.top} - (${h.floor})))`, "Size of a lump");
  return b.v("lumpSize");
}

/** Lumps scattered over the heap at fixed shares of its size, always in the same places. One is always in the middle. */
function lumps(b: Builder, body: string, h: Heap): void {
  const coal = h.kind === "coal";
  const across = (half: string, spacing: number, most: number) => Math.max(2, Math.min(most, Math.round((2 * 0.8 * b.v(half)) / (spacing * b.v("lumpSize")))));
  const spacing = coal ? 2.3 : 2.05;
  const [nx, ny] = [across("heapLong", spacing, 8), across("heapWide", spacing, 5)];
  // Pebbles stay clear of each other: round shapes that cross are slow to join.
  const jitter = coal ? 0.5 : 0.24;
  const random = scatter(17);
  const names: string[] = [];
  let n = 0;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const central = i === Math.floor(nx / 2) && j === Math.floor(ny / 2);
      const u = central ? 0 : ((i + 0.5 + jitter * (random() - 0.5)) / nx - 0.5) * (coal ? 1.42 : 1.62);
      const v = central ? 0 : ((j + 0.5 + jitter * (random() - 0.5) + (i % 2 ? 0.2 : -0.2)) / ny - 0.5) * (coal ? 1.32 : 1.56);
      const size = coal ? 0.85 + 0.4 * random() : 0.8 + 0.25 * random();
      const [us, vs, ss] = [u, v, size].map((s) => s.toFixed(3)) as [string, string, string];
      // Height of the heap here
      const share = (s: string, half: string) => `(1 - abs(${s})) * ${half} / heapRun`;
      const surface = `${h.edge} + heapRise * min(1, ${share(us, "heapLong")}, ${share(vs, "heapWide")})`;
      const name = `Lump ${++n}`;
      const [x, y] = [`heapMiddle + (${us}) * heapLong`, `(${vs}) * heapWide`];
      if (!coal) {
        b.sphere(name, { body: name }, [x, y, `min(${surface} - 0.35 * lumpSize, ${h.top} - ${ss} * lumpSize)`], `${ss} * lumpSize`);
        names.push(name);
        continue;
      }
      // An angular lump: a turned box. `reach` is how far its highest corner lies above its middle.
      const axis: Vec3 = [random() - 0.5, random() - 0.5, 0.35 + 0.4 * random()].map((a) => Number(a.toFixed(3))) as Vec3;
      const angle = Math.round(25 + 130 * random());
      const half = [0.95, 0.8, 0.7].map((a) => a * size);
      const reach = upReach(axis, angle, half).toFixed(4);
      const z = `min(${surface} - 0.12 * lumpSize, ${h.top} - ${reach} * lumpSize)`;
      const [a, c, d] = half.map((e) => `${e.toFixed(3)} * lumpSize`) as [string, string, string];
      b.box(name, { body: name }, [`${x} - ${a}`, `${x} + ${a}`], [`${y} - ${c}`, `${y} + ${c}`], [`${z} - ${d}`, `${z} + ${d}`]);
      b.turn(`${name} turned`, name, [x, y, z], axis, angle);
      names.push(name);
    }
  // All at once: joining one by one takes many times longer.
  b.combine("Lumps joined", "join", body, names);
}

/** How far a box with these half sizes reaches up after a turn (Rodrigues' formula, third row of the matrix). */
function upReach(axis: Vec3, degrees: number, half: number[]): number {
  const length = Math.hypot(...axis);
  const [x, y, z] = axis.map((a) => a / length) as Vec3;
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const row = [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)];
  // A hair more, so that rounding never lets a corner poke through the top
  return row.reduce((sum, r, i) => sum + Math.abs(r) * half[i]!, 0) + 0.0005;
}

/** A small fixed sequence of numbers between 0 and 1. */
function scatter(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Split logs lying lengthwise side by side, the middle ones highest. */
function logs(b: Builder, body: string, h: Heap): void {
  const [x0, x1] = h.x;
  b.count("woodCount", `max(3, floor(2 * (${h.side}) / 5.2 mm))`, "Logs side by side, a whole number");
  b.derive("woodPitch", `2 * (${h.side}) / woodCount`, "Distance between the logs");
  b.derive("woodRadius", "0.56 * woodPitch", "Radius of a log. Neighbours run into each other, which makes one part");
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
