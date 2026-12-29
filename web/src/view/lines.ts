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
  #ifdef OUTLINE
    attribute vec3 normalA;
    attribute vec3 normalB;
  #endif
  uniform vec2 size;
  uniform float width;
  uniform float pull;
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
    along = position.x * len;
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
export const lineFrame = { size: { value: new THREE.Vector2(1, 1) }, ratio: 1 };

export class LineMaterial extends THREE.ShaderMaterial {
  readonly style: LineStyle;
  constructor(style: LineStyle) {
    super({
      vertexShader: vertex, fragmentShader: fragment, clipping: true, transparent: true, depthWrite: false,
      depthTest: !style.onTop, depthFunc: style.behind ? THREE.GreaterDepth : THREE.LessEqualDepth,
      ...(style.outline ? { defines: { OUTLINE: "" } } : {}),
      uniforms: { size: lineFrame.size, width: { value: 1 }, dash: { value: 0 }, opacity: { value: 1 }, pull: { value: style.behind ? -2e-5 : 4e-5 }, color: { value: new THREE.Color(style.color) } },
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
  g.instanceCount = ends.length / 6;
  return g;
}

export function lineObject(geometry: THREE.InstancedBufferGeometry, material: LineMaterial, order = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  return mesh;
}
