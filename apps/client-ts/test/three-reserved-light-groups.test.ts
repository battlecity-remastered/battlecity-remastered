import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { withPointLightCutoff } from "../src/render/three/point-light-cutoff.js";
import {
  withReservedLightGroups,
  RESERVED_LIGHT_DECAY,
} from "../src/render/three/reserved-light-groups.js";
import { createLightVariantWarmup } from "../src/render/three/light-variant-warmup.js";

test("each group checks every decay and retains the original light and shadow indices", () => {
  const source = withPointLightCutoff(THREE.ShaderChunk.lights_fragment_begin);
  const patched = withReservedLightGroups(source);
  assert.notEqual(patched, source);
  assert.equal(withReservedLightGroups(patched), patched);
  const original = source.slice(
    source.indexOf("#pragma unroll_loop_start"),
    source.indexOf("#pragma unroll_loop_end") +
      "#pragma unroll_loop_end".length,
  );
  assert.ok(patched.includes(`#else\n${original}\n#endif`));
  assert.ok(patched.includes("#if NUM_POINT_LIGHTS == 16"));
  for (let i = 0; i < 16; i += 4) {
    const slots = [i, i + 1, i + 2, i + 3]
      .map((j) => `pointLights[ ${j} ].decay`)
      .join(", ");
    const loop = original
      .replace("i = 0", `i = ${i}`)
      .replace("NUM_POINT_LIGHTS", String(i + 4));
    assert.ok(
      patched.includes(
        `if (any(notEqual(vec4(${slots}), vec4(-1.0)))) {\n${loop}\n}`,
      ),
    );
  }
  const changed = source.replace("int i = 0", "int lightIndex = 0");
  assert.equal(withReservedLightGroups(changed), changed);
});

test("only padding gets the reserved marker as real lights arrive and leave", () => {
  const scene = new THREE.Scene();
  const normal = new THREE.MeshNormalMaterial();
  const pool = createLightVariantWarmup(
    {} as THREE.WebGLRenderer,
    scene,
    new THREE.OrthographicCamera(),
    normal,
  );
  const light = new THREE.PointLight(0xffffff, 0, 0);
  for (const present of [false, true, false]) {
    if (present) scene.add(light);
    else light.removeFromParent();
    pool.update();
    assert.equal(scene.children.at(-1)?.children.length, present ? 15 : 16);
    let count = 0;
    scene.traverseVisible((obj) => {
      if (!(obj instanceof THREE.PointLight)) return;
      count++;
      assert.equal(obj.decay === RESERVED_LIGHT_DECAY, obj !== light);
      if (obj !== light) assert.equal(obj.color.getHex(), 0);
    });
    assert.equal(count, 16);
  }
  pool.dispose();
  normal.dispose();
});
