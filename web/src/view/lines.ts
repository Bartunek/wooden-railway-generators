/** Crisp lines of a fixed width in pixels, for views without perspective. */
import * as THREE from "three";
import type { Silhouettes } from "../model3d/silhouette.ts";

export interface LineStyle {
  color: THREE.ColorRepresentation;
  /** CSS pixels. */
  width: number;
  /** Dash length in CSS pixels; 0 draws a solid line. */
  dash?: number;
  /** Draw only where the line is behind something. */
  behind?: boolean;
  /** Draw on top of everything. */
  onTop?: boolean;
  outline?: boolean;
}

const vertex = /* glsl */ `
  attribute vec3 from;
  attribute vec3 to;
  #ifndef OUTLINE
    attribute float run;
  #endif
  #ifdef OUTLINE
    attribute vec3 normalA;
    attribute vec3 normalB;
  #endif
  uniform vec2 size;
  uniform float width;
  uniform float pull;
  uniform float scale;
  varying float along;
  varying float across;
  #include <clipping_planes_pars_vertex>
  void main() {
    vec4 a = modelViewMatrix * vec4(from, 1.0);
    vec4 b = modelViewMatrix * vec4(to, 1.0);
    vec4 mvPosition = mix(a, b, position.x);
    #include <clipping_planes_vertex>
    vec4 ca = projectionMatrix * a;
    vec4 cb = projectionMatrix * b;
    vec2 span = (cb.xy - ca.xy) * size * 0.5;
    float len = length(span);
    vec2 dir = len > 0.001 ? span / len : vec2(1.0, 0.0);
    float reach = width * 0.5 + 0.75;
    vec2 offset = vec2(-dir.y, dir.x) * position.y * reach + dir * (position.x * 2.0 - 1.0) * width * 0.35;
    // Dashes are measured on the part, so that they run on over the many short pieces of a round edge.
    #ifdef OUTLINE
      float run = dot(from, vec3(0.61, 0.53, 0.59));
      float back = dot(to - from, vec3(0.61, 0.53, 0.59)) < 0.0 ? -1.0 : 1.0;
    #else
      float back = 1.0;
    #endif
    along = (run + back * position.x * distance(from, to)) * scale;
    across = position.y * reach;
    gl_Position = mix(ca, cb, position.x);
    gl_Position.xy += offset / (size * 0.5);
    gl_Position.z -= pull;
    #ifdef OUTLINE
      float fa = (normalMatrix * normalA).z;
      float fb = (normalMatrix * normalB).z;
      if (fa * fb > 0.0 || abs(fa - fb) < 1e-5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    #endif
  }`;

const fragment = /* glsl */ `
  uniform vec3 color;
  uniform float opacity;
  uniform float width;
  uniform float dash;
  varying float along;
  varying float across;
  #include <clipping_planes_pars_fragment>
  void main() {
    #include <clipping_planes_fragment>
    if (dash > 0.0 && mod(along, dash * 1.7) > dash) discard;
    float edge = clamp(width * 0.5 + 0.5 - abs(across), 0.0, 1.0);
    if (edge <= 0.0) discard;
    gl_FragColor = vec4(color, opacity * edge);
    #include <colorspace_fragment>
  }`;

/** Shared by all lines: the size of the picture in real pixels, and pixels per CSS pixel. */
export const lineFrame = { size: { value: new THREE.Vector2(1, 1) }, /** Pixels per mm. */ scale: { value: 1 }, ratio: 1 };

export class LineMaterial extends THREE.ShaderMaterial {
  readonly style: LineStyle;
  constructor(style: LineStyle) {
    super({
      vertexShader: vertex, fragmentShader: fragment, clipping: true, transparent: true, depthWrite: false,
      depthTest: !style.onTop, depthFunc: style.behind ? THREE.GreaterDepth : THREE.LessEqualDepth,
      ...(style.outline ? { defines: { OUTLINE: "" } } : {}),
      uniforms: { size: lineFrame.size, scale: lineFrame.scale, width: { value: 1 }, dash: { value: 0 }, opacity: { value: 1 }, pull: { value: style.behind ? -2e-5 : 4e-5 }, color: { value: new THREE.Color(style.color) } },
    });
    this.style = style;
    this.scale();
  }
  /** Call when the pixel ratio changes. */
  scale(): void {
    this.uniforms["width"]!.value = this.style.width * lineFrame.ratio;
    this.uniforms["dash"]!.value = (this.style.dash ?? 0) * lineFrame.ratio;
  }
}

const quad = new THREE.PlaneGeometry(1, 2).translate(0.5, 0, 0);

export function lineGeometry(ends: Float32Array, normals?: Silhouettes["normals"]): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  // Own copies: disposing one geometry frees its buffers, also shared ones.
  g.setIndex(quad.getIndex()!.clone());
  g.setAttribute("position", quad.getAttribute("position").clone());
  const pair = (array: Float32Array, a: string, b: string) => {
    const buffer = new THREE.InstancedInterleavedBuffer(array, 6);
    g.setAttribute(a, new THREE.InterleavedBufferAttribute(buffer, 3, 0));
    g.setAttribute(b, new THREE.InterleavedBufferAttribute(buffer, 3, 3));
  };
  pair(ends, "from", "to");
  if (normals) pair(normals, "normalA", "normalB");
  else {
    // Length of the line so far, for the dashes.
    const run = new Float32Array(ends.length / 6);
    for (let i = 1; i < run.length; i++) {
      const o = (i - 1) * 6;
      const joined = ends[o + 3] === ends[o + 6] && ends[o + 4] === ends[o + 7] && ends[o + 5] === ends[o + 8];
      run[i] = joined ? run[i - 1]! + Math.hypot(ends[o + 3]! - ends[o]!, ends[o + 4]! - ends[o + 1]!, ends[o + 5]! - ends[o + 2]!) : 0;
    }
    g.setAttribute("run", new THREE.InstancedBufferAttribute(run, 1));
  }
  g.instanceCount = ends.length / 6;
  return g;
}

export function lineObject(geometry: THREE.InstancedBufferGeometry, material: LineMaterial, order = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  return mesh;
}
