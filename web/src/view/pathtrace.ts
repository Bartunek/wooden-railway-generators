/** A slow, very soft still picture of the present realistic view. Loaded only when asked for. */
import * as THREE from "three";
import { WebGLPathTracer } from "three-gpu-pathtracer";
import { MOODS } from "./moods.ts";
import type { Viewer } from "./Viewer.ts";

export interface TraceOptions {
  width: number;
  height: number;
  transparent: boolean;
  samples: number;
}

/** The tracer mixes up materials when a mesh has several, so every group becomes a mesh of its own. */
function plain(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>): THREE.Mesh[] {
  const { geometry, material } = mesh;
  const index = geometry.getIndex()?.array ?? Uint32Array.from({ length: geometry.getAttribute("position").count }, (_, i) => i);
  const list = Array.isArray(material) ? material : [material];
  const pieces = list.length > 1 && list[0] !== list[1] ? geometry.groups.map((g) => ({ from: g.start, to: g.start + g.count, material: list[g.materialIndex ?? 0]! })) : [{ from: 0, to: index.length, material: list[0]! }];
  return pieces.filter((p) => p.to > p.from).map((p) => {
    const g = new THREE.BufferGeometry();
    for (const name of ["position", "normal", "uv"]) if (geometry.hasAttribute(name)) g.setAttribute(name, geometry.getAttribute(name));
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(index.slice(p.from, p.to)), 1));
    const out = new THREE.Mesh(g, p.material);
    out.applyMatrix4(mesh.matrixWorld);
    return out;
  });
}

export async function tracePicture(viewer: Viewer, o: TraceOptions, host: HTMLElement, onProgress: (samples: number) => void, signal: AbortSignal, stop: () => boolean): Promise<Blob> {
  const { realistic, rig, input } = viewer;
  const mood = MOODS[input!.mood];
  const renderer = new THREE.WebGLRenderer({ alpha: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  renderer.setSize(o.width, o.height, false);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = mood.exposure;
  host.append(renderer.domElement);
  const tracer = new WebGLPathTracer(renderer);
  try {
    const scene = new THREE.Scene();
    realistic.scene.updateMatrixWorld(true);
    realistic.scene.traverseVisible((x) => {
      if (x instanceof THREE.Mesh && !(o.transparent && x.userData["floor"])) for (const part of plain(x)) scene.add(part);
    });
    scene.updateMatrixWorld(true);
    scene.environment = realistic.sky(input!.mood);
    scene.background = o.transparent ? null : new THREE.Color(mood.background);
    rig.apply(o.width / o.height);
    const camera = rig.perspective.clone();
    // Large pictures in tiles, so that the computer stays usable.
    const tiles = Math.max(1, Math.ceil(Math.sqrt((o.width * o.height) / 700_000)));
    tracer.tiles.set(tiles, tiles);
    tracer.bounces = 5;
    tracer.filterGlossyFactor = 0.6;
    tracer.renderDelay = 0;
    tracer.fadeDuration = 0;
    tracer.minSamples = 1;
    tracer.rasterizeScene = false;
    tracer.dynamicLowRes = false;
    tracer.setScene(scene, camera);
    while (tracer.samples < o.samples && !(stop() && tracer.samples >= 1)) {
      tracer.renderSample();
      onProgress(tracer.samples);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      signal.throwIfAborted();
      if (renderer.getContext().isContextLost()) throw new Error("The graphics card gave up. Try a smaller picture.");
    }
    return await new Promise<Blob>((resolve, reject) => renderer.domElement.toBlob((b) => (b ? resolve(b) : reject(new Error("The picture is too large for this computer."))), "image/png"));
  } finally {
    tracer.dispose();
    renderer.domElement.remove();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
