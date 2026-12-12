import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Box3, Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

for (const [model, height] of [
  ["tank", 0.49875],
  ["mayor-tank", 0.616],
] as const) {
  test(`${model} keeps the two small amber lamps and the original model bounds`, async () => {
    const bytes = await readFile(
      new URL(
        `../public/assets/models/battlecity-${model}.glb`,
        import.meta.url,
      ),
    );
    const { scene } = await new GLTFLoader().parseAsync(
      Uint8Array.from(bytes).buffer,
      "",
    );
    const size = new Box3().setFromObject(scene, true).getSize(new Vector3());
    assert.ok(size.distanceTo(new Vector3(0.6755, height, 0.679)) < 1e-5);

    const lamps = scene.getObjectByName("Amber_circular_lamps");
    assert.ok(lamps instanceof Mesh);
    assert.equal(lamps.material.name, "Amber circular lamps");
    assert.ok(lamps.material.emissiveIntensity > 0);
    const { index, attributes } = lamps.geometry;
    assert.ok(index && index.count > 0 && index.count <= 448 * 3);
    const halves = [new Box3(), new Box3()];
    const vertex = new Vector3();
    for (const id of index.array) {
      vertex
        .fromBufferAttribute(attributes.position, id)
        .applyMatrix4(lamps.matrixWorld);
      halves[vertex.x < 0 ? 0 : 1]!.expandByPoint(vertex);
    }
    for (const box of halves) {
      assert.ok(
        box.getSize(size).distanceTo(new Vector3(0.063, 0.0448, 0.035)) < 1e-5,
      );
      assert.ok(Math.abs(Math.abs(box.getCenter(vertex).x) - 0.154) < 1e-5);
    }
  });
}
