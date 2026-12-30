/**
 * One camera pose for both views: a target, two angles and the height of the picture at the target in mm. The
 * technical view uses it without perspective and the realistic view with it, so switching keeps the picture.
 */
import * as THREE from "three";

export interface CameraPose {
  target: THREE.Vector3;
  /** Degrees around the vertical. 90 looks at the front of the layout, 180 at its left side with the front on the left. */
  azimuth: number;
  /** Degrees above the horizon. */
  elevation: number;
  height: number;
}

export interface Margin {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type ViewName = "iso" | "front" | "side" | "top";
export const VIEWS: Record<ViewName, { azimuth: number; elevation: number }> = {
  iso: { azimuth: 135, elevation: 35.264 },
  front: { azimuth: 90, elevation: 0 },
  side: { azimuth: 180, elevation: 0 },
  top: { azimuth: 180, elevation: 90 },
};

export const FOV = 24;
const RAD = Math.PI / 180;

export const wrap = (deg: number): number => ((((deg + 180) % 360) + 360) % 360) - 180;

/** Which of the straight-on views this is, if any. */
export function namedView(p: Pick<CameraPose, "azimuth" | "elevation">): ViewName | null {
  const found = (Object.entries(VIEWS) as [ViewName, { azimuth: number; elevation: number }][]).find(([, v]) => Math.abs(wrap(p.azimuth - v.azimuth)) < 0.5 && Math.abs(p.elevation - v.elevation) < 0.5);
  return found?.[0] ?? null;
}

export const orientation = (p: Pick<CameraPose, "azimuth" | "elevation">): THREE.Quaternion => new THREE.Quaternion().setFromEuler(new THREE.Euler(-p.elevation * RAD, p.azimuth * RAD, 0, "YXZ"));

/** The rectangle a box covers in a picture of this size, in pixels. */
export function projected(box: THREE.Box3, pose: CameraPose, width: number, height: number, perspective: boolean): Margin {
  const rig = new Rig();
  rig.go(pose, 0);
  rig.reach = 1e4;
  rig.apply(width / height);
  const camera = perspective ? rig.perspective : rig.ortho;
  const out = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (let i = 0; i < 8; i++) {
    const v = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
    // Behind the camera is certainly not in the picture.
    if (perspective && v.clone().applyMatrix4(camera.matrixWorldInverse).z > -1) return { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
    v.project(camera);
    const [x, y] = [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height];
    out.left = Math.min(out.left, x);
    out.right = Math.max(out.right, x);
    out.top = Math.min(out.top, y);
    out.bottom = Math.max(out.bottom, y);
  }
  return out;
}

export class Rig {
  pose: CameraPose = { target: new THREE.Vector3(), azimuth: 142, elevation: 20, height: 100 };
  readonly ortho = new THREE.OrthographicCamera();
  readonly perspective = new THREE.PerspectiveCamera(FOV);
  /** Radius of everything that must stay between the near and far planes. */
  reach = 400;
  #from: CameraPose | null = null;
  #to: CameraPose | null = null;
  #began = 0;
  #time = 0;

  get moving(): boolean {
    return this.#to !== null;
  }

  /** Where the camera is, or is on its way to. */
  get goal(): CameraPose {
    return this.#to ?? this.pose;
  }

  go(to: Partial<CameraPose>, ms: number): void {
    const next = { ...this.pose, ...to };
    if (ms <= 0) {
      this.pose = { ...next, target: next.target.clone() };
      this.#to = null;
      return;
    }
    this.#from = { ...this.pose, target: this.pose.target.clone() };
    this.#to = { ...next, target: next.target.clone(), azimuth: this.pose.azimuth + wrap(next.azimuth - this.pose.azimuth) };
    this.#began = performance.now();
    this.#time = ms;
  }

  stop(): void {
    this.#to = null;
  }

  tick(now: number): void {
    if (!this.#to || !this.#from) return;
    const t = Math.min(1, (now - this.#began) / this.#time);
    const e = 1 - (1 - t) ** 3;
    const mix = (a: number, b: number) => a + (b - a) * e;
    this.pose = {
      target: this.#from.target.clone().lerp(this.#to.target, e),
      azimuth: mix(this.#from.azimuth, this.#to.azimuth),
      elevation: mix(this.#from.elevation, this.#to.elevation),
      height: Math.exp(mix(Math.log(this.#from.height), Math.log(this.#to.height))),
    };
    if (t >= 1) {
      this.pose.azimuth = wrap(this.pose.azimuth);
      this.#to = null;
    }
  }

  apply(aspect: number): void {
    const { target, height } = this.pose;
    const q = orientation(this.pose);
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const far = height / 2 / Math.tan((FOV / 2) * RAD);
    this.perspective.quaternion.copy(q);
    this.perspective.position.copy(target).addScaledVector(back, far);
    this.perspective.aspect = aspect;
    // The table reaches past the camera, so nothing in front of it may be cut away.
    this.perspective.near = Math.max(1, far / 80);
    this.perspective.far = far + this.reach + 12000;
    this.perspective.updateProjectionMatrix();
    this.ortho.quaternion.copy(q);
    this.ortho.position.copy(target).addScaledVector(back, this.reach * 2);
    this.ortho.top = height / 2;
    this.ortho.bottom = -height / 2;
    this.ortho.right = (height / 2) * aspect;
    this.ortho.left = -this.ortho.right;
    this.ortho.near = 0.1;
    this.ortho.far = this.reach * 4;
    this.ortho.updateProjectionMatrix();
    this.ortho.updateMatrixWorld();
    this.perspective.updateMatrixWorld();
  }

  /** The pose that shows the whole box from a direction, inside a picture of this size and clear of its margins. */
  frame(box: THREE.Box3, view: { azimuth: number; elevation: number }, width: number, height: number, margin: Margin, perspective = false): CameraPose {
    const inverse = orientation(view).invert();
    const corners = Array.from({ length: 8 }, (_, i) => new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyQuaternion(inverse));
    let seen = new THREE.Box3().setFromPoints(corners);
    const middle = seen.getCenter(new THREE.Vector3());
    const [w, h] = [Math.max(80, width - margin.left - margin.right), Math.max(80, height - margin.top - margin.bottom)];
    const scaleOf = (b: THREE.Box3) => Math.max((b.max.y - b.min.y) / h, (b.max.x - b.min.x) / w, 10 / h);
    let scale = scaleOf(seen);
    // Near parts look larger in perspective. A few rounds settle the distance.
    for (let round = 0; perspective && round < 5; round++) {
      const far = (height * scale) / 2 / Math.tan((FOV / 2) * RAD);
      seen = new THREE.Box3().setFromPoints(corners.map((c) => {
        const k = far / Math.max(far * 0.2, far - (c.z - middle.z));
        return new THREE.Vector3(middle.x + (c.x - middle.x) * k, middle.y + (c.y - middle.y) * k, 0);
      }));
      scale = scaleOf(seen);
      middle.x = (middle.x + seen.min.x + (seen.max.x - seen.min.x) / 2) / 2;
      middle.y = (middle.y + seen.min.y + (seen.max.y - seen.min.y) / 2) / 2;
    }
    middle.x += ((margin.right - margin.left) / 2) * scale;
    middle.y += ((margin.top - margin.bottom) / 2) * scale;
    return { azimuth: view.azimuth, elevation: view.elevation, target: middle.applyQuaternion(inverse.invert()), height: height * scale };
  }

  orbit(dx: number, dy: number): void {
    this.stop();
    this.pose.azimuth = wrap(this.pose.azimuth - dx * 0.35);
    this.pose.elevation = Math.max(-89, Math.min(90, this.pose.elevation + dy * 0.35));
  }
  pan(dx: number, dy: number, pixels: number): void {
    this.stop();
    const k = this.pose.height / pixels;
    this.pose.target.add(new THREE.Vector3(-dx * k, dy * k, 0).applyQuaternion(orientation(this.pose)));
  }
  /** Zooms towards a point given in fractions of the picture height from its middle, x right and y up. */
  zoom(factor: number, x = 0, y = 0): void {
    this.stop();
    const next = Math.max(8, Math.min(6000, this.pose.height * factor));
    const change = this.pose.height - next;
    this.pose.target.add(new THREE.Vector3(x * change, y * change, 0).applyQuaternion(orientation(this.pose)));
    this.pose.height = next;
  }
}
