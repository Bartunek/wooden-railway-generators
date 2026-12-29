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
    for (const child of realistic.scene.children)
      if (!(child instanceof THREE.Light) && child.type !== "Object3D" && !(o.transparent && child.userData["floor"])) scene.add(child.clone());
    // Hidden parts would still be traced.
    const gone: THREE.Object3D[] = [];
    scene.traverse((x) => !x.visible && gone.push(x));
    for (const x of gone) x.removeFromParent();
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
  }
}
