import { indexBuilding, forgetBuilding } from "./building-visibility.js";
import * as THREE from "three";

type Building = {
  fixed: Array<{ object: THREE.Object3D; automatic: boolean }>;
  animated: THREE.Object3D[];
  hasLights: boolean;
};
const frozen = new WeakMap<THREE.Object3D, Building>();

// Freeze after assembly. Thaw before moving, reparenting or editing the tree.
// Keep just the outermost animation targets so descendants update once.
export function freezeBuildingTransforms(root: THREE.Object3D): void {
  if (frozen.has(root)) return;
  const entry: Building = { fixed: [], animated: [], hasLights: false };
  function visit(object: THREE.Object3D, moving: boolean) {
    if (object instanceof THREE.PointLight) entry.hasLights = true;
    if (!moving && object.userData.animated) {
      entry.animated.push(object);
      moving = true;
    }
    if (!moving) {
      entry.fixed.push({ object, automatic: object.matrixAutoUpdate });
      object.updateMatrix();
      object.matrixAutoUpdate = false;
    }
    for (const child of object.children) visit(child, moving);
  }
  visit(root, false);
  root.updateWorldMatrix(true, true);
  frozen.set(root, entry);
  indexBuilding(root);
}

export function thawBuildingTransforms(root: THREE.Object3D): void {
  const entry = frozen.get(root);
  if (!entry) return;
  for (const { object, automatic } of entry.fixed)
    object.matrixAutoUpdate = automatic;
  frozen.delete(root);
  forgetBuilding(root);
}

// Only the battlefield owns a manually updated scene. Preserve full traversal
// for changed parents and ordinary scenes, including loading and destruction.
export function updateBattlefieldMatrices(scene: THREE.Scene) {
  if (scene.matrixAutoUpdate || scene.matrixWorldNeedsUpdate) {
    scene.updateMatrixWorld();
    return;
  }
  for (const root of scene.children) {
    const entry = frozen.get(root);
    if (!entry || root.matrixWorldNeedsUpdate) root.updateMatrixWorld();
    else for (const branch of entry.animated) branch.updateMatrixWorld();
  }
}

export function visitLightSources(
  scene: THREE.Scene,
  visit: (obj: THREE.Object3D) => void,
) {
  if (!scene.visible) return;
  for (const root of scene.children) {
    if (frozen.get(root)?.hasLights === false) continue;
    root.traverseVisible(visit);
  }
}
