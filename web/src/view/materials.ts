/** How each kind of material looks in the realistic view. */
import * as THREE from "three";
import type { MaterialKind } from "../../../shared/catalog.ts";
import { looksLike } from "../state/palettes.ts";
import { woodTextures } from "./textures.ts";

/** One material for side grain, one for end grain. */
export function realMaterial(kind: MaterialKind, color: string): THREE.MeshPhysicalMaterial[] {
  const base = new THREE.Color(color);
  const t = woodTextures();
  const same = (o: THREE.MeshPhysicalMaterialParameters) => {
    const m = new THREE.MeshPhysicalMaterial({ color: base, ...o });
    return [m, m];
  };
  switch (looksLike(kind, color)) {
    case "wood": {
      base.multiplyScalar(1.12);
      return [
        new THREE.MeshPhysicalMaterial({ color: base, map: t.side, bumpMap: t.fibres, bumpScale: 0.05, roughness: 0.62 }),
        new THREE.MeshPhysicalMaterial({ color: base.clone().multiplyScalar(0.94), map: t.end, roughness: 0.78 }),
      ];
    }
    case "painted": return same({ map: t.paint, bumpMap: t.fibres, bumpScale: 0.016, roughness: 0.46, clearcoat: 0.55, clearcoatRoughness: 0.2 });
    case "metal": return same({ metalness: 1, roughness: 0.27 });
    case "plastic": return same({ roughness: 0.4, clearcoat: 0.12, clearcoatRoughness: 0.35 });
    case "rubber": return same({ roughness: 0.92 });
  }
}
