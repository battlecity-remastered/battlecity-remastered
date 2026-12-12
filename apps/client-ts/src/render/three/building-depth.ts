import * as THREE from "three";

// Only rigid, single-material building parts registered for spatial batching.
// A weak set also covers singleton batches without retaining removed models.
const buildings = new WeakSet<THREE.Object3D>();
export function registerBuildingDepth(mesh: THREE.Mesh): void {
  if (!(mesh instanceof THREE.BatchedMesh)) buildings.add(mesh);
}

function solid(material: THREE.Material): boolean {
  return (
    material instanceof THREE.MeshStandardMaterial &&
    material.side === THREE.DoubleSide &&
    material.depthWrite &&
    material.depthTest &&
    material.depthFunc === THREE.LessEqualDepth &&
    !material.transparent &&
    !material.wireframe &&
    !material.clippingPlanes?.length &&
    !material.alphaTest &&
    !material.alphaHash &&
    !material.displacementMap &&
    !material.polygonOffset &&
    !material.userData.finishCutout
  );
}

export function drawBuildingDepth(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  depth: THREE.MeshBasicMaterial,
  instancedDepth: THREE.MeshBasicMaterial,
): void {
  // The colour pass has already culled, sorted and uploaded this frame's geometry.
  // Even a low-poly wall can hide a large area of expensive surface shading.
  for (const { object, material, geometry, group } of renderer.renderLists.get(
    scene,
    0,
  ).opaque) {
    if (!geometry || group || !buildings.has(object) || !solid(material))
      continue;
    object.modelViewMatrix.multiplyMatrices(
      camera.matrixWorldInverse,
      object.matrixWorld,
    );
    renderer.renderBufferDirect(
      camera,
      scene,
      geometry,
      object instanceof THREE.InstancedMesh ? instancedDepth : depth,
      object,
      geometry.drawRange,
    );
  }
}

// Three r185 reads _colorsTexture when building program parameters but checks
// colorTexture against null when reusing them. Keep the alias local to our
// batches and follow lazy allocation by setColorAt. Prefer a native property.
export function matchBatchColorTexture(mesh: THREE.BatchedMesh): void {
  if ("colorTexture" in mesh || !("_colorsTexture" in mesh)) return;
  Object.defineProperty(mesh, "colorTexture", {
    get: () => mesh._colorsTexture,
  });
}

// Three uses one directional shadow material across layouts. Give plain
// building batches stable variants and leave special shadow paths to Three.
export function createBuildingShadowMaterials() {
  const instanced = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  const batched = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  return {
    assign(mesh: THREE.Mesh) {
      const material = mesh.material;
      if (
        !mesh.castShadow ||
        mesh.customDepthMaterial ||
        !(material instanceof THREE.MeshStandardMaterial) ||
        !solid(material) ||
        material.shadowSide !== null ||
        material.alphaToCoverage ||
        material.map ||
        material.alphaMap
      )
        return;
      if (mesh instanceof THREE.BatchedMesh) mesh.customDepthMaterial = batched;
      else if (mesh instanceof THREE.InstancedMesh)
        mesh.customDepthMaterial = instanced;
    },
    dispose() {
      instanced.dispose();
      batched.dispose();
    },
  };
}
