import * as THREE from "three";

// Keep the transparent queue and its ordering. A solid, depth-writing shell
// needs just one double-sided draw. Cloaking needs back then front blending.
function canDrawOnce(source: THREE.Material) {
  return (
    source instanceof THREE.MeshStandardMaterial &&
    source.side === THREE.DoubleSide &&
    !source.transparent &&
    source.opacity === 1 &&
    source.depthTest &&
    source.depthWrite &&
    !source.alphaMap &&
    !source.map &&
    !source.vertexColors &&
    source.blending === THREE.NormalBlending
  );
}

function cloakMaterial(source: THREE.Material) {
  const material = source.clone();
  material.onBeforeCompile = source.onBeforeCompile;
  material.customProgramCacheKey = source.customProgramCacheKey;
  material.transparent = true;
  const single = canDrawOnce(source);
  if (single) material.forceSinglePass = true;
  return {
    material,
    single,
    opacity: source.opacity,
    depthWrite: source.depthWrite,
    forceSinglePass: source.forceSinglePass,
  };
}

// Each pilot owns both roles' materials, including the hidden role.
export function createTankCloak(root: THREE.Object3D) {
  const entries: ReturnType<typeof cloakMaterial>[] = [];
  function clone(source: THREE.Material) {
    const entry = cloakMaterial(source);
    entries.push(entry);
    return entry.material;
  }
  root.traverse((object) => {
    object.renderOrder = -1;
    if (!(object instanceof THREE.Mesh)) return;
    object.material = Array.isArray(object.material)
      ? object.material.map(clone)
      : clone(object.material);
  });

  let previous = false;
  function update(active: boolean) {
    if (active === previous) return;
    previous = active;
    for (const entry of entries) {
      const { material } = entry;
      material.opacity = active ? 0.24 : entry.opacity;
      material.depthWrite = active ? false : entry.depthWrite;
      material.forceSinglePass = active
        ? entry.forceSinglePass
        : entry.single || entry.forceSinglePass;
      material.needsUpdate = true;
    }
  }

  return {
    update,
    // The normal city warmup compiles the current state. Retain the other
    // programs on the same materials so the first cloak avoids a cold link.
    prepareAlternate(
      renderer: THREE.WebGLRenderer,
      camera: THREE.Camera,
      world: THREE.Scene,
      target: THREE.WebGLRenderTarget,
    ) {
      const active = previous;
      const saved = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(target);
        update(!active);
        renderer.compile(root, camera, world);
      } finally {
        update(active);
        renderer.setRenderTarget(saved);
      }
    },
    dispose() {
      for (const { material } of entries) material.dispose();
    },
  };
}
