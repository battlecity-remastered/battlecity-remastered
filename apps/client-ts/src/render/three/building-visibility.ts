import * as THREE from "three";

type Bounds = {
  fixed: THREE.Sphere;
  moving: THREE.Object3D[];
};

const bounds = new WeakMap<THREE.Object3D, Bounds>();

// Called after final assembly and world matrix preparation. Include hidden
// meshes too, since dissolving a batch can make its originals visible again.
export function indexBuilding(root: THREE.Object3D) {
  const fixed = new THREE.Sphere();
  const moving: THREE.Object3D[] = [];
  const world = new THREE.Sphere();
  let supported = true;
  root.traverse((part) => {
    if (part instanceof THREE.Group || part.constructor === THREE.Object3D)
      return;
    // Keep lights, sprites, custom drawables and uncullable geometry live.
    if (
      !(
        part instanceof THREE.Mesh ||
        part instanceof THREE.Line ||
        (part instanceof THREE.Points && part.userData.ownedEffect)
      ) ||
      !part.frustumCulled ||
      "boundingSphere" in part
    ) {
      supported = false;
      return;
    }
    if (part.matrixAutoUpdate) {
      moving.push(part);
      return;
    }
    const geometry = part.geometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    fixed.union(
      world.copy(geometry.boundingSphere!).applyMatrix4(part.matrixWorld),
    );
  });
  if (supported && !fixed.isEmpty()) bounds.set(root, { fixed, moving });
}

export function forgetBuilding(root: THREE.Object3D) {
  bounds.delete(root);
}

function intersectsMoving(
  parts: THREE.Object3D[],
  view: THREE.Frustum,
  shadow: THREE.Frustum,
) {
  for (const part of parts) {
    if (
      part.visible &&
      (view.intersectsObject(part) ||
        (part.castShadow && shadow.intersectsObject(part)))
    )
      return true;
  }
  return false;
}

// Only change root visibility inside the render passes. Batches have their
// own bounds and must see the original visibility during matrix uploads.
export function createBuildingVisibility(
  roots: Set<THREE.Object3D>,
  project: (
    view: THREE.Frustum,
    shadow: THREE.Frustum,
    draw: () => void,
  ) => void,
) {
  const hidden: THREE.Object3D[] = [];
  return (view: THREE.Frustum, shadow: THREE.Frustum, draw: () => void) => {
    try {
      for (const root of roots) {
        if (!root.visible) continue;
        const entry = bounds.get(root);
        if (
          !entry ||
          view.intersectsSphere(entry.fixed) ||
          shadow.intersectsSphere(entry.fixed) ||
          intersectsMoving(entry.moving, view, shadow)
        )
          continue;
        root.visible = false;
        hidden.push(root);
      }
      project(view, shadow, draw);
    } finally {
      for (const root of hidden) root.visible = true;
      hidden.length = 0;
    }
  };
}
