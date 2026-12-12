import * as THREE from "three";
import type { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";

// Three caches the last geometry layout on each material. Sharing the AO
// override across alternating layouts rebuilds program keys and uniform lists.
export function separateNormalVariants(ao: GTAOPass) {
  const normal = ao.normalMaterial;
  function variant() {
    const material = normal.clone();
    material.onBeforeCompile = normal.onBeforeCompile;
    material.customProgramCacheKey = normal.customProgramCacheKey;
    // The terrain shader supplies a zero terrainKind for ordinary meshes.
    if ("defaultAttributeValues" in normal)
      Object.assign(material, {
        defaultAttributeValues: normal.defaultAttributeValues,
      });
    return material;
  }
  const instanced = variant(),
    colored = variant(),
    batched = variant();
  const render = ao.render.bind(ao);
  ao.render = (renderer, ...args) => {
    const submit = renderer.renderBufferDirect;
    renderer.renderBufferDirect = (
      camera,
      scene,
      geometry,
      material,
      object,
      group,
    ) => {
      if (material === normal) {
        if (object instanceof THREE.InstancedMesh)
          material = object.instanceColor ? colored : instanced;
        else if (object instanceof THREE.BatchedMesh) material = batched;
      }
      submit.call(renderer, camera, scene, geometry, material, object, group);
    };
    try {
      render(renderer, ...args);
    } finally {
      renderer.renderBufferDirect = submit;
    }
  };
  const dispose = ao.dispose.bind(ao);
  ao.dispose = () => {
    instanced.dispose();
    colored.dispose();
    batched.dispose();
    dispose();
  };
}
