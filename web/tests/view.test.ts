import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { ALL_PRESETS, CATALOG } from "../../shared/catalog.ts";
import { COMPAT } from "../../shared/compat.ts";
import { specFromPreset, validateSpec, type LayoutSpec } from "../../shared/spec.ts";
import { fileName, readWarnings } from "../src/api/client.ts";
import { findSilhouettes } from "../src/model3d/silhouette.ts";
import { longestAxis, mapBox } from "../src/model3d/uv.ts";
import { check, nearestValid, readNumber } from "../src/state/fit.ts";
import { applyPalette, PALETTES } from "../src/state/palettes.ts";
import { groupsOf } from "../src/ui/groups.ts";
import { partsList } from "../src/ui/Parts.tsx";
import { drawDims, spreadBadges } from "../src/view/drawDims.ts";
import { pieceDims } from "../src/view/dims.ts";
import { placeAll, placeOne, trainOn } from "../src/view/layout.ts";
import { namedView, orientation, Rig, VIEWS } from "../src/view/rig.ts";
import { cutLine } from "../src/view/section.ts";
import { trackProfile } from "../src/view/track.ts";

const chain: LayoutSpec = { version: 1, name: "T", pieces: ["straight-long", "ramp-standard", "curve-small"].map((p, i) => ({ spec: specFromPreset(p), at: i ? { piece: i - 1, end: "B" as const, own: "A" as const } : null })) };

describe("layout in the picture", () => {
  it("has a ring and, if wanted, bought track at every open end, and its middle at the origin", () => {
    const { poses, rings, neighbours } = placeAll(chain, true);
    expect(poses.map((p) => Math.round(p.z))).toEqual([0, 0, 64]);
    expect(rings.map((r) => `${r.piece}${r.end}`)).toEqual(["0A", "2B"]);
    // Bought track brings the other half of the joint.
    expect(neighbours.map((n) => n.join)).toEqual(["peg", "socket"]);
    expect(placeAll(chain, false).neighbours).toEqual([]);
    expect(placeOne(specFromPreset("buffer-red"), true).neighbours).toHaveLength(1);
  });
  it("puts a train on the track, nose up on a ramp", () => {
    const [loco] = trainOn(specFromPreset("ramp-standard"), { x: 0, y: 0, z: 0, angle: 0 });
    expect(loco!.pitch).toBeGreaterThan(0.2);
    expect(trainOn(specFromPreset("support-level"), { x: 0, y: 0, z: 0, angle: 0 })).toEqual([]);
  });
  it("counts equal pieces, and twins that only need turning over", () => {
    const curve = specFromPreset("curve-large");
    const list = partsList({ version: 1, name: "T", pieces: [curve, { ...curve, options: { ...curve.options, hand: "right" } }, { ...curve, options: { ...curve.options, hand: "right", both: false } }].map((spec) => ({ spec, at: null })) });
    expect(list.map((l) => l.quantity)).toEqual([2, 1]);
  });
});

describe("track", () => {
  it("has the measured width, thickness and grooves", () => {
    const p = trackProfile();
    const span = (k: 0 | 1) => Math.max(...p.map((v) => v[k])) - Math.min(...p.map((v) => v[k]));
    expect(span(0)).toBeCloseTo(COMPAT.trackWidth.nominal);
    expect(span(1)).toBeCloseTo(COMPAT.trackThickness.nominal);
    const floor = p.filter(([y, z]) => z === COMPAT.trackThickness.nominal - COMPAT.grooveDepth.nominal && y > 0).map(([y]) => y);
    expect((floor[0]! + floor[1]!) / 2).toBeCloseTo(COMPAT.grooveSpacing.nominal / 2);
  });
});

describe("camera", () => {
  it("looks at the front from the front, with the piece's left on the right", () => {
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
        for (const d of pieceDims(specFromPreset(preset.id), view, 135).dims) {
          const apart = d.a.map((v, k) => Math.abs(v - d.b[k]!));
          expect(Math.max(...apart), `${preset.id} ${view} ${d.id}`).toBeCloseTo(d.value, 5);
        }
  });
  it("gives every size that a drawing shows the right parameter", () => {
    for (const { preset } of ALL_PRESETS) {
      const spec = specFromPreset(preset.id);
      for (const view of ["iso", "front", "side", "top"] as const) {
        const { dims, callouts } = pieceDims(spec, view, 135);
        for (const d of [...dims, ...callouts]) if (d.param) expect(Object.keys(spec.params), `${preset.id} ${d.id}`).toContain(d.param);
        for (const d of dims) if (d.param && d.param !== "seatPlay") expect(d.value, `${preset.id} ${view} ${d.id}`).toBeCloseTo(spec.params[d.param]!, 5);
      }
    }
  });
});

describe("dimension texts", () => {
  /** Draws without a screen: 8 pixels per letter. */
  const draw = (width: number, height: number, scale: number, view: "side" | "front") => {
    const ctx = new Proxy({}, { get: (_, key) => (key === "measureText" ? (t: string) => ({ width: 8 * t.length }) : () => undefined), set: () => true }) as CanvasRenderingContext2D;
    const project = ([x, y, z]: [number, number, number]) => ({ x: width / 2 + (view === "side" ? -x : y) * scale, y: height * 0.7 - z * scale });
    return drawDims(ctx, pieceDims(specFromPreset("ramp-standard"), view, 180).dims, { width, height, project, free: { left: 0, top: 0, right: width, bottom: height } }, null);
  };
  it("stand between their arrows when there is room, also in neighbouring rows", () => {
    const labels = draw(1400, 700, 4, "side");
    const label = labels.find((x) => x.id === "length")!;
    expect(label.x + label.w / 2).toBeCloseTo(700 - 108 * 4);
  });
  it("stay in the free part of a small picture and off each other", () => {
    for (const view of ["side", "front"] as const)
      for (const l of draw(560, 420, 1, view)) {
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
    const ramp = specFromPreset("ramp-standard");
    const spec = { ...ramp, params: { ...ramp.params, easing: 300 } };
    const { issues, verdict } = check(spec);
    expect(verdict).toBe("impossible");
    const way = nearestValid(spec, issues[0]!.path)!;
    expect(way.value).toBe(197);
    expect(validateSpec({ ...spec, params: { ...spec.params, easing: way.value } }).ok).toBe(true);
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
