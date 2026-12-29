/** Half profiles of the parts that can be turned. */
import { ClipType, FillRule, booleanOpD } from "clipper2-ts";
import type { PartInfo, Vec3 } from "../../model/index.ts";
import { safeFileName } from "../../shared/spec.ts";
import type { BodyMesh } from "../glb.ts";
import { zip, type ZipEntry } from "../zip.ts";
import { arcOf, area, bounds, GREY, RED, writeDxf, writeSvg, type Layer, type P2, type Path } from "./drawing.ts";
import { hardware, header, SAFETY, text } from "./notes.ts";
import { fineMeshes, nest, section, toPath } from "./outline.ts";
import { breathe, mm, type Exporter } from "./types.ts";

export interface Turned {
  axis: 0 | 1 | 2;
  /** A point on the axis. */
  centre: Vec3;
  /** Share of the surface around the axis that a lathe can make. */
  share: number;
}

const ROUND = 0.02;

/** Finds the axis about which most of a body is round. Normals of a turned surface always point at its axis. */
export function findAxis({ positions, normals, indices }: BodyMesh): Turned | null {
  let best: Turned | null = null;
  for (const axis of [0, 1, 2] as const) {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3] as [number, number];
    // For each facet: its middle and normal seen along the axis, and its area. Faces square to the axis say nothing.
    // All large facets and an even sample of the small ones, which then count for more.
    const facets: { p: P2; n: P2; size: number }[] = [];
    const count = indices.length / 3;
    const step = Math.max(1, Math.floor(count / 5000));
    let total = 0;
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [3 * indices[t]!, 3 * indices[t + 1]!, 3 * indices[t + 2]!];
      const e = [0, 1, 2].map((k) => positions[b + k]! - positions[a + k]!);
      const f = [0, 1, 2].map((k) => positions[c + k]! - positions[a + k]!);
      const size = Math.hypot(e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!) / 2;
      // The corner has an exact normal, the middle only an average.
      const n: P2 = [normals[a + u]!, normals[a + v]!];
      total += size;
      const large = size > 0.05;
      // Multiplying by a prime mixes the order, because neighbours in the list are neighbours on the surface.
      if (!large && ((t / 3) * 7919) % step !== 0) continue;
      if (Math.hypot(...n) > 0.05) facets.push({ p: [positions[a + u]!, positions[a + v]!], n, size: large ? size : size * step });
    }
    const around = facets.reduce((s, f) => s + f.size, 0);
    if (around < 0.1 * total) continue;
    const miss = ({ p, n }: (typeof facets)[number], c: P2) => ((p[0] - c[0]) * n[1] - (p[1] - c[1]) * n[0]) / Math.hypot(...n);
    // Least squares, again and again with less weight for what does not fit.
    let centre: P2 = [0, 0];
    for (let round = 0; round < 25; round++) {
      let [aa, ab, bb, ar, br] = [0, 0, 0, 0, 0];
      for (const f of facets) {
        const w = round === 0 ? f.size : f.size / (Math.abs(miss(f, centre)) + 0.01);
        const [x, y] = [f.n[1], -f.n[0]];
        const r = f.p[0] * x + f.p[1] * y;
        aa += w * x * x; ab += w * x * y; bb += w * y * y; ar += w * x * r; br += w * y * r;
      }
      const d = aa * bb - ab * ab;
      if (Math.abs(d) < 1e-9 * (aa + bb) ** 2) break;
      const before = centre;
      centre = [(ar * bb - br * ab) / d, (br * aa - ar * ab) / d];
      if (Math.hypot(centre[0] - before[0], centre[1] - before[1]) < 1e-5) break;
    }
    const share = facets.filter((f) => Math.abs(miss(f, centre)) < ROUND).reduce((s, f) => s + f.size, 0) / around;
    if (!best || share > best.share) {
      const point: Vec3 = [0, 0, 0];
      point[u] = Math.round(centre[0] * 1e4) / 1e4;
      point[v] = Math.round(centre[1] * 1e4) / 1e4;
      best = { axis, centre: point, share };
    }
  }
  return best;
}

/** The fullest half section through the axis: x along the axis from the left end, y is the radius. */
export function halfProfile(mesh: BodyMesh, { axis, centre }: Turned): { outer: Path[]; holes: Path[]; start: number } {
  const along: Vec3 = [0, 0, 0];
  along[axis] = 1;
  let best: Path[] = [];
  let most = 0;
  for (let i = 0; i < 24; i++) {
    const angle = (i * Math.PI) / 12;
    const out: Vec3 = [0, 0, 0];
    out[(axis + 1) % 3] = Math.cos(angle);
    out[(axis + 2) % 3] = Math.sin(angle);
    const loops = section(mesh, { origin: centre, x: along, y: out }).map((l) => l.map(([x, y]) => ({ x, y })));
    const half = [{ x: -1e3, y: 0 }, { x: 1e3, y: 0 }, { x: 1e3, y: 1e3 }, { x: -1e3, y: 1e3 }];
    const paths = booleanOpD(ClipType.Intersection, loops, [half], FillRule.EvenOdd, 6).map((p) => toPath(p.map(({ x, y }): P2 => [x, y]))).filter((p) => Math.abs(area(p)) > 0.01);
    const { outer, holes } = nest(paths);
    const size = [...outer, ...holes].reduce((s, p) => s + area(p), 0);
    if (size > most * 1.0005) [best, most] = [paths, size];
  }
  const start = bounds(best).min[0];
  const shift = (p: P2): P2 => [p[0] - start, Math.abs(p[1]) < 1e-3 ? 0 : p[1]];
  return { ...nest(best.map((p) => ({ closed: true, segments: p.segments.map((s) => ({ a: shift(s.a), b: shift(s.b), bulge: s.bulge })) }))), start };
}

/** What to turn, from left to right: cylinders, tapers and rounds. Faces square to the axis are left out. */
export function steps(paths: Path[]): { from: number; to: number; text: string }[] {
  return paths.flatMap((p) => p.segments).filter((s) => Math.abs(s.a[0] - s.b[0]) > 0.02 && Math.max(s.a[1], s.b[1]) > 0.02).map((s) => {
    const [l, r] = s.a[0] < s.b[0] ? [s.a, s.b] : [s.b, s.a];
    const arc = arcOf(s);
    // The solid lies left of its outline, so a line that runs to the right has the material above it: a bore.
    const inner = s.b[0] > s.a[0];
    const size = Math.abs(l[1] - r[1]) < 0.005 && !arc ? `diameter ${mm(l[1] + r[1])}` : `diameter ${mm(2 * l[1])} to ${mm(2 * r[1])}${arc ? `, rounded with radius ${mm(arc.radius)}` : ", straight taper"}`;
    return { from: l[0], to: r[0], text: `${inner ? "inside " : "outside"}  ${size}` };
  }).sort((a, b) => a.from - b.from || a.to - b.to);
}

export const cncLathe: Exporter = {
  target: "cnc-lathe", label: "Lathe profiles (DXF and SVG)", category: "cnc", extension: "zip", options: [],
  description: "Half profiles with a centre line for wheels and all other round parts, with a table of diameters.",
  run: async ({ design, signal }) => {
    // Diameters are read off the mesh, so it is finer here.
    const meshes = await fineMeshes(design, signal, 0.0015);
    const files: ZipEntry[] = [];
    const tables: string[][] = [];
    const warnings: string[] = [];
    const parts = design.plan.parts.filter((p: PartInfo) => p.role !== "chassis" && (p.printable || p.role === "axle" || p.role === "wheel"));
    for (const part of parts) {
      await breathe();
      const mesh = meshes.get(part.body)!;
      const turned = findAxis(mesh);
      if (!turned || (turned.share < 0.6 && part.role !== "wheel")) continue;
      if (part.role === "wheel") {
        // Spokes hide the axis from the search, but the bore is known.
        const bore = part.functionalZones.find((z) => z.kind === "wheel-bore");
        if (bore) Object.assign(turned, { axis: bore.axis.findIndex((v) => Math.abs(v) > 0.5), centre: bore.centre.map((v, i) => (Math.abs(bore.axis[i]!) > 0.5 ? 0 : v)) });
      }
      const { outer, holes } = halfProfile(mesh, turned);
      if (!outer.length) continue;
      const paths = [...outer, ...holes];
      const { max } = bounds(outer);
      const layers: Layer[] = [
        { name: "PROFILE", color: RED, paths },
        { name: "CENTRELINE", color: GREY, paths: [{ closed: false, segments: [{ a: [-5, 0], b: [max[0] + 5, 0], bulge: 0 }] }] },
      ];
      const name = safeFileName(part.label, "part");
      const file = files.some((f) => f.name === `${name}.dxf`) ? `${name}-${files.length}` : name;
      files.push({ name: `${file}.dxf`, data: writeDxf(layers) }, { name: `${file}.svg`, data: writeSvg(layers, `${part.label}, half profile`) });
      const spoked = part.role === "wheel" && design.spec.options.wheelStyle === "spoked";
      const rest = spoked ? "Cut the openings between the spokes afterwards: the profile runs through a spoke."
        : turned.share < 0.985 ? `About ${Math.round((1 - turned.share) * 100)} % of the surface is not round (flats, seats, cross holes): make it after turning, from the STEP file or the 2D profiles.` : "";
      if (turned.share < 0.985 && !spoked) warnings.push(`${part.label} is not completely round. The README says what is left to do after turning.`);
      tables.push([`${part.label.toUpperCase()} (${file}.dxf)`, `Make ${part.quantity}. Length ${mm(max[0])} mm, largest diameter ${mm(2 * max[1])} mm.${part.purchased ? " This part can also be bought." : ""}`,
        ...steps(paths).map((s) => `  ${mm(s.from).padStart(7)} to ${mm(s.to).padStart(7)}  ${s.text}`), ...(rest ? [rest] : [])]);
    }
    const notes = text(header(design), ["LATHE PROFILES", "1 drawing unit = 1 mm. X runs along the axis from the left end, Y is the radius. Layer CENTRELINE is the axis.", "The tables list positions along the axis and diameters in mm."], ...tables, hardware(design), SAFETY);
    return { data: zip([...files, { name: "README.txt", data: notes }]), warnings };
  },
};
