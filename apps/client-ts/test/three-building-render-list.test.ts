import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { createMaterialBatches } from "../src/render/three/material-batches.js";
import {
  freezeBuildingTransforms,
  thawBuildingTransforms,
  updateBattlefieldMatrices,
  visitLightSources,
} from "../src/render/three/building-transforms.js";

function view(x: number) {
  return new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().makeTranslation(-x, 0, 0),
  );
}

test("the render list preserves order, ownership and shadow-only batches and restores on failure", () => {
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry(),
    material = new THREE.MeshStandardMaterial();
  const roots = [10, 10.5].map((x) => {
    const root = new THREE.Group(),
      mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    root.position.x = x;
    scene.add(root.add(mesh));
    freezeBuildingTransforms(root);
    return root;
  });
  const before = new THREE.Group(),
    after = new THREE.Group();
  scene.add(before);
  const batches = createMaterialBatches(scene, roots);
  scene.add(after);
  const batch = scene.children.find((o) => o instanceof THREE.InstancedMesh)!;
  const original = scene.children;
  batches.renderVisible(view(0), view(0), () => {
    assert.deepEqual(scene.children, [before, after]);
    assert.equal(batch.parent, scene);
  });
  assert.throws(
    () =>
      batches.renderVisible(view(0), view(10), () => {
        assert.deepEqual(scene.children, [...roots, before, batch, after]);
        throw Error("draw failed");
      }),
    /draw failed/,
  );
  assert.equal(scene.children, original);
  batch.castShadow = false;
  batches.renderVisible(view(0), view(10), () =>
    assert.ok(!scene.children.includes(batch)),
  );
  batch.frustumCulled = false;
  batches.renderVisible(view(0), view(0), () =>
    assert.ok(scene.children.includes(batch)),
  );
  batches.unregister(roots[1]!);
  batches.renderVisible(view(10), view(0), () => {
    assert.ok(!scene.children.includes(batch));
    assert.equal(roots[0]!.children[0]!.visible, true);
  });
  batches.dispose();
});

test("frozen matrix updates visit animated branches once even offscreen and resume full traversal after thaw", () => {
  const scene = new THREE.Scene();
  scene.matrixAutoUpdate = false;
  const building = new THREE.Group(),
    wall = new THREE.Mesh(),
    arm = new THREE.Group(),
    tip = new THREE.Mesh();
  arm.userData.animated = tip.userData.animated = true;
  building.position.x = 7;
  building.add(wall, arm.add(tip));
  scene.add(building);
  freezeBuildingTransforms(building);
  let walls = 0,
    tips = 0;
  const updateWall = wall.updateMatrixWorld.bind(wall),
    updateTip = tip.updateMatrixWorld.bind(tip);
  wall.updateMatrixWorld = (force) => {
    walls++;
    updateWall(force);
  };
  tip.updateMatrixWorld = (force) => {
    tips++;
    updateTip(force);
  };
  arm.position.x = 3;
  building.visible = false;
  updateBattlefieldMatrices(scene);
  assert.equal(walls, 0);
  assert.equal(tips, 1);
  assert.equal(tip.matrixWorld.elements[12], 10);
  building.updateMatrix();
  updateBattlefieldMatrices(scene);
  assert.equal(walls, 1);
  thawBuildingTransforms(building);
  building.position.x = 5;
  updateBattlefieldMatrices(scene);
  assert.equal(walls, 2);
  assert.equal(tip.matrixWorld.elements[12], 8);
});

test("point-light collection skips light-free buildings and respects visibility and thaw", () => {
  const scene = new THREE.Scene(),
    plain = new THREE.Group().add(new THREE.Mesh()),
    lit = new THREE.Group();
  const lamp = new THREE.PointLight(),
    other = new THREE.PointLight();
  scene.add(plain, lit.add(lamp), other);
  freezeBuildingTransforms(plain);
  freezeBuildingTransforms(lit);
  const list = () => {
    const found: THREE.Object3D[] = [];
    visitLightSources(scene, (obj) => found.push(obj));
    return found;
  };
  assert.deepEqual(list(), [lit, lamp, other]);
  lit.visible = false;
  thawBuildingTransforms(plain);
  assert.deepEqual(list(), [plain, plain.children[0], other]);
});

test("a factory plume keeps its building in the list when the walls miss both views", () => {
  const scene = new THREE.Scene(),
    root = new THREE.Group(),
    plume = new THREE.Points();
  plume.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);
  plume.userData.ownedEffect = true;
  root.position.x = 10;
  plume.position.x = -8;
  scene.add(root.add(new THREE.Mesh(new THREE.BoxGeometry()), plume));
  freezeBuildingTransforms(root);
  const batches = createMaterialBatches(scene, [root]);
  batches.renderVisible(view(0), view(0), () =>
    assert.ok(scene.children.includes(root)),
  );
  batches.renderVisible(view(20), view(20), () =>
    assert.ok(!scene.children.includes(root)),
  );
  batches.dispose();
});
