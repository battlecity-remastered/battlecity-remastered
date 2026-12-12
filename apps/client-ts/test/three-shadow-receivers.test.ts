import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { createShadowReceiverCull } from "../src/render/three/shadow-receivers.js";

function fixture() {
  const sun = new THREE.DirectionalLight();
  sun.position.set(-9, 25, -8);
  sun.updateMatrixWorld();
  const camera = sun.shadow.camera;
  camera.left = camera.bottom = -20;
  camera.right = camera.top = 20;
  camera.updateProjectionMatrix();
  sun.shadow.updateMatrices(sun);
  const view = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100);
  view.position.set(0, 40, 0);
  view.up.set(0, 0, -1);
  view.lookAt(0, 0, 0);
  view.updateMatrixWorld();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(
      view.projectionMatrix,
      view.matrixWorldInverse,
    ),
  );
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1));
  const shadow = sun.shadow.getFrustum();
  const casts = (x: number, y: number, z: number) => {
    mesh.position.set(x, y, z);
    mesh.updateMatrixWorld();
    return shadow.intersectsObject(mesh);
  };
  return { sun, frustum, shadow, casts };
}

test("sun culling keeps offscreen casters reaching the floor and rejects shadows moving away", () => {
  const { sun, frustum, casts } = fixture();
  const cull = createShadowReceiverCull(sun);
  assert.ok(casts(7, 5, 0));
  cull(frustum, () => {
    assert.ok(casts(0, 1, 0));
    assert.ok(casts(-6.8, 5, -6.6));
    assert.ok(casts(-5.6, 1, 0), "shadow reaches a sunken receiver");
    assert.ok(casts(5.2, 1, 0), "filter margin");
    assert.equal(casts(7, 5, 0), false);
    assert.equal(casts(0, 1, -9), false);
    assert.equal(
      casts(-9, 25, -8),
      false,
      "native shadow volume still applies",
    );
  });
  assert.ok(casts(7, 5, 0));
});

test("shadow culling restores Three's test on failure and refreshes for a new view", () => {
  const { sun, frustum, shadow, casts } = fixture();
  const cull = createShadowReceiverCull(sun);
  const original = shadow.intersectsSphere;
  assert.throws(
    () =>
      cull(frustum, () => {
        throw Error("draw");
      }),
    /draw/,
  );
  assert.equal(shadow.intersectsSphere, original);
  for (const plane of frustum.planes)
    plane.translate(new THREE.Vector3(7, 0, 0));
  cull(frustum, () => {
    assert.ok(casts(7, 1, 0));
    assert.equal(casts(0, 1, 0), false);
  });
});

test("a refreshed sun frustum retains casters along rays to the tilted camera edges", () => {
  const { sun, shadow } = fixture();
  const camera = new THREE.OrthographicCamera(-8, 8, 5, -5, 0.1, 150);
  camera.position.set(0, 40, 18.65);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    ),
  );
  const cull = createShadowReceiverCull(sun);
  const ray = new THREE.Raycaster();
  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1.06);
  const sphere = new THREE.Sphere(new THREE.Vector3(), 0.05);
  cull(frustum, () => {
    sun.shadow.updateMatrices(sun);
    for (const x of [-1, 1])
      for (const y of [-1, 1]) {
        ray.setFromCamera(new THREE.Vector2(x, y), camera);
        assert.ok(ray.ray.intersectPlane(floor, sphere.center));
        sphere.center.addScaledVector(sun.position, 0.3);
        assert.equal(frustum.intersectsSphere(sphere), x === 1 && y === -1);
        assert.ok(shadow.intersectsSphere(sphere));
      }
  });
});
