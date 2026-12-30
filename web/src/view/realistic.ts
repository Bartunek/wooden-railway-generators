/**
 * The realistic view. While the camera rests, pictures are averaged, each with another point of the lamp and of the
 * sky: shadows become soft and corners dark, as in a slow renderer, and edges become smooth.
 */
import * as THREE from "three";
import { colorOf, type ShownPiece, type ViewInput } from "./input.ts";
import { linesOf } from "../../../shared/layout.ts";
import { trainOn, type Placement } from "./layout.ts";
import { realMaterial } from "./materials.ts";
import { direction, environment, MOODS, skyLight, type Mood, type MoodName } from "./moods.ts";
import { tableTexture } from "./textures.ts";
import { neighbourObject, vehicleObject } from "./track.ts";

/** Part of the sky's light that reaches every corner; the rest comes from the sampled sky, with shadows. */
const EVEN = 0.3;
THREE.ShaderChunk.lights_fragment_maps = THREE.ShaderChunk.lights_fragment_maps.replace("getIBLIrradiance( geometryNormal )", `${EVEN.toFixed(2)} * getIBLIrradiance( geometryNormal )`);

// The sampled sky (the second directional light) only lights surfaces. Its reflection is already in the picture of the
// room, and as separate points of light it would show as blotches on brass.
{
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const at = chunk.indexOf("DirectionalLight directionalLight;");
  const call = "RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );";
  THREE.ShaderChunk.lights_fragment_begin = chunk.slice(0, at) + chunk.slice(at).replace(call, `
    {
    vec3 mirrored = reflectedLight.directSpecular;
    #ifdef USE_CLEARCOAT
      vec3 mirroredCoat = clearcoatSpecularDirect;
    #endif
    ${call}
    #if UNROLLED_LOOP_INDEX == 1
      reflectedLight.directSpecular = mirrored;
      #ifdef USE_CLEARCOAT
        clearcoatSpecularDirect = mirroredCoat;
      #endif
    #endif
    }`);
}

/** Bought track is a little redder than the default of our own. */
export const BEECH = "#dcb488";

/** Low-discrepancy points: every new sample fills the largest gap. */
export function halton(i: number, base: number): number {
  let f = 1;
  let r = 0;
  for (let n = i; n > 0; n = Math.floor(n / base)) {
    f /= base;
    r += f * (n % base);
  }
  return r;
}

interface Piece {
  model: ShownPiece["model"];
  group: THREE.Group;
  meshes: { mesh: THREE.Mesh; slot: string; color: string }[];
}

export class RealisticScene {
  readonly scene = new THREE.Scene();
  readonly #root = new THREE.Group();
  readonly #pieces = new Map<string, Piece>();
  readonly #key = new THREE.DirectionalLight();
  readonly #sky = new THREE.DirectionalLight();
  readonly #bounce = new THREE.HemisphereLight();
  readonly #floor: THREE.Mesh<THREE.CircleGeometry, THREE.MeshPhysicalMaterial>;
  readonly #rooms: Map<MoodName, { sky: THREE.DataTexture; blurred: THREE.WebGLRenderTarget }>;
  readonly #renderer: THREE.WebGLRenderer;
  #scenery: THREE.Group | null = null;
  #sceneryKey = "";
  mood: MoodName = "studio";
  #middle = new THREE.Vector3();
  #reach = 100;

  /** `twin`: another scene of the same renderer, to share its light with. */
  constructor(renderer: THREE.WebGLRenderer, twin?: RealisticScene) {
    this.#renderer = renderer;
    this.#rooms = twin ? twin.#rooms : new Map();
    this.#root.rotation.x = -Math.PI / 2;
    this.#floor = new THREE.Mesh(new THREE.CircleGeometry(12000, 96), new THREE.MeshPhysicalMaterial());
    this.#floor.rotation.x = -Math.PI / 2;
    this.#floor.receiveShadow = true;
    this.#floor.userData["floor"] = true;
    // The table is not lined up with the track.
    this.#floor.rotation.z = 0.35;
    for (const [light, size] of [[this.#key, 2048], [this.#sky, 1024]] as const) {
      light.castShadow = true;
      light.shadow.mapSize.setScalar(size);
      light.shadow.bias = -0.0004;
      light.shadow.normalBias = 0.12;
      light.shadow.radius = 1.6;
      this.scene.add(light, light.target);
    }
    this.scene.add(this.#root, this.#floor, this.#bounce);
  }

  update(input: ViewInput, layout: Placement): void {
    const seen = new Set<string>();
    for (const [i, v] of input.pieces.entries()) {
      seen.add(v.id);
      let node = this.#pieces.get(v.id);
      if (node?.model !== v.model) {
        if (node) this.#drop(node);
        node = { model: v.model, group: new THREE.Group(), meshes: [] };
        for (const body of v.model.bodies) {
          const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(body.geometry, []);
          mesh.name = body.name;
          mesh.castShadow = mesh.receiveShadow = true;
          node.group.add(mesh);
          node.meshes.push({ mesh, slot: body.part.slot, color: "" });
        }
        this.#pieces.set(v.id, node);
        this.#root.add(node.group);
      }
      const pose = layout.poses[i]!;
      node.group.position.set(pose.x, pose.y, pose.z);
      node.group.rotation.z = pose.angle;
      for (const [k, m] of node.meshes.entries()) {
        const part = v.model.bodies[k]!.part;
        const color = colorOf(v, m.slot);
        m.mesh.visible = !(input.scope === "piece" && input.hidden.has(m.mesh.name));
        if (color === m.color) continue;
        m.color = color;
        m.mesh.material = realMaterial(part.material, color);
      }
    }
    for (const [id, v] of this.#pieces)
      if (!seen.has(id)) {
        this.#drop(v);
        this.#pieces.delete(id);
      }

    const carrier = input.pieces.findIndex((v) => v.index === input.selected && linesOf(v.spec).routes.length > 0);
    const train = input.train && carrier >= 0 ? trainOn(input.pieces[carrier]!.spec, layout.poses[carrier]!) : [];
    const key = JSON.stringify([layout.neighbours, train]);
    if (key !== this.#sceneryKey) {
      this.#sceneryKey = key;
      if (this.#scenery) {
        this.scene.remove(this.#scenery);
        this.#scenery.traverse((o) => o instanceof THREE.Mesh && (o.geometry as THREE.BufferGeometry).dispose());
      }
      this.#scenery = new THREE.Group();
      for (const n of layout.neighbours) this.#scenery.add(neighbourObject(n, realMaterial("wood", BEECH)));
      for (const v of train) this.#scenery.add(vehicleObject(v, (color) => realMaterial("painted", color), realMaterial("plastic", "#1f2224")));
      this.scene.add(this.#scenery);
    }
    this.setMood(input.mood);
    this.#floor.position.y = 0;

    const box = new THREE.Box3().setFromObject(this.#root);
    if (box.isEmpty()) box.set(new THREE.Vector3(-40, 0, -20), new THREE.Vector3(40, 40, 20));
    box.getCenter(this.#middle);
    this.#reach = box.getSize(new THREE.Vector3()).length() / 2 + (input.train || input.neighbours ? 110 : 45);
  }

  setMood(name: MoodName): void {
    this.mood = name;
    const mood = MOODS[name];
    const room = this.#room(name);
    this.scene.environment = room.blurred.texture;
    this.scene.background = new THREE.Color(mood.background);
    const m = this.#floor.material;
    const wood = mood.floor.kind === "wood";
    if (m.userData["mood"] === name) return;
    m.color.set(mood.floor.color);
    m.map = wood ? tableTexture() : null;
    m.roughness = wood ? 0.42 : 0.95;
    m.specularIntensity = wood ? 0.7 : 0.2;
    m.userData["mood"] = name;
    m.needsUpdate = true;
    const uv = this.#floor.geometry.getAttribute("uv");
    const p = this.#floor.geometry.getAttribute("position");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i), p.getY(i));
    uv.needsUpdate = true;
  }

  #room(name: MoodName) {
    let room = this.#rooms.get(name);
    if (!room) {
      const sky = environment(MOODS[name]);
      const pmrem = new THREE.PMREMGenerator(this.#renderer);
      room = { sky, blurred: pmrem.fromEquirectangular(sky) };
      pmrem.dispose();
      this.#rooms.set(name, room);
    }
    return room;
  }
  sky(name: MoodName): THREE.DataTexture {
    return this.#room(name).sky;
  }

  /** Moves the lights to sample number i. Sample 0 is the middle of both, so a moving picture has no noise. */
  light(i: number, distance: number, transparent: boolean): void {
    const mood: Mood = MOODS[this.mood];
    const { key } = mood;
    const main = direction(key.azimuth, key.elevation);
    const side = new THREE.Vector3(0, 1, 0).cross(main).normalize();
    const up = main.clone().cross(side);
    const angle = 2 * Math.PI * halton(i, 2);
    const radius = i === 0 ? 0 : Math.tan((key.spread * Math.PI) / 180) * Math.sqrt(halton(i, 3));
    main.addScaledVector(side, Math.cos(angle) * radius).addScaledVector(up, Math.sin(angle) * radius).normalize();
    this.#aim(this.#key, main);
    this.#key.color.set(key.color);
    this.#key.intensity = key.power;

    // Even points over the upper half of the room, weighted by nothing: the surface does the cosine.
    const y = i === 0 ? 0.92 : 0.06 + 0.94 * halton(i, 5);
    const turn = 2 * Math.PI * halton(i, 7);
    const flat = Math.sqrt(1 - y * y);
    this.#aim(this.#sky, new THREE.Vector3(Math.cos(turn) * flat, y, Math.sin(turn) * flat));
    skyLight(mood, y, this.#sky.color);
    // A light straight above gives more light on level surfaces than the average of all directions.
    this.#sky.intensity = 2 * Math.PI * (1 - EVEN) * (i === 0 ? 0.55 : 1);
    this.#bounce.color.set("#000000");
    this.#bounce.groundColor.set(mood.floor.color);
    this.#bounce.intensity = mood.sky.power * 0.5;
    this.#floor.visible = !transparent;
    this.scene.fog = new THREE.Fog(mood.background, distance + this.#reach * 1.6, distance + this.#reach * 1.6 + 1100);
    this.scene.background = transparent ? null : new THREE.Color(mood.background);
  }

  #aim(light: THREE.DirectionalLight, to: THREE.Vector3): void {
    const r = this.#reach;
    light.target.position.copy(this.#middle);
    light.position.copy(this.#middle).addScaledVector(to, r * 3);
    const c = light.shadow.camera;
    if (c.right !== r || c.far !== r * 6) {
      c.left = c.bottom = -r;
      c.right = c.top = r;
      c.near = 1;
      c.far = r * 6;
      c.updateProjectionMatrix();
    }
    light.target.updateMatrixWorld();
  }

  #drop(v: Piece): void {
    this.#root.remove(v.group);
  }
}

// ---------------------------------------------------------------- averaging

const quadVertex = "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

/** Averages many pictures in floating point, then writes the result with tone mapping. */
export class Accumulator {
  count = 0;
  readonly #frame: THREE.WebGLRenderTarget;
  #sum: THREE.WebGLRenderTarget;
  #next: THREE.WebGLRenderTarget;
  readonly #mix = new THREE.ShaderMaterial({
    vertexShader: quadVertex, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    uniforms: { sum: { value: null }, frame: { value: null }, share: { value: 1 } },
    // Very bright glints would take hundreds of samples to settle.
    fragmentShader: "uniform sampler2D sum, frame; uniform float share; varying vec2 at; void main() { vec4 f = min(texture2D(frame, at), vec4(24.0)); gl_FragColor = share >= 1.0 ? f : mix(texture2D(sum, at), f, share); }",
  });
  readonly #out = new THREE.ShaderMaterial({
    vertexShader: quadVertex, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false, uniforms: { sum: { value: null }, exposure: { value: 1 } },
    // Khronos PBR Neutral, which keeps paint colours true. Written out, so that it also works for hidden pictures.
    fragmentShader: `uniform sampler2D sum; uniform float exposure; varying vec2 at;
      vec3 neutral(vec3 c) {
        float x = min(c.r, min(c.g, c.b));
        c -= x < 0.08 ? x - 6.25 * x * x : 0.04;
        float peak = max(c.r, max(c.g, c.b));
        if (peak < 0.76) return c;
        float to = 1.0 - 0.0576 / (peak - 0.52);
        return mix(vec3(to), c * to / peak, 1.0 / (0.15 * (peak - to) + 1.0));
      }
      void main() {
        vec4 c = texture2D(sum, at);
        float a = clamp(c.a, 0.0, 1.0);
        vec3 rgb = sRGBTransferOETF(vec4(clamp(neutral(a > 0.0 ? c.rgb / c.a * exposure : vec3(0.0)), 0.0, 1.0), 1.0)).rgb;
        rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
        gl_FragColor = vec4(rgb * a, a);
      }`,
  });
  readonly #quad: THREE.Mesh;
  readonly #scene = new THREE.Scene();
  readonly #camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor() {
    const options = { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.FloatType };
    this.#frame = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, samples: 4 });
    this.#sum = new THREE.WebGLRenderTarget(1, 1, options);
    this.#next = new THREE.WebGLRenderTarget(1, 1, options);
    this.#quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.#mix);
    this.#quad.frustumCulled = false;
    this.#scene.add(this.#quad);
  }

  size(width: number, height: number): void {
    if (this.#frame.width === width && this.#frame.height === height) return;
    // The average smooths edges too, so very large pictures can do without the extra memory.
    this.#frame.samples = width * height > 9e6 ? 0 : 4;
    for (const t of [this.#frame, this.#sum, this.#next]) t.setSize(width, height);
    this.count = 0;
  }

  /** Adds one picture. */
  add(renderer: THREE.WebGLRenderer, view: RealisticScene, camera: THREE.PerspectiveCamera, distance: number, transparent: boolean): void {
    const i = this.count;
    const { width, height } = this.#frame;
    view.light(i, distance, transparent);
    camera.setViewOffset(width, height, i === 0 ? 0 : halton(i, 2) - 0.5, i === 0 ? 0 : halton(i, 3) - 0.5, width, height);
    renderer.setRenderTarget(this.#frame);
    renderer.setClearColor(0, 0);
    renderer.clear();
    renderer.render(view.scene, camera);
    camera.clearViewOffset();
    this.#mix.uniforms["frame"]!.value = this.#frame.texture;
    this.#mix.uniforms["sum"]!.value = this.#sum.texture;
    this.#mix.uniforms["share"]!.value = 1 / (i + 1);
    this.#quad.material = this.#mix;
    renderer.setRenderTarget(this.#next);
    renderer.render(this.#scene, this.#camera);
    [this.#sum, this.#next] = [this.#next, this.#sum];
    this.count++;
  }

  show(renderer: THREE.WebGLRenderer, mood: MoodName, target: THREE.WebGLRenderTarget | null = null): void {
    this.#out.uniforms["exposure"]!.value = MOODS[mood].exposure;
    this.#out.uniforms["sum"]!.value = this.#sum.texture;
    this.#quad.material = this.#out;
    renderer.setRenderTarget(target);
    renderer.render(this.#scene, this.#camera);
  }

  dispose(): void {
    for (const t of [this.#frame, this.#sum, this.#next]) t.dispose();
    this.#mix.dispose();
    this.#out.dispose();
  }
}
