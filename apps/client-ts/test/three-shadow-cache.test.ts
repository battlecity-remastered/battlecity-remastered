import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import {
  createCasterIndex,
  createShadowCache,
} from "../src/performance/shadow-cache.js";

function building() {
  const root = new THREE.Group();
  root.userData.renderTileX = 0;
  const wall = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial(),
  );
  wall.castShadow = true;
  wall.matrixAutoUpdate = false;
  root.add(wall);
  return { scene: new THREE.Scene().add(root), root, wall };
}

test("the replay invalidates rigid shadows on removal, movement and replacement", () => {
  const { scene, root, wall } = building();
  const index = createCasterIndex(),
    frustum = new THREE.Frustum();
  const update = () => index.update(scene, frustum);
  const rotor = wall.clone();
  rotor.matrixAutoUpdate = true;
  root.add(rotor);
  assert.equal(update(), true);
  assert.deepEqual(index.casters, [wall]);
  rotor.rotation.x += 1;
  scene.updateMatrixWorld();
  assert.equal(update(), false);
  wall.matrixWorld.makeTranslation(0.1, 0, 0);
  assert.equal(update(), true);
  wall.geometry = wall.geometry.clone();
  assert.equal(update(), true);
  root.visible = false;
  assert.equal(update(), true);
  assert.equal(index.casters.length, 0);
  root.visible = true;
  assert.equal(update(), true);
  root.removeFromParent();
  assert.equal(update(), true);
  assert.equal(update(), false);
});

test("an animated instance batch leaves the static layer after its first upload", () => {
  const { scene, wall } = building();
  const batch = new THREE.InstancedMesh(wall.geometry, wall.material, 1);
  batch.name = "Spatial building batch";
  batch.matrixAutoUpdate = false;
  batch.castShadow = true;
  scene.add(batch);
  const index = createCasterIndex(),
    frustum = new THREE.Frustum();
  index.update(scene, frustum);
  assert.ok(index.casters.includes(batch));
  batch.instanceMatrix.needsUpdate = true;
  assert.ok(index.update(scene, frustum));
  assert.deepEqual(index.casters, [wall]);
  assert.equal(index.update(scene, frustum), false);
});

test("a failed dynamic pass restores caster flags and the native clear, then camera changes bypass reuse", () => {
  const { scene, wall } = building(),
    camera = new THREE.OrthographicCamera();
  const sun = new THREE.DirectionalLight();
  const original = new THREE.WebGLRenderTarget(),
    cached = new THREE.WebGLRenderTarget();
  sun.shadow.map = original;
  const clear = () => {};
  let disposed = false;
  cached.addEventListener("dispose", () => {
    disposed = true;
  });
  const renderer = {
    clear,
    getContext: () => ({ getParameter: () => ({}) }),
    getRenderTarget: () => null,
    setRenderTarget: () => {},
    shadowMap: {
      render: () => {
        sun.shadow.map = cached;
      },
    },
  } as unknown as THREE.WebGLRenderer;
  const cache = createShadowCache(renderer, sun, false);
  cache.render(scene, camera, () => {});
  assert.throws(
    () =>
      cache.render(scene, camera, () => {
        assert.equal(wall.castShadow, false);
        throw Error("draw failed");
      }),
    /draw failed/,
  );
  assert.equal(renderer.clear, clear);
  assert.equal(wall.castShadow, true);
  assert.equal(sun.shadow.map, original);
  camera.position.x = 1;
  camera.updateMatrixWorld();
  cache.render(scene, camera, () => assert.ok(wall.castShadow));
  assert.equal(cache.status, "moving");
  cache.dispose();
  assert.equal(disposed, true);
  original.dispose();
});
