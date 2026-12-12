import { createStructureInstances } from "./structure-instances.js";
import type { Frustum, Object3D, Scene } from "three";

// Project the simulation scene into a reusable list of world-space roots.
// Keep the original objects, parents and order for callbacks and transparent
// sorting. Only leaf batches have independent bounds for both passes.
export function createBuildingRenderList(scene: Scene) {
  const instances = createStructureInstances(scene);
  const batches = new WeakSet<Object3D>();
  const renderRoots: Object3D[] = [];

  function draw(view: Frustum, shadow: Frustum, render: () => void) {
    const simulation = scene.children;
    try {
      for (const root of simulation) {
        if (!root.visible) continue;
        if (
          batches.has(root) &&
          root.frustumCulled &&
          !root.children.length &&
          !view.intersectsObject(root) &&
          !(root.castShadow && shadow.intersectsObject(root))
        )
          continue;
        renderRoots.push(root);
      }
      scene.children = renderRoots;
      instances.render(view, shadow, render);
    } finally {
      scene.children = simulation;
      renderRoots.length = 0;
    }
  }
  return { batches, draw, instances };
}
