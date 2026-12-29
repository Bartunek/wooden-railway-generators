/** Wood textures made in code, so nothing is downloaded. Texture coordinates are in mm. */
import * as THREE from "three";

/** One tile of side grain covers this many mm. */
const SIDE = 72;
const END = 144;

/** Smooth noise that repeats every px by py cells. */
function noise(seed: number) {
  const hash = (x: number, y: number) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const ease = (t: number) => t * t * (3 - 2 * t);
  const m = (a: number, p: number) => ((a % p) + p) % p;
  return (x: number, y: number, px: number, py: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = ease(x - ix);
    const fy = ease(y - iy);
    const [x0, x1, y0, y1] = [m(ix, px), m(ix + 1, px), m(iy, py), m(iy + 1, py)];
    return (hash(x0, y0) * (1 - fx) + hash(x1, y0) * fx) * (1 - fy) + (hash(x0, y1) * (1 - fx) + hash(x1, y1) * fx) * fy;
  };
}

function texture(data: Uint8ClampedArray, size: number, tile: number, srgb: boolean, offset = 0): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array(data.buffer as ArrayBuffer), size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.setScalar(1 / tile);
  t.offset.setScalar(offset);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

export interface WoodTextures {
  /** Bare wood: colour variation around white. */
  side: THREE.Texture;
  end: THREE.Texture;
  /** Height of the fibres, for bare wood and, weaker, under paint. */
  fibres: THREE.Texture;
  /** Paint is slightly uneven. */
  paint: THREE.Texture;
}

let made: WoodTextures | null = null;

export function woodTextures(): WoodTextures {
  if (made) return made;
  const size = 640;
  const [a, b, c] = [noise(3), noise(17), noise(41)];
  const side = new Uint8ClampedArray(size * size * 4);
  const fibres = new Uint8ClampedArray(size * size * 4);
  const paint = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const drift = (a(u * 2, (y / size) * 4, 2, 4) - 0.5) * 0.09;
      const v = y / size + drift;
      const band = a(u * 2, v * 11, 2, 11);
      const streak = b(u * 5, v * 74, 5, 74);
      const fine = c(u * 14, v * 260, 14, 260);
      // Beech has short dark flecks along the grain.
      const fleck = Math.max(0, b(u * 46, v * 190, 46, 190) - 0.8) * 5 * (c(u * 9, v * 9, 9, 9) > 0.42 ? 1 : 0.25);
      const shade = 0.985 - 0.13 * band - 0.085 * streak - 0.035 * fine - 0.17 * fleck;
      const i = (y * size + x) * 4;
      side.set([255 * shade, 255 * (shade - 0.018 * band - 0.02 * fleck), 255 * (shade - 0.05 * band - 0.04 * fleck), 255], i);
      const height = 255 * (0.62 + 0.24 * streak + 0.2 * fine - 0.5 * fleck);
      fibres.set([height, height, height, 255], i);
      const coat = 255 * (0.955 + 0.045 * (0.6 * streak + 0.4 * band));
      paint.set([coat, coat, coat, 255], i);
    }
  const end = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const mx = (x / size - 0.5) * END;
      const my = (y / size - 0.5) * END;
      const r = Math.hypot(mx - 21, my + 34) + 1.6 * a((mx + 72) / 12, (my + 72) / 12, 12, 12);
      const ring = (r / 2.7) % 1;
      const ray = c((Math.atan2(my + 34, mx - 21) * 90) / Math.PI + 90, r / 9, 180, 64);
      const shade = 0.9 - 0.16 * ring ** 3 - 0.05 * ray - 0.03 * b(x / 3, y / 3, 256, 256);
      end.set([255 * shade, 255 * (shade - 0.03), 255 * (shade - 0.07), 255], (y * size + x) * 4);
    }
  made = { side: texture(side, size, SIDE, true), end: texture(end, size, END, true, 0.5), fibres: texture(fibres, size, SIDE, false), paint: texture(paint, size, SIDE, true) };
  return made;
}
