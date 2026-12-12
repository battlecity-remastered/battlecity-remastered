import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { separateNormalVariants } from "../src/render/three/ao-normal-variants.js";
import { createTankCloak } from "../src/render/three/tank-cloak.js";

test("cloak warmup covers hidden parts and restores the current state on failure", () => {
  const solid = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), [
    solid,
    solid.clone(),
    solid.clone(),
  ]);
  mesh.visible = false;
  mesh.material[1]!.map = new THREE.Texture();
  mesh.material[2]!.transparent = true;
  const cloak = createTankCloak(mesh);
  assert.deepEqual(
    mesh.material.map((m) => m.forceSinglePass),
    [true, false, false],
  );
  assert.equal(solid.transparent, false);
  const world = new THREE.Scene(),
    camera = new THREE.Camera(),
    buffer = new THREE.WebGLRenderTarget();
  let current: THREE.WebGLRenderTarget | null = null;
  for (const active of [false, true]) {
    cloak.update(active);
    const renderer = {
      getRenderTarget: () => current,
      setRenderTarget: (target: THREE.WebGLRenderTarget | null) => {
        current = target;
      },
      compile: (
        root: THREE.Object3D,
        view: THREE.Camera,
        scene: THREE.Scene,
      ) => {
        assert.equal(root, mesh);
        assert.equal(view, camera);
        assert.equal(scene, world);
        assert.equal(current, buffer);
        assert.equal(mesh.material[0]!.forceSinglePass, active);
        throw Error("compile failed");
      },
    } as unknown as THREE.WebGLRenderer;
    assert.throws(
      () => cloak.prepareAlternate(renderer, camera, world, buffer),
      /compile failed/,
    );
    assert.equal(current, null);
    assert.equal(mesh.material[0]!.forceSinglePass, !active);
    assert.equal(mesh.material[0]!.opacity, active ? 0.24 : 1);
    assert.equal(mesh.material[0]!.depthWrite, !active);
  }
  cloak.dispose();
  buffer.dispose();
});

test("AO caches separate layouts, retains terrain hooks and releases every variant", (context) => {
  const scene = new THREE.Scene(),
    camera = new THREE.OrthographicCamera(),
    target = new THREE.WebGLRenderTarget();
  const ao = new GTAOPass(scene, camera);
  const normal = Object.assign(ao.normalMaterial, {
    defaultAttributeValues: { terrainKind: [0] },
  });
  normal.onBeforeCompile = () => {};
  normal.customProgramCacheKey = () => "terrain";
  const plain = new THREE.Mesh(),
    inst = new THREE.InstancedMesh(plain.geometry, plain.material, 1),
    colored = new THREE.InstancedMesh(plain.geometry, plain.material, 1),
    batch = new THREE.BatchedMesh(1, 3, 3, plain.material);
  colored.setColorAt(0, new THREE.Color(0xffaa00));
  const seen: THREE.Material[] = [];
  const submit: THREE.WebGLRenderer["renderBufferDirect"] = (
    _camera,
    _scene,
    _geometry,
    material,
  ) => {
    seen.push(material);
  };
  const renderer = { renderBufferDirect: submit } as THREE.WebGLRenderer;
  context.mock.method(ao, "render", () => {
    for (const object of [plain, inst, batch, colored, inst])
      renderer.renderBufferDirect(
        camera,
        scene,
        plain.geometry,
        normal,
        object,
        plain.geometry.drawRange,
      );
    renderer.renderBufferDirect(
      camera,
      scene,
      plain.geometry,
      plain.material,
      inst,
      plain.geometry.drawRange,
    );
    throw Error("draw failed");
  });
  separateNormalVariants(ao);
  for (let i = 0; i < 2; i++) {
    assert.throws(
      () => ao.render(renderer, target, target, 0, false),
      /draw failed/,
    );
    assert.equal(renderer.renderBufferDirect, submit);
  }
  assert.equal(seen[0], normal);
  assert.equal(new Set(seen.slice(0, 4)).size, 4);
  assert.equal(seen[1], seen[4]);
  assert.equal(seen[5], plain.material);
  let disposed = 0;
  for (const i of [1, 2, 3]) {
    const variant = seen[i]!;
    assert.equal(variant, seen[i + 6]);
    assert.equal(variant.onBeforeCompile, normal.onBeforeCompile);
    assert.equal(variant.customProgramCacheKey(), "terrain");
    assert.equal(
      Reflect.get(variant, "defaultAttributeValues"),
      normal.defaultAttributeValues,
    );
    variant.addEventListener("dispose", () => disposed++);
  }
  ao.dispose();
  target.dispose();
  inst.dispose();
  colored.dispose();
  batch.dispose();
  assert.equal(disposed, 3);
});
