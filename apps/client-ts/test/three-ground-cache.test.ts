import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import {
  createGroundCache,
  exposedStrips,
} from "../src/render/three/ground-cache.js";

test("scrolling the ground cache replaces exactly the entering tiles through zero and both wrap directions", () => {
  for (let prev = -33; prev <= 33; prev++)
    for (let next = -33; next <= 33; next++) {
      const actual = exposedStrips(prev, next).flatMap(([start, width]) =>
        Array.from({ length: width }, (_, i) => start + i),
      );
      const expected = Array.from({ length: 32 }, (_, i) => next + i)
        .filter((tile) => tile < prev || tile >= prev + 32)
        .map((tile) => THREE.MathUtils.euclideanModulo(tile, 32));
      assert.deepEqual(actual.sort(), expected.sort());
    }
});

test("terrain fills on arrival, updates only strips, and refills on teleport", () => {
  const cache = createGroundCache();
  const original = new THREE.WebGLRenderTarget();
  let active = original;
  const draws: number[][] = [];
  const renderer = {
    extensions: { has: () => true },
    getRenderTarget: () => active,
    setRenderTarget: (target: THREE.WebGLRenderTarget) => {
      active = target;
    },
    render: () => {
      assert.ok(active.scissorTest);
      draws.push(active.scissor.toArray());
    },
  } as unknown as THREE.WebGLRenderer;
  cache.update(renderer, -16, 16);
  cache.update(renderer, -15.01, 16.99);
  assert.deepEqual(draws, [[0, 0, 2048, 2048]]);
  cache.update(renderer, -15, 15);
  assert.deepEqual(draws.slice(1), [
    [0, 0, 64, 2048],
    [0, 1984, 2048, 64],
  ]);
  cache.update(renderer, 73, -180);
  assert.equal(draws.length, 4);
  assert.deepEqual(draws[3], draws[0]);
  assert.equal(active, original);
  assert.deepEqual(cache.uniforms.groundOrigin.value.toArray(), [57, -196]);
  cache.dispose();
  original.dispose();
});

test("context loss and failed refreshes invalidate the cache and restore the active target", () => {
  const cache = createGroundCache();
  const original = new THREE.WebGLRenderTarget();
  let active = original;
  let supported = false,
    failed = false;
  const draws: number[] = [];
  const renderer = {
    extensions: { has: () => supported },
    getRenderTarget: () => active,
    setRenderTarget: (target: THREE.WebGLRenderTarget) => {
      active = target;
    },
    render: () => {
      draws.push(active.scissor.z);
      if (failed) throw Error("draw failure");
    },
  } as unknown as THREE.WebGLRenderer;
  cache.update(renderer, 16, 16);
  assert.equal(cache.uniforms.groundSpan.value, 0);
  supported = true;
  cache.update(renderer, 16, 16);
  cache.invalidate();
  cache.update(renderer, 16, 16);
  failed = true;
  assert.throws(() => cache.update(renderer, 17, 16), /draw failure/);
  assert.equal(active, original);
  assert.equal(cache.uniforms.groundSpan.value, 0);
  failed = false;
  cache.update(renderer, 17, 16);
  assert.deepEqual(draws, [2048, 2048, 64, 2048]);
  cache.dispose();
  original.dispose();
});
