/** Three light moods. Each is one function of direction: the same light for reflections, soft shadows and path tracing. */
import * as THREE from "three";

export type MoodName = "studio" | "morning" | "lamp";

interface Panel {
  /** Degrees: 0 is towards the viewer of the side view, 90 towards the front of the layout. */
  azimuth: number;
  elevation: number;
  width: number;
  height: number;
  color: string;
  power: number;
}

export interface Mood {
  label: string;
  note: string;
  background: string;
  floor: { kind: "paper" | "wood"; color: string };
  exposure: number;
  sky: { top: string; horizon: string; floor: string; power: number };
  panels: Panel[];
  /** The main light, which is also a panel: it casts the clear shadow. `spread` is its half width in degrees. */
  key: { azimuth: number; elevation: number; spread: number; color: string; power: number };
}

export const MOODS: Record<MoodName, Mood> = {
  studio: {
    label: "Studio", note: "Even light on a plain backdrop", background: "#cfd6d0", floor: { kind: "paper", color: "#c3cbc5" }, exposure: 0.92,
    sky: { top: "#ffffff", horizon: "#dfe6ea", floor: "#b9bdb6", power: 0.66 },
    panels: [
      { azimuth: 132, elevation: 58, width: 46, height: 30, color: "#fff8ee", power: 7 },
      { azimuth: -60, elevation: 24, width: 16, height: 60, color: "#eaf3ff", power: 5 },
      { azimuth: -140, elevation: 16, width: 50, height: 34, color: "#ffffff", power: 1.3 },
    ],
    key: { azimuth: 132, elevation: 58, spread: 11, color: "#fff6ea", power: 2.6 },
  },
  morning: {
    label: "Morning table", note: "Low sun through a window onto oak", background: "#e6ddcb", floor: { kind: "wood", color: "#d2b084" }, exposure: 0.9,
    sky: { top: "#dbe8f6", horizon: "#f1e6d3", floor: "#a98f6d", power: 0.72 },
    panels: [
      { azimuth: 76, elevation: 27, width: 15, height: 20, color: "#ffdfae", power: 16 },
      { azimuth: 108, elevation: 27, width: 13, height: 20, color: "#ffdfae", power: 16 },
      { azimuth: -110, elevation: 30, width: 60, height: 40, color: "#cfe0f5", power: 1 },
    ],
    key: { azimuth: 92, elevation: 29, spread: 3.2, color: "#ffe0b5", power: 3.6 },
  },
  lamp: {
    label: "Evening lamp", note: "A warm lamp in a dark room", background: "#23302f", floor: { kind: "wood", color: "#6e5340" }, exposure: 1.15,
    sky: { top: "#46606b", horizon: "#2b3a40", floor: "#2a201a", power: 0.95 },
    panels: [
      { azimuth: 150, elevation: 64, width: 26, height: 26, color: "#ffd0a0", power: 15 },
      { azimuth: -40, elevation: 20, width: 26, height: 34, color: "#7fa9c9", power: 2.6 },
    ],
    key: { azimuth: 150, elevation: 62, spread: 6, color: "#ffd2a6", power: 3.3 },
  },
};

const RAD = Math.PI / 180;
export const direction = (azimuth: number, elevation: number): THREE.Vector3 =>
  new THREE.Vector3(Math.sin(azimuth * RAD) * Math.cos(elevation * RAD), Math.sin(elevation * RAD), Math.cos(azimuth * RAD) * Math.cos(elevation * RAD));

const smooth = (low: number, high: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

/** Light from the plain sky, without the panels. `y` is the sine of the elevation. */
export function skyLight(mood: Mood, y: number, out: THREE.Color): THREE.Color {
  const { top, horizon, floor, power } = mood.sky;
  if (y >= 0) out.set(horizon).lerp(new THREE.Color(top), smooth(0, 0.8, y));
  else out.set(horizon).lerp(new THREE.Color(floor), smooth(0, 0.12, -y));
  return out.multiplyScalar(power);
}

/** The whole room as a picture for reflections. */
export function environment(mood: Mood): THREE.DataTexture {
  const [w, h] = [512, 256];
  const data = new Float32Array(w * h * 4);
  const panels = mood.panels.map((p) => ({ ...p, rgb: new THREE.Color(p.color).multiplyScalar(p.power) }));
  const color = new THREE.Color();
  for (let row = 0; row < h; row++) {
    const elevation = ((row + 0.5) / h) * 180 - 90;
    const sky = skyLight(mood, Math.sin(elevation * RAD), color).clone();
    for (let col = 0; col < w; col++) {
      // three.js reads u = atan2(z, x) / 2 pi + 0.5; our azimuth is measured from +z towards +x.
      const azimuth = 90 - (((col + 0.5) / w) * 360 - 180);
      color.copy(sky);
      for (const p of panels) {
        const da = Math.abs(((((azimuth - p.azimuth + 180) % 360) + 360) % 360) - 180) * Math.cos(p.elevation * RAD);
        const de = Math.abs(elevation - p.elevation);
        const k = (1 - smooth(p.width / 2 - 10, p.width / 2 + 10, da)) * (1 - smooth(p.height / 2 - 10, p.height / 2 + 10, de));
        if (k > 0) color.lerp(p.rgb, k);
      }
      data.set([color.r, color.g, color.b, 1], (row * w + col) * 4);
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
