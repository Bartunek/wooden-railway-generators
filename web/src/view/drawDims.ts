/** Draws dimensions with extension lines, arrows and numbers on a 2D canvas over the model. */
import type { Vec3 } from "../../../model/types.ts";
import { showSize } from "../state/fit.ts";
import type { Dim } from "./dims.ts";

export interface Frame {
  /** Model point to CSS pixels. */
  project(p: Vec3): { x: number; y: number };
  width: number;
  height: number;
}
export interface Label {
  id: string;
  param: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
}
export const INK = { line: "#3c5566", text: "#17364f", soft: "#4d6472", strong: "#a92f22", paper: "#fbfcf9" };
const FONT = '"National Park Variable", sans-serif';

export function drawDims(ctx: CanvasRenderingContext2D, dims: Dim[], frame: Frame, active: string | null): Label[] {
  const labels: Label[] = [];
  // Text goes on last, so that no line runs through it.
  const texts: (() => void)[] = [];
  const along = (v: Vec3, out: Vec3, to: number): Vec3 => {
    const now = v[0] * out[0] + v[1] * out[1] + v[2] * out[2];
    return [v[0] + out[0] * (to - now), v[1] + out[1] * (to - now), v[2] + out[2] * (to - now)];
  };
  for (const d of dims) {
    const [a, b] = [frame.project(d.a), frame.project(d.b)];
    const [a0, b0] = [frame.project(along(d.a, d.out, d.base)), frame.project(along(d.b, d.out, d.base))];
    const further = frame.project(along(d.a, d.out, d.base + 10));
    const reach = Math.hypot(further.x - a0.x, further.y - a0.y);
    const span = Math.hypot(b0.x - a0.x, b0.y - a0.y);
    // Seen almost end-on, a dimension says nothing.
    if (reach < 1.5 || span < 5) continue;
    const u = { x: (further.x - a0.x) / reach, y: (further.y - a0.y) / reach };
    const far = 26 + d.row * 25;
    const [p, q] = [{ x: a0.x + u.x * far, y: a0.y + u.y * far }, { x: b0.x + u.x * far, y: b0.y + u.y * far }];
    const strong = active !== null && d.param === active;
    ctx.strokeStyle = ctx.fillStyle = strong ? INK.strong : INK.line;
    ctx.lineWidth = strong ? 1.6 : 0.9;
    ctx.beginPath();
    for (const [from, to] of [[a, p], [b, q]] as const) {
      const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      const [ex, ey] = [(to.x - from.x) / length, (to.y - from.y) / length];
      ctx.moveTo(from.x + ex * 3, from.y + ey * 3);
      ctx.lineTo(to.x + ex * 5, to.y + ey * 5);
    }
    const dir = { x: (q.x - p.x) / span, y: (q.y - p.y) / span };
    const tight = span < 26;
    // Small dimensions get their arrows from outside.
    const tail = tight ? 12 : 0;
    ctx.moveTo(p.x - dir.x * tail, p.y - dir.y * tail);
    ctx.lineTo(q.x + dir.x * tail, q.y + dir.y * tail);
    ctx.stroke();
    for (const [at, sign] of [[p, tight ? -1 : 1], [q, tight ? 1 : -1]] as const) {
      ctx.beginPath();
      ctx.moveTo(at.x, at.y);
      ctx.lineTo(at.x + sign * dir.x * 8 - dir.y * 2.3, at.y + sign * dir.y * 8 + dir.x * 2.3);
      ctx.lineTo(at.x + sign * dir.x * 8 + dir.y * 2.3, at.y + sign * dir.y * 8 - dir.x * 2.3);
      ctx.fill();
    }

    // Text reads from the bottom or from the right.
    let angle = Math.atan2(dir.y, dir.x);
    if (angle > Math.PI / 2 - 0.02 || angle <= -Math.PI / 2 - 0.02) angle += angle > 0 ? -Math.PI : Math.PI;
    const number = showSize(d.value);
    ctx.font = `650 15px ${FONT}`;
    const wide = ctx.measureText(number).width;
    ctx.font = `450 12.5px ${FONT}`;
    const captionWide = ctx.measureText(d.caption).width + 5;
    const total = wide + captionWide;
    let middle = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    if (tight || total > span - 18) {
      // No room between the arrows: past the end that points up or right.
      const end = dir.x - dir.y > 0 ? q : p;
      const s = end === q ? 1 : -1;
      middle = { x: end.x + s * dir.x * (total / 2 + 18), y: end.y + s * dir.y * (total / 2 + 18) };
    }
    texts.push(() => {
    ctx.save();
    ctx.translate(middle.x, middle.y);
    ctx.rotate(angle);
    ctx.fillStyle = INK.paper;
    ctx.fillRect(-total / 2 - 4, -8, total + 8, 16);
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = strong ? INK.strong : INK.text;
    ctx.font = `650 15px ${FONT}`;
    ctx.fillText(number, -total / 2, 1);
    {
      ctx.fillStyle = strong ? INK.strong : INK.soft;
      ctx.font = `450 12.5px ${FONT}`;
      ctx.fillText(d.caption, -total / 2 + wide + 5, 1.5);
    }
    ctx.restore();
    });
    const [w, h] = [Math.abs(Math.cos(angle)) * total + Math.abs(Math.sin(angle)) * 18 + 8, Math.abs(Math.sin(angle)) * total + Math.abs(Math.cos(angle)) * 18 + 8];
    labels.push({ id: d.id, param: d.param, x: middle.x - w / 2, y: middle.y - h / 2, w, h });
  }
  for (const draw of texts) draw();
  return labels;
}

export function drawNote(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, align: CanvasTextAlign = "left"): void {
  ctx.font = `500 12.5px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  const w = ctx.measureText(text).width;
  ctx.fillStyle = INK.paper;
  ctx.fillRect(align === "left" ? x - 3 : x - w - 3, y - 8, w + 6, 16);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y + 0.5);
}

/** Moves number badges that would lie on each other into rows, in their order. */
export function spreadBadges(points: { x: number; y: number }[], gap = 25): { x: number; y: number }[] {
  const out = points.map((p) => ({ ...p }));
  const left = new Set(points.keys());
  while (left.size > 0) {
    const first = Math.min(...left);
    const group = [first];
    left.delete(first);
    for (const i of group) for (const j of left) if (Math.hypot(points[i]!.x - points[j]!.x, points[i]!.y - points[j]!.y) < gap - 2) { group.push(j); left.delete(j); }
    if (group.length === 1) continue;
    group.sort((a, b) => a - b);
    const x = group.reduce((sum, i) => sum + points[i]!.x, 0) / group.length;
    const y = Math.min(...group.map((i) => points[i]!.y));
    for (const [k, i] of group.entries()) out[i] = { x: x + (k - (group.length - 1) / 2) * gap, y };
  }
  return out;
}
