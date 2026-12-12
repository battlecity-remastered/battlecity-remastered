import * as THREE from "three";

// Experimental path for the fixed battlefield replay. A hit must cover the
// same receiver volume and the same rigid building draws as the stored map.
function rigid(mesh: THREE.Mesh) {
  const material = mesh.material;
  return (
    !mesh.matrixAutoUpdate &&
    !(mesh instanceof THREE.BatchedMesh || mesh instanceof THREE.SkinnedMesh) &&
    !mesh.morphTargetInfluences &&
    !mesh.customDepthMaterial &&
    material instanceof THREE.MeshStandardMaterial &&
    material.visible &&
    !material.transparent &&
    !material.alphaTest &&
    !material.displacementMap
  );
}

export function createCasterIndex() {
  const versions = new WeakMap<THREE.InstancedMesh, number>();
  const casters: THREE.Mesh[] = [];
  const previous: number[] = [];
  function stationary(mesh: THREE.Mesh) {
    if (!(mesh instanceof THREE.InstancedMesh)) return true;
    const version = mesh.instanceMatrix.version;
    if (!versions.has(mesh)) versions.set(mesh, version);
    return versions.get(mesh) === version;
  }
  function update(scene: THREE.Scene, frustum: THREE.Frustum) {
    let offset = 0,
      changed = false;
    casters.length = 0;
    function record(value: number) {
      if (previous[offset] !== value) changed = true;
      previous[offset++] = value;
    }
    function visit(obj: THREE.Object3D) {
      if (
        !(obj instanceof THREE.Mesh) ||
        !obj.castShadow ||
        !rigid(obj) ||
        !stationary(obj)
      )
        return;
      if (obj.frustumCulled && !frustum.intersectsObject(obj)) return;
      casters.push(obj);
      record(obj.id);
      record(obj.geometry.id);
      record(obj.material.id);
      record(obj.layers.mask);
      if (obj instanceof THREE.InstancedMesh) record(obj.count);
      for (const value of obj.matrixWorld.elements) record(value);
    }
    for (const root of scene.children) {
      if (
        root.name === "Spatial building batch" ||
        root.userData.renderTileX !== undefined
      )
        root.traverseVisible(visit);
    }
    if (offset !== previous.length) changed = true;
    previous.length = offset;
    return changed;
  }
  return { update, casters };
}

export function createShadowCache(
  renderer: THREE.WebGLRenderer,
  sun: THREE.DirectionalLight,
  cropped: boolean,
) {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const index = createCasterIndex();
  const fixed = new THREE.Scene();
  const shadow = sun.shadow;
  const sunlight = new THREE.Matrix4(),
    view = new THREE.Matrix4(),
    projection = new THREE.Matrix4();
  const native = renderer.shadowMap.render;
  let cache: THREE.RenderTarget | null = null;
  let source: WebGLFramebuffer | null = null;
  let destination: WebGLFramebuffer | null = null;
  const bounds = new THREE.Box3(),
    box = new THREE.Box3();
  function crop() {
    bounds.makeEmpty();
    for (const mesh of index.casters) {
      const geo = mesh instanceof THREE.InstancedMesh ? mesh : mesh.geometry;
      geo.computeBoundingBox();
      box
        .copy(geo.boundingBox!)
        .applyMatrix4(mesh.matrixWorld)
        .applyMatrix4(shadow.matrix);
      bounds.union(box);
    }
    const { x, y } = shadow.mapSize;
    const left = Math.max(0, Math.floor(bounds.min.x * x) - 2);
    const bottom = Math.max(0, Math.floor(bounds.min.y * y) - 2);
    const right = Math.min(x, Math.ceil(bounds.max.x * x) + 2);
    const top = Math.min(y, Math.ceil(bounds.max.y * y) + 2);
    return { left, bottom, right, top };
  }
  let region = { left: 0, bottom: 0, right: 0, top: 0 };
  let valid = false;
  let status = "moving";
  function fill(camera: THREE.Camera) {
    valid = false;
    const map = shadow.map;
    const target = renderer.getRenderTarget();
    try {
      fixed.children = index.casters;
      region = cropped
        ? crop()
        : {
            left: 0,
            bottom: 0,
            right: shadow.mapSize.x,
            top: shadow.mapSize.y,
          };
      shadow.map = cache;
      native.call(renderer.shadowMap, [sun], fixed, camera);
      cache = shadow.map;
      if (
        !(cache instanceof THREE.WebGLRenderTarget) ||
        !(map instanceof THREE.WebGLRenderTarget)
      )
        throw Error("Expected WebGL shadow maps");
      renderer.setRenderTarget(cache);
      source = gl.getParameter(gl.FRAMEBUFFER_BINDING);
      renderer.setRenderTarget(map);
      destination = gl.getParameter(gl.FRAMEBUFFER_BINDING);
      valid = !!source && !!destination;
      if (!valid) throw new Error("Missing shadow framebuffer");
    } finally {
      shadow.map = map;
      renderer.setRenderTarget(target);
      renderer.shadowMap.needsUpdate = true;
    }
  }
  function dynamic(draw: () => void) {
    const clear = renderer.clear;
    const { left, bottom, right, top } = region;
    // Three binds the native depth target immediately before its clear.
    // Restore its depth, then let ordinary depth testing merge moving casters.
    renderer.clear = (...args) => {
      if (renderer.getRenderTarget() !== shadow.map)
        return clear.apply(renderer, args);
      if (cropped) clear.apply(renderer, args);
      if (right <= left || top <= bottom) return;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
      try {
        gl.blitFramebuffer(
          left,
          bottom,
          right,
          top,
          left,
          bottom,
          right,
          top,
          gl.DEPTH_BUFFER_BIT,
          gl.NEAREST,
        );
      } finally {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, destination);
      }
    };
    try {
      for (const mesh of index.casters) mesh.castShadow = false;
      draw();
    } finally {
      renderer.clear = clear;
      for (const mesh of index.casters) mesh.castShadow = true;
    }
  }
  function render(scene: THREE.Scene, camera: THREE.Camera, draw: () => void) {
    if (
      !sunlight.equals(shadow.matrix) ||
      !view.equals(camera.matrixWorldInverse) ||
      !projection.equals(camera.projectionMatrix)
    ) {
      sunlight.copy(shadow.matrix);
      view.copy(camera.matrixWorldInverse);
      projection.copy(camera.projectionMatrix);
      valid = false;
      status = "moving";
      return draw();
    }
    const changed = index.update(scene, shadow.getFrustum());
    status = valid && !changed ? "hit" : "fill";
    if (status === "fill") fill(camera);
    dynamic(draw);
  }
  return {
    render,
    get fraction() {
      return (
        (Math.max(0, region.right - region.left) *
          Math.max(0, region.top - region.bottom)) /
        (shadow.mapSize.x * shadow.mapSize.y)
      );
    },
    get status() {
      return status;
    },
    dispose() {
      cache?.dispose();
    },
  };
}
