/** Bought track at open ends and a toy train: scenery only, drawn from the measured sizes in shared/compat.ts. World space, Y up, mm. */
import * as THREE from "three";
import { COMPAT } from "../../../shared/compat.ts";
import { TRACK_PARAMS } from "../../../shared/catalog.ts";
import type { Neighbour, Pose, Vehicle } from "./layout.ts";

const c = COMPAT;
const TOP = c.trackThickness.nominal;

/** Cross-section as [sideways to the left, up from the table], counter-clockwise seen from the front. */
export function trackProfile(): [number, number][] {
  const w = c.trackWidth.nominal / 2;
  const [g, s, r, d] = [c.grooveWidth.nominal / 2, c.grooveSpacing.nominal / 2, 0.8, c.grooveDepth.nominal];
  const left: [number, number][] = [[w - r, 0], [w, r], [w, TOP - r], [w - r, TOP], [s + g + 0.4, TOP], [s + g, TOP - 0.4], [s + g, TOP - d], [s - g, TOP - d], [s - g, TOP - 0.4], [s - g - 0.4, TOP]];
  return [...left, ...left.toReversed().map(([y, z]): [number, number] => [-y, z])];
}

/** Puts a mesh drawn along +X, Z up, at a place on the table. */
function put(object: THREE.Object3D, pose: Pose, lift = 0): THREE.Group {
  const outer = new THREE.Group();
  outer.rotation.x = -Math.PI / 2;
  const inner = new THREE.Group();
  inner.position.set(pose.x, pose.y, pose.z + lift);
  inner.rotation.z = pose.angle;
  inner.add(object);
  outer.add(inner);
  return outer;
}

/** The outline of a peg or a socket, out from the end face along +X. */
function knob(diameter: number, neck: number, reach: number): THREE.Shape {
  const shoulder = Math.sqrt(diameter ** 2 - neck ** 2) / 2;
  const open = Math.atan2(neck / 2, shoulder);
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, -neck / 2);
  shape.absarc(reach, 0, diameter / 2, open - Math.PI, Math.PI - open, false);
  shape.lineTo(-0.5, neck / 2);
  return shape;
}

/** A straight of bought track, a hair lower than ours so that the two tops do not flicker. */
export function neighbourObject(n: Neighbour, materials: THREE.Material[]): THREE.Group {
  const group = new THREE.Group();
  const mesh = (g: THREE.BufferGeometry) => {
    const m = new THREE.Mesh(g, [materials[1]!, materials[0]!]);
    m.castShadow = m.receiveShadow = true;
    return m;
  };
  // Drawn across, then turned so that it runs along +X.
  const shape = new THREE.Shape(trackProfile().map(([y, z]) => new THREE.Vector2(y, z)));
  const body = new THREE.ExtrudeGeometry(shape, { depth: n.length - 0.3, bevelEnabled: false });
  body.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
  body.translate(0.3, 0, 0);
  group.add(mesh(body));
  if (n.join === "peg") {
    const peg = new THREE.ExtrudeGeometry(knob(TRACK_PARAMS.pegDiameter.default, TRACK_PARAMS.pegNeck.default, TRACK_PARAMS.pegReach.default), { depth: TOP, bevelEnabled: false, curveSegments: 24 });
    // It points back into our piece.
    peg.rotateZ(Math.PI);
    const m = new THREE.Mesh(peg, [materials[0]!, materials[1]!]);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
  return put(group, n.start, -0.06);
}

/** A plain toy vehicle for scale: 34 wide, 49 above the groove floor, on wheels of 20.4. */
export function vehicleObject(v: Vehicle, paint: (color: string) => THREE.Material[], wheel: THREE.Material[]): THREE.Group {
  const group = new THREE.Group();
  const loco = v.kind === "loco";
  const add = (g: THREE.BufferGeometry, m: THREE.Material[] | THREE.Material) => {
    // Both kinds of material look the same here, and a cylinder has more groups than that.
    const mesh = new THREE.Mesh(g, Array.isArray(m) ? m[0] : m);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  };
  const block = (x: number, z: number, l: number, w: number, h: number, r: number, color: string) => {
    const s = new THREE.Shape();
    const [a, b] = [l / 2, w / 2];
    s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.quadraticCurveTo(a, -b, a, -b + r); s.lineTo(a, b - r); s.quadraticCurveTo(a, b, a - r, b); s.lineTo(-a + r, b); s.quadraticCurveTo(-a, b, -a, b - r); s.lineTo(-a, -b + r); s.quadraticCurveTo(-a, -b, -a + r, -b);
    add(new THREE.ExtrudeGeometry(s, { depth: h - 1.6, bevelSize: 0.8, bevelThickness: 0.8, bevelOffset: -0.8, bevelSegments: 3, curveSegments: 6 }).translate(x, 0, z + 0.8), paint(color)[0]!);
  };
  const base = loco ? 40 : 34;
  const r = c.wheelDiameter.nominal / 2;
  block(0, 5.5, loco ? 70 : 66, 19, 15, 2, "#2f3437");
  block(0, 20.4, loco ? 72 : 70, 34, 3.4, 4, "#2f3437");
  if (loco) {
    const boiler = new THREE.CylinderGeometry(10.5, 10.5, 42, 40).rotateZ(Math.PI / 2).translate(13, 0, 33.5);
    add(boiler, paint("#2f7d5b"));
    add(new THREE.CylinderGeometry(5.4, 3.8, 11, 28).rotateX(Math.PI / 2).translate(25, 0, 45.5), paint("#e8a72c"));
    block(-20, 23.5, 27, 31, 21, 3, "#2f7d5b");
    block(-20, 44.5, 32, 36, 4.5, 3, "#c8372d");
  } else {
    block(0, 23.8, 64, 31, 16, 3, "#c8372d");
  }
  for (const x of [-base / 2, base / 2]) for (const side of [-1, 1]) add(new THREE.CylinderGeometry(r, r, c.wheelTreadWidth.nominal, 40).translate(x, (side * c.wheelGauge.nominal) / 2, r), wheel);
  for (const end of [-1, 1]) add(new THREE.CylinderGeometry(6, 6, 9, 28).rotateZ(Math.PI / 2).translate(end * 39, 0, 13), wheel);
  const tilted = new THREE.Group();
  tilted.rotation.y = -v.pitch;
  tilted.add(group);
  return put(tilted, v.pose, TOP - c.grooveDepth.nominal);
}
