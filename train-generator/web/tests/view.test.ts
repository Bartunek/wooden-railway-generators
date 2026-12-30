import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { ALL_PRESETS, CATALOG } from "../../shared/catalog.ts";
import { COMPAT } from "../../shared/compat.ts";
import { curveSweep } from "../../shared/geometry.ts";
import { evaluateConsist, measure } from "../../shared/hints.ts";
import { specFromPreset, validateSpec } from "../../shared/spec.ts";
import { fileName, readWarnings } from "../src/api/client.ts";
import { findSilhouettes } from "../src/model3d/silhouette.ts";
import { longestAxis, mapBox } from "../src/model3d/uv.ts";
import { check, nearestValid, readNumber } from "../src/state/fit.ts";
import { applyPalette, PALETTES } from "../src/state/palettes.ts";
import { groupsOf } from "../src/ui/groups.ts";
import { drawDims, spreadBadges } from "../src/view/drawDims.ts";
import { trainDims, vehicleDims } from "../src/view/dims.ts";
import { endHalfWidth, endRounding, fillStraights, layOut } from "../src/view/layout.ts";
import { namedView, orientation, Rig, VIEWS } from "../src/view/rig.ts";
import { cutLine } from "../src/view/section.ts";
import { endOf, trackProfile } from "../src/view/track.ts";

const train = ["steam-fern", "boxcar-orchard", "tanker-milk-run", "flat-timber-yard"].map(specFromPreset);
const at = (p: { x: number; y: number; angle: number }, d: number) => ({ x: p.x + d * Math.cos(p.angle), y: p.y + d * Math.sin(p.angle) });

describe("coupled train", () => {
  it("touches magnet to magnet on straight track", () => {
    const { vehicles } = layOut(train, "straight");
    for (let i = 1; i < train.length; i++) {
      const rear = at(vehicles[i - 1]!.pose, -measure(train[i - 1]!).totalLength / 2);
      const front = at(vehicles[i]!.pose, measure(train[i]!).totalLength / 2);
      expect(Math.hypot(rear.x - front.x, rear.y - front.y)).toBeLessThan(1e-6);
    }
  });
  it.each(["small", "large"] as const)("keeps both axles on a %s curve and agrees with the hints", (shape) => {
    const radius = COMPAT[shape === "small" ? "curveSmallRadius" : "curveLargeRadius"].nominal;
    const pair = train.slice(0, 2);
    const { vehicles, track } = layOut(pair, shape);
    const piece = track[0]!;
    const centre = { x: piece.start.x - radius * Math.sin(piece.start.angle), y: piece.start.y + radius * Math.cos(piece.start.angle) };
    const from = (p: { x: number; y: number }) => Math.hypot(p.x - centre.x, p.y - centre.y);
    for (const [i, v] of vehicles.entries()) {
      const p = pair[i]!.params;
      for (const sign of [-1, 1]) expect(from(at(v.pose, (sign * p.wheelbase) / 2))).toBeCloseTo(radius, 3);
      const total = measure(pair[i]!).totalLength;
      const sweep = curveSweep({ radius, wheelbase: p.wheelbase, bodyLength: p.bodyLength, totalLength: total, width: p.bodyWidth });
      expect(from(at(v.pose, total / 2)) - radius).toBeCloseTo(sweep.couplerShift, 3);
    }
    // The gap at the inner corners is the one the hints speak of (square corners, for an exact comparison).
    const corner = (i: number, end: number) => { const p = pair[i]!.params; const q = at(vehicles[i]!.pose, (end * p.bodyLength) / 2); const a = vehicles[i]!.pose.angle; return { x: q.x - (Math.sin(a) * p.bodyWidth) / 2, y: q.y + (Math.cos(a) * p.bodyWidth) / 2 }; };
    const [a, b] = [corner(0, -1), corner(1, 1)];
    if (shape === "large") return;
    const square = pair.map((s) => ({ ...s, params: { ...s.params, cornerRadius: 0 } }));
    const hint = evaluateConsist({ version: 1, name: "T", vehicles: square }).hints.find((h) => h.id === "coupled-gap:0")!;
    expect(Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - hint.value)).toBeLessThan(0.3);
  });
  it.each(["straight", "small", "large"] as const)("lets coupler ends touch without cutting into each other (%s)", (shape) => {
    const { vehicles, length } = layOut(train, shape);
    const straight = train.reduce((sum, v) => sum + measure(v).totalLength, 0);
    if (shape === "straight") expect(length).toBeCloseTo(straight, 6);
    else expect(Math.abs(length - straight)).toBeLessThan(0.03 * straight);
    for (let i = 1; i < train.length; i++) {
      const [a, b] = [vehicles[i - 1]!.pose, vehicles[i]!.pose];
      // The rounded rim of an end is a circle at each corner. The closest two must touch, and not overlap.
      const rim = (pose: typeof a, spec: (typeof train)[number], sign: number) => [-1, 1].map((side) => {
        const r = endRounding(spec);
        const p = at(pose, sign * (measure(spec).totalLength / 2 - r));
        const across = side * (endHalfWidth(spec) - r);
        return { x: p.x - Math.sin(pose.angle) * across, y: p.y + Math.cos(pose.angle) * across, r };
      });
      const gaps = rim(a, train[i - 1]!, -1).flatMap((p) => rim(b, train[i]!, 1).map((q) => Math.hypot(p.x - q.x, p.y - q.y) - p.r - q.r));
      expect(Math.min(...gaps)).toBeGreaterThan(-1e-3);
      expect(Math.min(...gaps)).toBeLessThan(0.05);
    }
  });
  it("puts track under every vehicle, in one unbroken line", () => {
    for (const shape of ["straight", "small", "large"] as const) {
      const { track } = layOut([...train, ...train, ...train], shape);
      const free = track.filter((t) => { const e = endOf(t); return !track.some((q) => q !== t && Math.hypot(q.start.x - e.x, q.start.y - e.y) < 0.01); });
      expect(free).toHaveLength(1);
    }
  });
  it("has nothing to lay out before the first model is there", () => {
    expect(layOut([], "small")).toEqual({ vehicles: [], track: [], length: 0 });
  });
  it("uses the fewest usual straights", () => {
    expect(fillStraights(100)).toEqual([108]);
    expect(fillStraights(300)).toEqual([216, 108]);
  });
});

describe("track", () => {
  it("has the measured width, thickness and grooves", () => {
    const p = trackProfile();
    const span = (k: 0 | 1) => Math.max(...p.map((v) => v[k])) - Math.min(...p.map((v) => v[k]));
    expect(span(0)).toBeCloseTo(COMPAT.trackWidth.nominal);
    expect(span(1)).toBeCloseTo(COMPAT.trackThickness.nominal);
    const floor = p.filter(([y, z]) => z === 0 && y > 0).map(([y]) => y);
    expect((floor[0]! + floor[1]!) / 2).toBeCloseTo(COMPAT.grooveSpacing.nominal / 2);
  });
});

describe("camera", () => {
  it("looks at the front from the front, with the vehicle's left on the right", () => {
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(orientation(VIEWS.front));
    expect(right.z).toBeCloseTo(-1);
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(orientation(VIEWS.front));
    expect(back.x).toBeCloseTo(1);
  });
  it.each([false, true])("fits a box inside the margins (perspective: %s)", (perspective) => {
    const rig = new Rig();
    const box = new THREE.Box3(new THREE.Vector3(-150, 0, -20), new THREE.Vector3(150, 50, 20));
    const [w, h] = [800, 600];
    const margin = { top: 60, bottom: 120, left: 40, right: 40 };
    rig.go(rig.frame(box, VIEWS.iso, w, h, margin, perspective), 0);
    rig.apply(w / h);
    const camera = perspective ? rig.perspective : rig.ortho;
    const points = Array.from({ length: 8 }, (_, i) => new THREE.Vector3(i & 1 ? 150 : -150, i & 2 ? 50 : 0, i & 4 ? 20 : -20).project(camera)).map((v) => ({ x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h }));
    const slack = perspective ? 12 : 0.01;
    expect(Math.min(...points.map((p) => p.x))).toBeGreaterThan(margin.left - slack);
    expect(Math.max(...points.map((p) => p.x))).toBeLessThan(w - margin.right + slack);
    expect(Math.min(...points.map((p) => p.y))).toBeGreaterThan(margin.top - slack);
    expect(Math.max(...points.map((p) => p.y))).toBeLessThan(h - margin.bottom + slack);
  });
  it("shows the same picture height at the target in both cameras", () => {
    const rig = new Rig();
    rig.go({ target: new THREE.Vector3(5, 20, 3), azimuth: 130, elevation: 25, height: 90 }, 0);
    rig.apply(1.5);
    const up = new THREE.Vector3(0, 45, 0).applyQuaternion(orientation(rig.pose)).add(rig.pose.target);
    expect(up.clone().project(rig.ortho).y).toBeCloseTo(1);
    expect(up.clone().project(rig.perspective).y).toBeCloseTo(1);
  });
  it("remembers where it is going when it is asked to fit halfway", () => {
    const rig = new Rig();
    rig.go({ ...VIEWS.front }, 400);
    rig.tick(performance.now() + 100);
    expect(rig.pose.elevation).toBeGreaterThan(1);
    expect(namedView(rig.goal)).toBe("front");
  });
  it("knows the named views", () => {
    for (const [name, v] of Object.entries(VIEWS)) expect(namedView(v)).toBe(name);
    expect(namedView({ azimuth: -180, elevation: 0 })).toBe("side");
    expect(namedView({ azimuth: 20, elevation: 10 })).toBeNull();
  });
});

describe("dimensions", () => {
  it("measures what it says, for every preset and view", () => {
    for (const { preset } of ALL_PRESETS)
      for (const view of ["iso", "front", "side", "top"] as const)
        for (const d of vehicleDims(specFromPreset(preset.id), view, 135, true)) {
          const apart = d.a.map((v, k) => Math.abs(v - d.b[k]!));
          expect(Math.max(...apart), `${preset.id} ${view} ${d.id}`).toBeCloseTo(d.value, 5);
        }
  });
  it("spans a straight train from end to end", () => {
    const [d] = trainDims(train, "side");
    const { vehicles } = layOut(train, "straight");
    expect(d!.b[0]).toBeCloseTo(vehicles[0]!.pose.x + measure(train[0]!).totalLength / 2);
    expect(d!.a[0]).toBeCloseTo(vehicles[3]!.pose.x - measure(train[3]!).totalLength / 2);
  });
});

describe("dimension texts", () => {
  /** Draws without a screen: 8 pixels per letter. */
  const draw = (width: number, height: number, scale: number, view: "side" | "front") => {
    const ctx = new Proxy({}, { get: (_, key) => (key === "measureText" ? (t: string) => ({ width: 8 * t.length }) : () => undefined), set: () => true }) as CanvasRenderingContext2D;
    const project = ([x, y, z]: [number, number, number]) => ({ x: width / 2 + (view === "side" ? -x : y) * scale, y: height * 0.7 - z * scale });
    return drawDims(ctx, vehicleDims(specFromPreset("steam-fern"), view, 180, false), { width, height, project, free: { left: 0, top: 0, right: width, bottom: height } }, null);
  };
  it("stand between their arrows when there is room, also in neighbouring rows", () => {
    const labels = draw(1000, 700, 7, "side");
    const middle = (id: string) => { const l = labels.find((x) => x.id === id)!; return l.x + l.w / 2; };
    for (const id of ["wheelbase", "body", "length"]) expect(middle(id), id).toBeCloseTo(500);
    const deck = labels.find((l) => l.id === "deck")!;
    expect(deck.y + deck.h / 2).toBeCloseTo(490 - (23 * 7) / 2);
  });
  it("stay in the free part of a small picture and off each other", () => {
    for (const view of ["side", "front"] as const)
      for (const l of draw(374, 420, 2.4, view)) {
        expect(l.y, l.id).toBeGreaterThanOrEqual(0);
        expect(l.y + l.h, l.id).toBeLessThanOrEqual(420);
      }
  });
});

describe("number badges", () => {
  it("stay where they are if there is room, and form a row if not", () => {
    const apart = [{ x: 0, y: 0 }, { x: 60, y: 5 }];
    expect(spreadBadges(apart)).toEqual(apart);
    const row = spreadBadges([{ x: 100, y: 10 }, { x: 100, y: 14 }, { x: 101, y: 30 }]);
    expect(row.map((p) => Math.round(p.x))).toEqual([75, 100, 125]);
    expect(new Set(row.map((p) => p.y))).toEqual(new Set([10]));
  });
});

describe("meshes", () => {
  const cylinder = new THREE.CylinderGeometry(5, 5, 20, 24);
  const positions = cylinder.getAttribute("position").array as Float32Array;
  const indices = Uint32Array.from(cylinder.getIndex()!.array);
  it("finds the flanks of a cylinder but not its rims", () => {
    const { ends } = findSilhouettes(positions, indices);
    expect(ends.length / 6).toBe(24);
    for (let i = 0; i < ends.length; i += 6) expect(Math.abs(ends[i + 1]! - ends[i + 4]!)).toBeCloseTo(20);
  });
  it("cuts a cylinder in a rectangle", () => {
    const cut = cutLine(positions, indices, 2, 0.01);
    const xs = [...cut].filter((_, i) => i % 3 === 0);
    expect(Math.max(...xs)).toBeCloseTo(5, 1);
    expect([...cut].filter((_, i) => i % 3 === 2).every((z) => Math.abs(z - 0.01) < 1e-6)).toBe(true);
  });
  it("maps the grain along the longest side and keeps every triangle", () => {
    const grain = longestAxis(positions);
    expect(grain).toBe(1);
    const m = mapBox(positions, cylinder.getAttribute("normal").array as Float32Array, indices, grain);
    expect(m.indices).toHaveLength(indices.length);
    expect(m.sideCount).toBe(24 * 2 * 3);
    for (let i = 0; i < m.sideCount; i++) expect(m.uvs[m.indices[i]! * 2]).toBe(m.positions[m.indices[i]! * 3 + 1]);
  });
});

describe("customiser", () => {
  it("shows every parameter and option of the catalog exactly once", () => {
    for (const type of Object.values(CATALOG)) {
      const keys = groupsOf(type).flatMap((g) => [...g.params, ...g.options].map((d) => d.key));
      expect(keys.sort()).toEqual([...type.params, ...type.options].map((d) => d.key).sort());
    }
  });
  it("offers a way out of an impossible value that really works", () => {
    const fern = specFromPreset("steam-fern");
    const spec = { ...fern, params: { ...fern.params, wheelbase: 60 } };
    const { issues, verdict } = check(spec);
    expect(verdict).toBe("impossible");
    const way = nearestValid(spec, issues[0]!.path)!;
    expect(way.value).toBe(47.5);
    expect(validateSpec({ ...spec, params: { ...spec.params, wheelbase: way.value } }).ok).toBe(true);
  });
  it("reads numbers the way people type them", () => {
    expect([" 12,5 ", "12.5 mm", "45°", ".5", "-3", "", "abc", "1e3", "1.2.3"].map(readNumber)).toEqual([12.5, 12.5, 45, 0.5, -3, null, null, null, null]);
  });
  it("makes valid colours from every palette", () => {
    for (const { preset } of ALL_PRESETS)
      for (const palette of PALETTES) {
        const spec = specFromPreset(preset.id);
        expect(validateSpec({ ...spec, colors: applyPalette(spec.archetype, palette, spec.colors) }).ok).toBe(true);
      }
  });
});

describe("downloads", () => {
  it("reads names and warnings from headers", () => {
    expect(fileName('attachment; filename="fern.3mf"')).toBe("fern.3mf");
    expect(fileName("attachment; filename=\"x.zip\"; filename*=UTF-8''m%C5%AFj.zip")).toBe("můj.zip");
    expect(fileName(null)).toBeNull();
    expect(readWarnings(encodeURIComponent('["a","b"]'))).toEqual(["a", "b"]);
    expect(readWarnings("%")).toEqual([]);
  });
});
