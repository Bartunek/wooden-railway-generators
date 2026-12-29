/** Reads the DXF files in tests, apart from the code that writes them. */
export type P2 = [number, number];
interface Loop { layer: string; points: P2[]; area: number }
export interface Drawing { loops: Loop[]; circles: { layer: string; at: P2; r: number }[]; open: { layer: string; points: P2[] }[]; units: string | undefined; texts: string[] }

/** A small R12 reader. Arcs become chords of at most 3 degrees; areas of arcs are exact. */
export function readDrawing(data: Buffer): Drawing {
  const lines = data.toString("latin1").split("\r\n");
  const pairs = Array.from({ length: lines.length >> 1 }, (_, i) => [Number(lines[2 * i]), lines[2 * i + 1]!] as const);
  const units = pairs[pairs.findIndex(([c, v]) => c === 9 && v === "$INSUNITS") + 1]?.[1];
  const out: Drawing = { loops: [], circles: [], open: [], units, texts: [] };
  const blocks: { kind: string; get: (code: number) => string | undefined }[] = [];
  for (const [code, value] of pairs.slice(pairs.findIndex(([, v]) => v === "ENTITIES") + 1)) {
    if (code === 0) {
      const found = new Map<number, string>();
      blocks.push({ kind: value, get: (c) => found.get(c) });
      (blocks.at(-1) as unknown as { found: Map<number, string> }).found = found;
    } else (blocks.at(-1) as unknown as { found: Map<number, string> }).found.set(code, value);
  }
  let poly: { layer: string; closed: boolean; v: [number, number, number][] } | null = null;
  for (const { kind, get } of blocks) {
    const n = (c: number) => Number(get(c) ?? 0);
    const layer = get(8) ?? "";
    if (kind === "CIRCLE") out.circles.push({ layer, at: [n(10), n(20)], r: n(40) });
    else if (kind === "LINE") out.open.push({ layer, points: [[n(10), n(20)], [n(11), n(21)]] });
    else if (kind === "ARC") {
      const [from, to] = [n(50), n(51) <= n(50) ? n(51) + 360 : n(51)];
      out.open.push({ layer, points: Array.from({ length: 31 }, (_, i): P2 => { const a = ((from + ((to - from) * i) / 30) * Math.PI) / 180; return [n(10) + n(40) * Math.cos(a), n(20) + n(40) * Math.sin(a)]; }) });
    } else if (kind === "TEXT") out.texts.push(get(1)!);
    else if (kind === "POLYLINE") poly = { layer, closed: (n(70) & 1) === 1, v: [] };
    else if (kind === "VERTEX") poly!.v.push([n(10), n(20), n(42)]);
    else if (kind === "SEQEND") {
      const { v, closed } = poly!;
      const points: P2[] = [];
      let area = 0;
      v.forEach(([x, y, bulge], i) => {
        const next = v[(i + 1) % v.length]!;
        points.push([x, y]);
        if (!closed && i === v.length - 1) return;
        area += (x * next[1] - next[0] * y) / 2;
        if (!bulge) return;
        const angle = 4 * Math.atan(bulge);
        const chord = Math.hypot(next[0] - x, next[1] - y);
        const r = chord / 2 / Math.sin(angle / 2);
        area += (r * r * (angle - Math.sin(angle))) / 2;
        // Turn the start point about the centre.
        const [mx, my, h] = [(x + next[0]) / 2, (y + next[1]) / 2, r * Math.cos(angle / 2)];
        const [cx, cy] = [mx - (h * (next[1] - y)) / chord, my + (h * (next[0] - x)) / chord];
        const steps = Math.ceil(Math.abs(angle) / 0.05);
        for (let k = 1; k < steps; k++) { const a = (angle * k) / steps; points.push([cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)]); }
      });
      if (closed) out.loops.push({ layer: poly!.layer, points, area });
      else out.open.push({ layer: poly!.layer, points });
    }
  }
  return out;
}
