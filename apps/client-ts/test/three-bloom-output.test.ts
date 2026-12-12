import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { createHeatOutputPass } from "../src/render/three/heat-pass.js";

test("heat samples the five-mip composite at each scene coordinate only after successful bloom", (context) => {
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(1280, 720),
    0.3,
    0.18,
    0.72,
  );
  const target = new THREE.WebGLRenderTarget();
  const renderer = {} as THREE.WebGLRenderer;
  const blends: boolean[] = [],
    reads: boolean[] = [];
  let fail = false;
  context.mock.method(bloom, "render", () => {
    blends.push(bloom.blendMaterial.visible);
    if (fail) throw Error("failed bloom");
  });
  context.mock.method(
    OutputPass.prototype,
    "render",
    function (this: OutputPass) {
      reads.push(this.uniforms.combineBloom!.value);
      assert.equal(
        this.uniforms.bloomMap!.value,
        bloom.renderTargetsHorizontal[0]!.texture,
      );
    },
  );
  const output = createHeatOutputPass(bloom);
  const draw = (mask = false) =>
    bloom.render(renderer, target, target, 0, mask);
  const finish = () => output.render(renderer, target, target, 0, false);
  try {
    assert.equal(bloom.nMips, 5);
    assert.match(output.material.fragmentShader, /sceneAt\(vUv\+turbulence/);
    assert.match(output.material.fragmentShader, /sceneAt\(vUv-vec2/);
    assert.match(
      output.material.fragmentShader,
      /hdrHalf\(scene\+textureLod\(bloomMap/,
    );
    draw();
    assert.equal(bloom.blendMaterial.visible, true);
    finish();
    finish();
    bloom.setSize(753, 411);
    draw();
    finish();
    draw(true);
    finish();
    output.enabled = false;
    draw();
    output.enabled = true;
    bloom.renderToScreen = true;
    draw();
    bloom.renderToScreen = false;
    fail = true;
    assert.throws(() => draw(), /failed bloom/);
    assert.equal(bloom.blendMaterial.visible, true);
    finish();
    assert.deepEqual(blends, [false, false, true, true, true, false]);
    assert.deepEqual(reads, [true, false, true, false, false]);
  } finally {
    output.dispose();
    bloom.dispose();
    target.dispose();
  }
});
