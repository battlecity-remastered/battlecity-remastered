import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { createMaterialBatches } from "../src/render/three/material-batches.js";
import { createStructureInstances } from "../src/render/three/structure-instances.js";

function view(x = 0) {
  return new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().makeTranslation(-x, 0, 0),
  );
}
function fixture() {
  const scene = new THREE.Scene();
  const instances = createStructureInstances(scene);
  const geometry = new THREE.BoxGeometry(0.2, 0.2, 0.2);
  const material = new THREE.MeshStandardMaterial();
  function cell(xs: number[], cast = true, finish = material) {
    const mesh = new THREE.InstancedMesh(geometry, finish, xs.length);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    xs.forEach((x, i) =>
      mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0)),
    );
    scene.add(mesh);
    instances.register(mesh);
    return mesh;
  }
  return { scene, instances, cell, material };
}

test("compatible cells compact world matrices and retain instances seen only by the sun", () => {
  const { scene, instances, cell, material } = fixture();
  const a = cell([0, 4, 8]),
    b = cell([0.25, 4.25, 12]);
  const depth = new THREE.MeshDepthMaterial();
  a.customDepthMaterial = b.customDepthMaterial = depth;
  let proxy!: THREE.InstancedMesh;
  instances.render(view(), view(4), () => {
    proxy = scene.children[2] as THREE.InstancedMesh;
    assert.equal(a.visible, false);
    assert.equal(b.visible, false);
    assert.equal(proxy.count, 4);
    assert.equal(proxy.material, material);
    assert.equal(proxy.castShadow, true);
    assert.equal(proxy.customDepthMaterial, depth);
    assert.equal(proxy.receiveShadow, true);
    const matrix = new THREE.Matrix4();
    assert.deepEqual(
      [0, 1, 2, 3].map((i) => {
        proxy.getMatrixAt(i, matrix);
        return matrix.elements[12];
      }),
      [0, 4, 0.25, 4.25],
    );
    assert.deepEqual(proxy.instanceMatrix.updateRanges, [
      { start: 0, count: 64 },
    ]);
  });
  assert.deepEqual(scene.children, [a, b]);
  a.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0.5, 0, 0));
  a.computeBoundingSphere();
  instances.render(view(), view(4), () => {
    assert.equal(scene.children[2], proxy);
    const matrix = new THREE.Matrix4();
    proxy.getMatrixAt(0, matrix);
    assert.equal(matrix.elements[12], 0.5);
  });
  instances.dispose();
  depth.dispose();
});

test("incompatible, hidden and shadow-only cells stay independent", () => {
  const { scene, instances, cell, material } = fixture();
  const a = cell([0]),
    b = cell([0]),
    c = cell([4]),
    d = cell([0], false),
    e = cell([0], true, material.clone());
  b.visible = false;
  instances.render(view(), view(4), () => {
    assert.deepEqual(scene.children, [a, b, c, d, e]);
    assert.deepEqual(
      scene.children.map((o) => o.visible),
      [true, false, true, true, true],
    );
  });
  instances.dispose();
});

test("a failed draw restores source visibility and growing or releasing a group frees only its proxy", () => {
  const { scene, instances, cell, material } = fixture();
  const a = cell([0]),
    b = cell([0.5]);
  const freed: THREE.Object3D[] = [];
  let sharedDisposals = 0;
  material.addEventListener("dispose", () => sharedDisposals++);
  a.geometry.addEventListener("dispose", () => sharedDisposals++);
  function track() {
    const proxy = scene.children.at(-1) as THREE.InstancedMesh;
    proxy.addEventListener("dispose", () => freed.push(proxy));
    return proxy;
  }
  let first!: THREE.InstancedMesh;
  assert.throws(
    () =>
      instances.render(view(), view(), () => {
        first = track();
        throw Error("failed draw");
      }),
    /failed draw/,
  );
  assert.deepEqual(scene.children, [a, b]);
  assert.ok(a.visible && b.visible);
  const c = cell([0.2]);
  let second!: THREE.InstancedMesh;
  instances.render(view(), view(), () => {
    second = track();
    assert.equal(second.count, 3);
  });
  assert.deepEqual(freed, [first]);
  for (const part of [a, b, c]) instances.unregister(part);
  instances.dispose();
  assert.deepEqual(freed, [first, second]);
  assert.equal(sharedDisposals, 0);
});

test("cell dissolution restores singletons and retires cross-cell draws with and without multi-draw", () => {
  for (const multi of [false, true]) {
    const scene = new THREE.Scene(),
      geo = new THREE.BoxGeometry(),
      mat = new THREE.MeshStandardMaterial();
    const roots = [0, 0, 8, 8].map((tile, i) => {
      const root = new THREE.Group();
      root.userData.renderTileX = tile;
      root.position.x = i * 0.1;
      scene.add(root.add(new THREE.Mesh(geo, mat)));
      return root;
    });
    const batches = createMaterialBatches(scene, roots, multi);
    const counts = () => {
      const result: number[] = [];
      batches.renderVisible(view(), view(), () => {
        for (const obj of scene.children)
          if (obj.visible && obj instanceof THREE.InstancedMesh)
            result.push(obj.count);
      });
      return result;
    };
    assert.deepEqual(counts(), [4]);
    batches.unregister(roots[3]!);
    assert.deepEqual(counts(), [2]);
    assert.equal(roots[2]!.children[0]!.visible, true);
    batches.register(roots[3]!, true);
    batches.update();
    assert.deepEqual(counts(), [4]);
    batches.dispose();
  }
});
