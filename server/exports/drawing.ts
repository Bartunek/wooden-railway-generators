/** 2D drawings in mm: reading SolidCraft's view drawings, and writing DXF and SVG at true scale. */

export type P2 = [number, number];
/** A line, or an arc: `bulge` is the tangent of a quarter of its angle, positive when it turns left. */
export interface Segment {
  a: P2;
  b: P2;
  bulge: number;
}
/** Segments joined end to end. */
export interface Path {
  segments: Segment[];
  closed: boolean;
}
export interface Label {
  text: string;
  at: P2;
  height: number;
}
export interface Layer {
  name: string;
  /** AutoCAD colour number and the matching web colour. */
  color: [number, string];
  paths: Path[];
  labels?: Label[];
}

export const RED: Layer["color"] = [1, "#d00000"];
export const BLUE: Layer["color"] = [5, "#0000d0"];
export const GREY: Layer["color"] = [8, "#808080"];
export const GREEN: Layer["color"] = [3, "#008000"];

const EPS = 1e-6;
export const distance = (a: P2, b: P2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

export interface Arc {
  centre: P2;
  radius: number;
  /** Start angle, and signed sweep in radians. */
  from: number;
  sweep: number;
}
export function arcOf({ a, b, bulge }: Segment): Arc | null {
  if (Math.abs(bulge) < 1e-9) return null;
  // The centre lies beside the middle of the chord.
  const k = (1 - bulge * bulge) / (4 * bulge);
  const centre: P2 = [(a[0] + b[0]) / 2 - k * (b[1] - a[1]), (a[1] + b[1]) / 2 + k * (b[0] - a[0])];
  return { centre, radius: distance(a, centre), from: Math.atan2(a[1] - centre[1], a[0] - centre[0]), sweep: 4 * Math.atan(bulge) };
}
/** The point at a share (0 to 1) of the way along a segment. */
export function along(s: Segment, t: number): P2 {
  const arc = arcOf(s);
  if (!arc) return [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t];
  const angle = arc.from + arc.sweep * t;
  return [arc.centre[0] + arc.radius * Math.cos(angle), arc.centre[1] + arc.radius * Math.sin(angle)];
}
export function circle(centre: P2, radius: number): Path {
  const [l, r]: [P2, P2] = [[centre[0] - radius, centre[1]], [centre[0] + radius, centre[1]]];
  return { closed: true, segments: [{ a: r, b: l, bulge: 1 }, { a: l, b: r, bulge: 1 }] };
}

export function move(path: Path, [dx, dy]: P2): Path {
  const shift = (p: P2): P2 => [p[0] + dx, p[1] + dy];
  return { closed: path.closed, segments: path.segments.map((s) => ({ a: shift(s.a), b: shift(s.b), bulge: s.bulge })) };
}

/** Corners of a polygon that stays within `chord` of the path. */
export function flatten(path: Path, chord = 0.005): P2[] {
  const points: P2[] = path.segments.flatMap((s) => {
    const arc = arcOf(s);
    const n = arc ? Math.max(1, Math.ceil(Math.abs(arc.sweep) / (2 * Math.acos(Math.max(0, 1 - chord / arc.radius))))) : 1;
    return Array.from({ length: n }, (_, i) => along(s, i / n));
  });
  if (!path.closed && path.segments.length) points.push(path.segments.at(-1)!.b);
  return points;
}

/** Signed area, exact for lines and arcs. Positive when the path runs counterclockwise. */
export const area = (path: Path): number =>
  path.segments.reduce((sum, s) => {
    const arc = arcOf(s);
    return sum + (s.a[0] * s.b[1] - s.b[0] * s.a[1]) / 2 + (arc ? (arc.radius ** 2 * (arc.sweep - Math.sin(arc.sweep))) / 2 : 0);
  }, 0);

export function inside([x, y]: P2, polygon: P2[]): boolean {
  let odd = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [[xi, yi], [xj, yj]] = [polygon[i]!, polygon[j]!];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
  }
  return odd;
}

export function bounds(paths: Path[]): { min: P2; max: P2 } {
  const points = paths.flatMap((p) => flatten(p, 0.001));
  return {
    min: [points.reduce((m, p) => Math.min(m, p[0]), Infinity), points.reduce((m, p) => Math.min(m, p[1]), Infinity)],
    max: [points.reduce((m, p) => Math.max(m, p[0]), -Infinity), points.reduce((m, p) => Math.max(m, p[1]), -Infinity)],
  };
}

// ---------------------------------------------------------------- from polygons

/** Lines and arcs that stay within `tolerance` of closely spaced points on a smooth curve. */
export function fitArcs(points: P2[], tolerance = 0.003): Segment[] {
  const through = (i: number, j: number): Segment | null => {
    const [a, m, b] = [points[i]!, points[(i + j) >> 1]!, points[j]!];
    const chord = distance(a, b);
    if (chord < EPS) return null;
    if (j - i === 1) return { a, b, bulge: 0 };
    // The angle at which the middle point sees the chord gives the arc through all three.
    const [ux, uy, vx, vy] = [a[0] - m[0], a[1] - m[1], b[0] - m[0], b[1] - m[1]];
    const bulge = -Math.tan((Math.PI - Math.atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy)) / 2) * Math.sign(ux * vy - uy * vx);
    const s: Segment = { a, b, bulge: Math.abs(bulge) * chord < tolerance ? 0 : bulge };
    const arc = arcOf(s);
    // An arc is divided evenly. One long side is a straight line that only looks like part of a very flat arc.
    if (arc && (j - i < 3 || points.slice(i, j).some((p, k) => distance(p, points[i + k + 1]!) > 0.6 * chord))) return null;
    // Middles count too: three corners always lie on some circle.
    for (let k = i + 0.5; k < j; k += 0.5) {
      const [low, high] = [points[Math.floor(k)]!, points[Math.ceil(k)]!];
      const p: P2 = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2];
      const off = arc ? Math.abs(distance(p, arc.centre) - arc.radius) : Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / chord;
      if (off > tolerance) return null;
    }
    return arc && Math.abs(arc.sweep) > Math.PI ? null : s;
  };
  const out: Segment[] = [];
  for (let i = 0; i < points.length - 1; ) {
    let [best, end] = [through(i, i + 1), i + 1];
    for (let j = i + 2; j < points.length; j++) {
      const s = through(i, j);
      // Two sides are too few to tell an arc.
      if (!s && j > i + 3) break;
      if (s) [best, end] = [s, j];
    }
    if (best) out.push(best);
    i = end;
  }
  return out;
}

// ---------------------------------------------------------------- DXF in

function arcBetween(centre: P2, radius: number, from: number, sweep: number): Segment[] {
  const parts = Math.abs(sweep) > Math.PI ? 2 : 1;
  const point = (angle: number): P2 => [centre[0] + radius * Math.cos(angle), centre[1] + radius * Math.sin(angle)];
  return Array.from({ length: parts }, (_, i) => ({ a: point(from + (sweep * i) / parts), b: point(from + (sweep * (i + 1)) / parts), bulge: Math.tan(sweep / parts / 4) }));
}
const turn = (from: number, to: number): number => (((to - from) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);

/** LINE, ARC, CIRCLE and LWPOLYLINE of the ENTITIES section. */
export function readDxf(text: string): { layer: string; path: Path }[] {
  const lines = text.split(/\r?\n/);
  const pairs: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([Number(lines[i]), lines[i + 1]!.trim()]);
  const start = pairs.findIndex(([c, v], i) => c === 2 && v === "ENTITIES" && pairs[i - 1]?.[1] === "SECTION");
  const found: { layer: string; path: Path }[] = [];
  for (let i = start + 1; i < pairs.length && pairs[i]![1] !== "ENDSEC"; ) {
    const kind = pairs[i]![1];
    let end = i + 1;
    while (end < pairs.length && pairs[end]![0] !== 0) end++;
    const body = pairs.slice(i + 1, end);
    i = end;
    const text = (code: number) => body.find(([c]) => c === code)?.[1];
    const num = (code: number) => Number(text(code) ?? 0);
    const layer = text(8) ?? "0";
    const at: P2 = [num(10), num(20)];
    if (kind === "LINE") found.push({ layer, path: { closed: false, segments: [{ a: at, b: [num(11), num(21)], bulge: 0 }] } });
    else if (kind === "CIRCLE") found.push({ layer, path: circle(at, num(40)) });
    else if (kind === "ARC") {
      const [from, to] = [(num(50) * Math.PI) / 180, (num(51) * Math.PI) / 180];
      found.push({ layer, path: { closed: false, segments: arcBetween(at, num(40), from, turn(from, to)) } });
    } else if (kind === "LWPOLYLINE") {
      const corners: { p: P2; bulge: number }[] = [];
      for (const [code, value] of body) {
        if (code === 10) corners.push({ p: [Number(value), 0], bulge: 0 });
        else if (code === 20) corners.at(-1)!.p[1] = Number(value);
        else if (code === 42) corners.at(-1)!.bulge = Number(value);
      }
      const closed = (num(70) & 1) === 1;
      const segments = corners.map((c, k) => ({ a: c.p, b: corners[(k + 1) % corners.length]!.p, bulge: c.bulge })).slice(0, closed ? undefined : -1);
      found.push({ layer, path: { closed, segments: segments.filter((s) => distance(s.a, s.b) > EPS) } });
    } else if (kind !== "TEXT" && kind !== "MTEXT") throw new Error(`the drawing holds an unexpected ${kind}`);
  }
  return found;
}

// ---------------------------------------------------------------- out

const n = (v: number): string => String(Number(v.toFixed(6)) + 0);

/** A full circle of two halves, as `circle` makes it. */
function asCircle({ segments, closed }: Path): Arc | null {
  if (!closed || segments.length !== 2 || segments.some((s) => Math.abs(Math.abs(s.bulge) - 1) > 1e-6)) return null;
  return arcOf(segments[0]!);
}

/** An R12 file, which every CAM and laser program reads: circles, and polylines with true arcs. */
export function writeDxf(layers: Layer[]): string {
  const out: (string | number)[] = [];
  const put = (...pairs: (string | number)[]) => out.push(...pairs);
  const paths = layers.flatMap((l) => l.paths);
  const box = paths.length ? bounds(paths) : { min: [0, 0], max: [0, 0] };
  put(0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1009", 9, "$INSUNITS", 70, 4, 9, "$MEASUREMENT", 70, 1,
    9, "$EXTMIN", 10, n(box.min[0]!), 20, n(box.min[1]!), 9, "$EXTMAX", 10, n(box.max[0]!), 20, n(box.max[1]!), 0, "ENDSEC");
  put(0, "SECTION", 2, "TABLES", 0, "TABLE", 2, "LTYPE", 70, 1, 0, "LTYPE", 2, "CONTINUOUS", 70, 0, 3, "Solid line", 72, 65, 73, 0, 40, 0, 0, "ENDTAB");
  put(0, "TABLE", 2, "LAYER", 70, layers.length);
  for (const l of layers) put(0, "LAYER", 2, l.name, 70, 0, 62, l.color[0], 6, "CONTINUOUS");
  put(0, "ENDTAB", 0, "ENDSEC", 0, "SECTION", 2, "ENTITIES");
  for (const { name, paths: list, labels = [] } of layers) {
    for (const path of list) {
      const round = asCircle(path);
      if (round) put(0, "CIRCLE", 8, name, 10, n(round.centre[0]), 20, n(round.centre[1]), 40, n(round.radius));
      else if (!path.closed && path.segments.length === 1) {
        const s = path.segments[0]!;
        const arc = arcOf(s);
        if (!arc) put(0, "LINE", 8, name, 10, n(s.a[0]), 20, n(s.a[1]), 11, n(s.b[0]), 21, n(s.b[1]));
        else {
          const [from, to] = arc.sweep > 0 ? [arc.from, arc.from + arc.sweep] : [arc.from + arc.sweep, arc.from];
          const degrees = (v: number) => n((((v * 180) / Math.PI) % 360 + 360) % 360);
          put(0, "ARC", 8, name, 10, n(arc.centre[0]), 20, n(arc.centre[1]), 40, n(arc.radius), 50, degrees(from), 51, degrees(to));
        }
      } else {
        put(0, "POLYLINE", 8, name, 66, 1, 10, 0, 20, 0, 30, 0, 70, path.closed ? 1 : 0);
        const corners = path.segments.map((s) => ({ p: s.a, bulge: s.bulge }));
        if (!path.closed) corners.push({ p: path.segments.at(-1)!.b, bulge: 0 });
        for (const { p, bulge } of corners) put(0, "VERTEX", 8, name, 10, n(p[0]), 20, n(p[1]), 30, 0, ...(bulge ? [42, n(bulge)] : []));
        put(0, "SEQEND", 8, name);
      }
    }
    for (const { text, at, height } of labels) put(0, "TEXT", 8, name, 10, n(at[0]), 20, n(at[1]), 30, 0, 40, n(height), 1, text.replace(/[^\x20-\x7e]/g, "?"));
  }
  put(0, "ENDSEC", 0, "EOF");
  return `${out.join("\r\n")}\r\n`;
}

/** Opens at true size: width and height are in mm. */
export function writeSvg(layers: Layer[], title: string): string {
  const paths = layers.flatMap((l) => l.paths);
  const { min, max } = bounds(paths);
  const pad = 2;
  const [x0, y1] = [min[0] - pad, max[1] + pad];
  const [w, h] = [max[0] - min[0] + 2 * pad, max[1] - min[1] + 2 * pad];
  // SVG's Y axis points down.
  const at = ([x, y]: P2) => `${n(x - x0)} ${n(y1 - y)}`;
  const draw = (path: Path): string => {
    if (!path.segments.length) return "";
    const steps = path.segments.map((s) => {
      const arc = arcOf(s);
      return arc ? `A${n(arc.radius)} ${n(arc.radius)} 0 ${Math.abs(arc.sweep) > Math.PI + 1e-9 ? 1 : 0} ${arc.sweep > 0 ? 0 : 1} ${at(s.b)}` : `L${at(s.b)}`;
    });
    return `M${at(path.segments[0]!.a)}${steps.join("")}${path.closed ? "Z" : ""}`;
  };
  const escape = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}mm" height="${n(h)}mm" viewBox="0 0 ${n(w)} ${n(h)}"><title>${escape(title)}</title>`,
    ...layers.map((l) => [
      `<g id="${escape(l.name)}" fill="none" stroke="${l.color[1]}" stroke-width="0.1">`,
      ...l.paths.map((p) => `<path d="${draw(p)}"/>`),
      ...(l.labels ?? []).map((t) => `<text x="${n(t.at[0] - x0)}" y="${n(y1 - t.at[1])}" font-family="sans-serif" font-size="${n(t.height)}" fill="${l.color[1]}" stroke="none">${escape(t.text)}</text>`),
      "</g>",
    ].join("\n")),
    "</svg>\n",
  ].join("\n");
}
