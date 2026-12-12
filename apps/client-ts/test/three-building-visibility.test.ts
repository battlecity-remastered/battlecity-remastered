import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import {
  freezeBuildingTransforms,
  thawBuildingTransforms,
} from "../src/render/three/building-transforms.js";
import { createMaterialBatches } from "../src/render/three/material-batches.js";

function view(x: number) {
  return new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().makeTranslation(-x, 0, 0),
  );
}

function fixture(extra?: THREE.Object3D) {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.position.x = 10;
  root.add(new THREE.Mesh(new THREE.BoxGeometry()));
  if (extra) root.add(extra);
  scene.add(root);
  freezeBuildingTransforms(root);
  const batches = createMaterialBatches(scene, [root]);
  const visible = (camera = 0, shadow = 0) => {
    let result = false;
    batches.renderVisible(view(camera), view(shadow), () => {
      result = root.visible;
    });
    return result;
  };
  return { scene, root, batches, visible };
}

test("frozen buildings skip only passes outside both views and recover on failure", () => {
  const { root, batches, visible } = fixture();
  assert.equal(visible(), false);
  assert.equal(visible(10), true);
  assert.equal(visible(0, 10), true);
  assert.throws(
    () =>
      batches.renderVisible(view(0), view(0), () => {
        assert.equal(root.visible, false);
        throw new Error("draw failed");
      }),
    /draw failed/,
  );
  assert.equal(root.visible, true);
  root.visible = false;
  assert.equal(visible(10), false);
  assert.equal(root.visible, false);
});

test("moving subassemblies can enter either view outside the static bounds", () => {
  const arm = new THREE.Group();
  arm.userData.animated = true;
  const part = new THREE.Mesh(new THREE.BoxGeometry());
  part.castShadow = true;
  arm.add(part);
  const { scene, visible } = fixture(arm);
  assert.equal(visible(), false);
  arm.position.x = -10;
  scene.updateMatrixWorld();
  assert.equal(visible(), true);
  assert.equal(visible(20, 0), true);
  arm.position.x = -5;
  scene.updateMatrixWorld();
  assert.equal(visible(), false);
});

test("lights, uncullable objects, thawed or unregistered roots stay live", () => {
  assert.equal(fixture(new THREE.PointLight()).visible(), true);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry());
  mesh.frustumCulled = false;
  assert.equal(fixture(mesh).visible(), true);
  const { root, batches, visible } = fixture();
  thawBuildingTransforms(root);
  assert.equal(visible(), true);
  freezeBuildingTransforms(root);
  assert.equal(visible(), false);
  batches.unregister(root);
  assert.equal(visible(), true);
});

test("a hidden batch source remains covered after its batch dissolves", () => {
  const { root, scene, batches, visible } = fixture();
  const other = root.clone();
  scene.add(other);
  batches.register(other);
  assert.equal(root.children[0]!.visible, false);
  assert.equal(visible(), false);
  batches.unregister(other);
  assert.equal(root.children[0]!.visible, true);
  assert.equal(visible(10), true);
});
