import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { MultisampleScenePass } from "../src/render/three/multisample-scene-pass.js";
import { createMaterialBatches } from "../src/render/three/material-batches.js";
import { matchBatchColorTexture } from "../src/render/three/building-depth.js";
import { applySurfaceFinish } from "../src/render/three/surface-finish.js";

test("solid building draws of any size prime depth, once after shadows", (context) => {
  const scene = new THREE.Scene(),
    camera = new THREE.Camera(),
    shadow = new THREE.Camera();
  const root = new THREE.Group();
  scene.add(root);
  function part(
    name: string,
    size = 24,
  ): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
    const material = new THREE.MeshStandardMaterial({
      name,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1, size, size),
      material,
    );
    root.add(mesh);
    return mesh;
  }
  const shell = part("shell"),
    paint = part("Paint"),
    wall = part("wall", 1),
    wire = part("wire", 1),
    clipped = part("clipped", 1),
    masked = part("mask");
  wire.material.wireframe = true;
  clipped.material.clippingPlanes = [new THREE.Plane()];
  wall.geometry = wall.geometry.toNonIndexed();
  wall.position.x = 3;
  masked.material.alphaTest = 0.5;
  shell.position.x = 5;
  applySurfaceFinish(root);
  const batches = createMaterialBatches(scene, [root]);
  const other = part("other");
  const opaque = [shell, paint, wall, wire, clipped, masked, other].map(
    (object) => ({
      object,
      geometry: object.geometry,
      material: object.material,
      group: null,
    }),
  );
  const pass = new MultisampleScenePass(scene, camera);
  const draws: string[] = [];
  const submit = (
    cam: THREE.Camera,
    _scene: THREE.Scene,
    _geometry: THREE.BufferGeometry,
    material: THREE.Material,
    object: THREE.Object3D,
  ) => {
    if (!material.colorWrite) {
      assert.ok(object === shell || object === wall);
      assert.equal(
        object.modelViewMatrix.elements[12],
        object === shell ? 5 : 3,
      );
      assert.equal(material.side, THREE.DoubleSide);
      draws.push(object === shell ? "shell" : "wall");
    } else draws.push(cam === shadow ? "shadow" : "colour");
  };
  const renderer = {
    renderBufferDirect: submit,
    renderLists: { get: () => ({ opaque }) },
  } as unknown as THREE.WebGLRenderer;
  context.mock.method(RenderPass.prototype, "render", () => {
    for (const cam of [shadow, camera, camera])
      renderer.renderBufferDirect(
        cam,
        scene,
        shell.geometry,
        shell.material,
        shell,
        shell.geometry.drawRange,
      );
  });
  const target = new THREE.WebGLRenderTarget(1, 1, { samples: 4 });
  try {
    pass.render(renderer, target, target, 0, false);
    assert.deepEqual(draws, ["shadow", "shell", "wall", "colour", "colour"]);
    assert.equal(renderer.renderBufferDirect, submit);
    scene.overrideMaterial = new THREE.MeshNormalMaterial();
    draws.length = 0;
    pass.render(renderer, target, target, 0, false);
    assert.deepEqual(draws, ["shadow", "colour", "colour"]);
    assert.equal(renderer.renderBufferDirect, submit);
  } finally {
    pass.dispose();
    target.dispose();
    batches.dispose();
  }
});

test("loading compiles regular and instanced depth draws with world lighting", async () => {
  const scene = new THREE.Scene(),
    camera = new THREE.Camera();
  const pass = new MultisampleScenePass(scene, camera);
  let checked = false;
  const renderer = {
    async compileAsync(
      samples: THREE.Group,
      view: THREE.Camera,
      world: THREE.Scene,
    ) {
      assert.equal(view, camera);
      assert.equal(world, scene);
      const [mesh, instances] = samples.children;
      assert.ok(
        mesh instanceof THREE.Mesh && !(mesh instanceof THREE.InstancedMesh),
      );
      assert.ok(instances instanceof THREE.InstancedMesh);
      assert.notEqual(mesh.material, instances.material);
      assert.equal(instances.material.colorWrite, false);
      assert.equal(instances.material.side, mesh.material.side);
      assert.ok(mesh.geometry.hasAttribute("position"));
      assert.ok(mesh.geometry.hasAttribute("normal"));
      assert.equal(mesh.material.colorWrite, false);
      checked = true;
    },
  } as unknown as THREE.WebGLRenderer;
  try {
    await pass.prepareDepth(renderer);
    assert.ok(checked);
  } finally {
    pass.dispose();
  }
});

test("multi-draw colour state follows Three's lazy texture without changing the prototype", () => {
  const scene = new THREE.Scene(),
    root = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
  const first = new THREE.BoxGeometry(),
    second = first.clone();
  root.add(new THREE.Mesh(first, material), new THREE.Mesh(second, material));
  scene.add(root);
  const batches = createMaterialBatches(scene, [root]);
  const batch = scene.children.find((obj) => obj instanceof THREE.BatchedMesh);
  assert.ok(batch instanceof THREE.BatchedMesh);
  assert.equal(Reflect.get(batch, "colorTexture"), null);
  batch.setColorAt(0, new THREE.Color(0x123456));
  const texture = Reflect.get(batch, "colorTexture");
  assert.ok(texture instanceof THREE.DataTexture);
  assert.equal(texture, Reflect.get(batch, "_colorsTexture"));
  const other = new THREE.BatchedMesh(1, 3, 3, material);
  const native = new THREE.Texture();
  Object.defineProperty(other, "colorTexture", { value: native });
  matchBatchColorTexture(other);
  assert.equal(Reflect.get(other, "colorTexture"), native);
  batches.dispose();
  other.dispose();
  native.dispose();
  first.dispose();
  second.dispose();
  material.dispose();
});

test("building shadows share depth by layout, skip cutouts and release variants once", () => {
  const scene = new THREE.Scene(),
    root = new THREE.Group();
  const solid = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
  const cutout = solid.clone();
  cutout.alphaTest = 0.5;
  const geometry = new THREE.BoxGeometry(),
    other = geometry.clone();
  function pair(material: THREE.Material, second = geometry, order = 0) {
    for (const shape of [geometry, second]) {
      const mesh = new THREE.Mesh(shape, material);
      mesh.castShadow = true;
      mesh.renderOrder = order;
      root.add(mesh);
    }
  }
  pair(solid);
  pair(solid, geometry, 1);
  pair(solid, other, 2);
  pair(cutout);
  scene.add(root);
  const batches = createMaterialBatches(scene, [root]);
  const cells = scene.children.filter(
    (obj) => obj instanceof THREE.InstancedMesh,
  );
  const multi = scene.children.find((obj) => obj instanceof THREE.BatchedMesh);
  assert.equal(cells.length, 3);
  const depth = cells[0]!.customDepthMaterial;
  assert.ok(depth instanceof THREE.MeshDepthMaterial);
  assert.equal(depth.side, THREE.DoubleSide);
  assert.equal(cells[1]!.customDepthMaterial, depth);
  assert.equal(cells[2]!.customDepthMaterial, undefined);
  assert.ok(multi?.customDepthMaterial instanceof THREE.MeshDepthMaterial);
  assert.notEqual(multi.customDepthMaterial, depth);
  let disposed = 0;
  for (const variant of [depth, multi.customDepthMaterial])
    variant.addEventListener("dispose", () => disposed++);
  batches.dispose();
  assert.equal(disposed, 2);
  geometry.dispose();
  other.dispose();
  solid.dispose();
  cutout.dispose();
});
