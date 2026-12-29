/** The drawing: flat light, crisp lines, sections with hatching, exploded parts and clearance lines. */
import * as THREE from "three";
import type { Vec3 } from "../../../model/types.ts";
import { COMPAT } from "../../../shared/compat.ts";
import { measure } from "../../../shared/hints.ts";
import type { BodyModel } from "../model3d/load.ts";
import { CLEARANCE_ENDS } from "./dims.ts";
import { explodeOffset } from "./explode.ts";
import { colorOf, type ShownVehicle, type ViewInput } from "./input.ts";
import type { Layout } from "./layout.ts";
import { lineGeometry, LineMaterial, lineObject } from "./lines.ts";
import { cutLine } from "./section.ts";
import { endOf, TRACK_BOTTOM, trackProfile } from "./track.ts";

export const PAPER = "#fbfcf9";
const INK = "#22313b";

const fillVertex = /* glsl */ `
  varying vec3 n;
  #include <clipping_planes_pars_vertex>
  void main() {
    n = normalize(normalMatrix * normal);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    #include <clipping_planes_vertex>
    gl_Position = projectionMatrix * mvPosition;
  }`;
const fillFragment = /* glsl */ `
  uniform vec3 color;
  uniform float shade;
  varying vec3 n;
  #include <clipping_planes_pars_fragment>
  void main() {
    #include <clipping_planes_fragment>
    vec3 m = normalize(n) * (gl_FrontFacing ? 1.0 : -1.0);
    float light = 0.7 + 0.22 * m.y + 0.1 * m.x + 0.12 * m.z;
    gl_FragColor = vec4(color * mix(1.0, light, shade), 1.0);
    #include <colorspace_fragment>
  }`;
const hatchFragment = /* glsl */ `
  uniform vec3 color;
  uniform vec3 ink;
  uniform float slant;
  uniform float gap;
  #include <clipping_planes_pars_fragment>
  void main() {
    #include <clipping_planes_fragment>
    float d = abs(mod(gl_FragCoord.x * slant + gl_FragCoord.y, gap) - gap * 0.5);
    gl_FragColor = vec4(mix(ink, color, smoothstep(gap * 0.055, gap * 0.055 + 0.8, d)), 1.0);
    #include <colorspace_fragment>
  }`;

const WORLD: Record<"x" | "y" | "z", THREE.Vector3> = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 0, -1), z: new THREE.Vector3(0, 1, 0) };

const CAP = new THREE.PlaneGeometry(1200, 1200);
const makeFill = () => new THREE.ShaderMaterial({
  vertexShader: fillVertex, fragmentShader: fillFragment, clipping: true, side: THREE.DoubleSide,
  polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2, uniforms: { color: { value: new THREE.Color() }, shade: { value: 1 } },
});
const makeHatch = () => new THREE.ShaderMaterial({
  vertexShader: fillVertex, fragmentShader: hatchFragment, side: THREE.DoubleSide,
  uniforms: { color: { value: new THREE.Color() }, ink: { value: new THREE.Color("#5f707b") }, slant: { value: 1 }, gap: { value: 8 } },
  stencilWrite: true, stencilRef: 0, stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp, stencilZPass: THREE.ReplaceStencilOp,
});

interface Node {
  body: BodyModel;
  group: THREE.Group;
  fill: THREE.ShaderMaterial;
  /** Lines that make up the drawing, by style. */
  edges: THREE.Mesh;
  outline: THREE.Mesh;
  behind: THREE.Mesh[];
  stencil: THREE.Mesh[];
  cap: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  cut: THREE.Mesh;
}
interface Vehicle {
  model: ShownVehicle["model"];
  group: THREE.Group;
  nodes: Node[];
}

export class TechnicalScene {
  readonly scene = new THREE.Scene();
  readonly #root = new THREE.Group();
  readonly #planes: THREE.Plane[] = [];
  readonly #plane = new THREE.Plane();
  readonly #lines = {
    edge: new LineMaterial({ color: INK, width: 1.35 }),
    outline: new LineMaterial({ color: INK, width: 1.5, outline: true }),
    behind: new LineMaterial({ color: "#7d909c", width: 0.9, dash: 4, behind: true }),
    behindOutline: new LineMaterial({ color: "#7d909c", width: 0.9, dash: 4, behind: true, outline: true }),
    cut: new LineMaterial({ color: "#101b22", width: 1.9 }),
    track: new LineMaterial({ color: "#a9793f", width: 1.2 }),
    fine: new LineMaterial({ color: "#3f8258", width: 1.3, dash: 7 }),
    near: new LineMaterial({ color: "#9a6400", width: 1.3, dash: 7 }),
    over: new LineMaterial({ color: "#b3261e", width: 1.8, dash: 7 }),
  };
  readonly #stencilMaterials: THREE.Material[];
  #vehicles = new Map<string, Vehicle>();
  #extras = new THREE.Group();
  /**
   * Materials of models that are gone, for the next ones. Disposing them all would also throw away their shader, and
   * compiling it again for every new model is slow.
   */
  readonly #spareFills: THREE.ShaderMaterial[] = [];
  readonly #spareHatches: THREE.ShaderMaterial[] = [];
  #cutKey = "";

  constructor() {
    this.scene.background = new THREE.Color(PAPER);
    this.#root.rotation.x = -Math.PI / 2;
    this.#root.add(this.#extras);
    this.scene.add(this.#root);
    const base = { depthWrite: false, depthTest: false, colorWrite: false, stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc } as const;
    this.#stencilMaterials = [
      new THREE.MeshBasicMaterial({ ...base, side: THREE.BackSide, stencilFail: THREE.IncrementWrapStencilOp, stencilZFail: THREE.IncrementWrapStencilOp, stencilZPass: THREE.IncrementWrapStencilOp }),
      new THREE.MeshBasicMaterial({ ...base, side: THREE.FrontSide, stencilFail: THREE.DecrementWrapStencilOp, stencilZFail: THREE.DecrementWrapStencilOp, stencilZPass: THREE.DecrementWrapStencilOp }),
    ];
  }

  #make(v: ShownVehicle): Vehicle {
    const group = new THREE.Group();
    const nodes = v.model.bodies.map((body, i): Node => {
      const part = new THREE.Group();
      const fill = this.#spareFills.pop() ?? makeFill();
      const mesh = new THREE.Mesh(body.geometry, fill);
      mesh.renderOrder = 1000;
      const edges = lineObject(lineGeometry(body.edges), this.#lines.edge, 2001);
      const behind = lineObject(edges.geometry as THREE.InstancedBufferGeometry, this.#lines.behind, 2000);
      const outline = lineObject(lineGeometry(body.silhouettes.ends, body.silhouettes.normals), this.#lines.outline, 2001);
      const behindOutline = lineObject(outline.geometry as THREE.InstancedBufferGeometry, this.#lines.behindOutline, 2000);
      const stencil = this.#stencilMaterials.map((m) => {
        const s = new THREE.Mesh(body.geometry, m);
        s.renderOrder = i + 1;
        return s;
      });
      const cap = new THREE.Mesh(CAP, this.#spareHatches.pop() ?? makeHatch());
      cap.material.uniforms["slant"]!.value = i % 2 ? 1 : -1;
      cap.renderOrder = i + 1.5;
      cap.onAfterRender = (renderer) => renderer.clearStencil();
      const cut = lineObject(lineGeometry(new Float32Array(6)), this.#lines.cut, 2002);
      part.add(mesh, edges, behind, behindOutline, outline, ...stencil, cut);
      // The cap lies in the cutting plane, whatever happens to the part.
      this.scene.add(cap);
      group.add(part);
      return { body, group: part, fill, edges, outline, behind: [behind, behindOutline], stencil, cap, cut };
    });
    this.#root.add(group);
    return { model: v.model, group, nodes };
  }

  #drop(v: Vehicle): void {
    this.#root.remove(v.group);
    for (const n of v.nodes) {
      this.scene.remove(n.cap);
      this.#spareFills.push(n.fill);
      this.#spareHatches.push(n.cap.material);
      for (const m of [n.edges, n.outline, n.cut]) m.geometry.dispose();
    }
  }

  update(input: ViewInput, layout: Layout, ratio: number): void {
    const seen = new Set<string>();
    for (const [i, v] of input.vehicles.entries()) {
      seen.add(v.id);
      let node = this.#vehicles.get(v.id);
      if (node?.model !== v.model) {
        if (node) this.#drop(node);
        this.#vehicles.set(v.id, (node = this.#make(v)));
        this.#cutKey = "";
      }
      const pose = layout.vehicles[i]!.pose;
      node.group.position.set(pose.x, pose.y, 0);
      node.group.rotation.z = pose.angle;
      const single = input.scope === "vehicle";
      const p = v.spec.params;
      const top = v.model.box.max.z;
      for (const n of node.nodes) {
        const centre = n.body.box.getCenter(new THREE.Vector3()).toArray() as Vec3;
        const offset = explodeOffset(n.body.part.role, centre, p.deckHeight, top);
        n.group.position.set(...offset).multiplyScalar(single ? input.explode : 0);
        n.group.visible = !(single && input.hidden.has(n.body.name));
        const lit = single && input.highlight.has(n.body.name);
        const paper = input.style !== "shaded";
        const color = new THREE.Color(paper ? PAPER : colorOf(v, n.body.part.slot));
        if (!paper) color.lerp(new THREE.Color("#ffffff"), 0.08);
        if (lit) color.lerp(new THREE.Color("#5aa9dd"), 0.65);
        n.fill.uniforms["color"]!.value = color;
        n.fill.uniforms["shade"]!.value = paper && !lit ? 0 : 1;
        (n.cap.material.uniforms["color"]!.value as THREE.Color).copy(paper ? new THREE.Color("#eef2ef") : color.clone().lerp(new THREE.Color("#ffffff"), 0.45));
        n.cap.material.uniforms["gap"]!.value = 9 * ratio;
        for (const b of n.behind) b.visible = input.style === "hidden";
      }
    }
    for (const [id, v] of this.#vehicles)
      if (!seen.has(id)) {
        this.#drop(v);
        this.#vehicles.delete(id);
      }
    this.#overlay(input, layout);
  }

  /** Takes over the present line weight. */
  weigh(): void {
    for (const m of Object.values(this.#lines)) m.scale();
  }

  /** The cut follows the camera: the half nearest to the viewer is taken away. */
  aim(input: ViewInput, back: THREE.Vector3): void {
    const s = input.scope === "vehicle" ? input.section : null;
    const axis = s ? WORLD[s.axis] : null;
    this.#planes.length = 0;
    if (s && axis) {
      const sign = back.dot(axis) > 0 ? -1 : 1;
      this.#plane.normal.copy(axis).multiplyScalar(sign);
      this.#plane.constant = -sign * s.at;
      this.#planes.push(this.#plane);
    }
    const index = { x: 0, y: 1, z: 2 }[s?.axis ?? "x"] as 0 | 1 | 2;
    const key = s ? `${s.axis}:${s.at}:${input.explode}` : "";
    const moved = key !== this.#cutKey;
    this.#cutKey = key;
    for (const m of [this.#lines.edge, this.#lines.outline, this.#lines.behind, this.#lines.behindOutline, ...this.#stencilMaterials]) m.clippingPlanes = this.#planes;
    for (const v of this.#vehicles.values())
      for (const n of v.nodes) {
        n.fill.clippingPlanes = this.#planes;
        for (const m of n.stencil) m.visible = s !== null;
        const at = s ? s.at - n.group.position.getComponent(index) : 0;
        const hit = s !== null && n.group.visible && n.body.box.min.getComponent(index) < at && n.body.box.max.getComponent(index) > at;
        n.cap.visible = n.cut.visible = hit;
        if (!s || !axis || !hit) continue;
        n.cap.position.copy(axis).multiplyScalar(s.at);
        n.cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
        if (moved) {
          n.cut.geometry.dispose();
          n.cut.geometry = lineGeometry(cutLine(n.body.geometry.getAttribute("position").array, n.body.geometry.getIndex()!.array, index, at));
        }
      }
  }

  #overlay(input: ViewInput, layout: Layout): void {
    for (const child of [...this.#extras.children] as THREE.Mesh[]) {
      child.geometry.dispose();
      this.#extras.remove(child);
    }
    const add = (points: number[], material: LineMaterial) => points.length > 0 && this.#extras.add(lineObject(lineGeometry(new Float32Array(points)), material, 1999));
    const profile = trackProfile();
    if (input.scope === "train") {
      // Plan of the track under the train.
      const lines: number[] = [];
      for (const piece of layout.track) {
        const steps = piece.kind === "curve" ? 24 : 1;
        for (const [y, z] of profile.filter(([, z]) => z > 2.9)) {
          for (let i = 0; i < steps; i++)
            for (const t of [i / steps, (i + 1) / steps]) {
              const end = endOf({ ...piece, length: piece.length * t, angle: piece.angle * t });
              lines.push(end.x - y * Math.sin(end.angle), end.y + y * Math.cos(end.angle), z);
            }
        }
        for (const end of [piece.start, endOf(piece)])
          for (const y of [-20, 20]) lines.push(end.x - y * Math.sin(end.angle), end.y + y * Math.cos(end.angle), 3);
      }
      if (input.track) add(lines, this.#lines.track);
      return;
    }
    if (!input.clearance) return;
    const v = input.vehicles[0];
    if (!v) return;
    const x = measure(v.spec).totalLength / 2 + CLEARANCE_ENDS;
    const loop = (points: [number, number][], closed: boolean): number[] => {
      const out: number[] = [];
      for (const at of [-x, x]) for (let i = 0; i < points.length - (closed ? 0 : 1); i++) { const q = points[(i + 1) % points.length]!; out.push(at, ...points[i]!, at, ...q); }
      for (const p of points) out.push(-x, ...p, x, ...p);
      return out;
    };
    add(loop(profile, true), this.#lines.track);
    const height = measure(v.spec).overallHeight;
    const [safe, bridge, half] = [COMPAT.topAboveGrooveFloor.nominal, COMPAT.bridgeAboveGrooveFloor.nominal, COMPAT.tunnelArchRadius.nominal];
    const wall = v.spec.params.bodyWidth / 2 > half ? this.#lines.over : this.#lines.fine;
    add(loop([[-half, safe], [half, safe]], false), height > safe + 0.001 ? this.#lines.near : this.#lines.fine);
    add(loop([[-half, bridge], [half, bridge]], false), height > bridge ? this.#lines.over : this.#lines.fine);
    for (const y of [-half, half]) add(loop([[y, TRACK_BOTTOM], [y, bridge]], false), wall);
  }

}
