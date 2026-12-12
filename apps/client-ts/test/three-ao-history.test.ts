import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { enableAOHistory } from "../src/render/three/ao-history.js";
import { specialiseOrthographicAO } from "../src/render/three/orthographic-ao.js";

test("AO history reprojects translations, never reads the active target and starts fresh on cuts", (context) => {
  const camera = new THREE.OrthographicCamera(-5, 5, 3, -3);
  const ao = new GTAOPass(new THREE.Scene(), camera, 64, 32);
  specialiseOrthographicAO(ao, true);
  const uniforms = ao.gtaoMaterial.uniforms;
  let fail = false;
  const frames: THREE.WebGLRenderTarget[] = [];
  context.mock.method(ao, "render", () => {
    assert.notEqual(ao.gtaoRenderTarget.texture, uniforms.previousAO!.value);
    assert.equal(
      ao.pdMaterial.uniforms.tDiffuse!.value,
      ao.gtaoRenderTarget.texture,
    );
    if (fail) throw Error("failed pass");
    frames.push(ao.gtaoRenderTarget);
  });
  let time = 0;
  context.mock.method(performance, "now", () => time);
  const invalidate = enableAOHistory(ao, camera);
  const target = new THREE.WebGLRenderTarget();
  const step = () => {
    time += 17;
    ao.render({} as THREE.WebGLRenderer, target, target, 0, false);
    return uniforms.historyPhase!.value;
  };
  assert.equal(step(), -1);
  camera.position.set(0.5, 0.25, 0.125);
  assert.equal(step(), 0);
  assert.deepEqual(uniforms.historyShift!.value.toArray(), [
    0.05,
    1 / 24,
    0.125,
  ]);
  assert.equal(step(), 1);
  assert.equal(frames[0], frames[2]);
  assert.notEqual(frames[0], frames[1]);
  invalidate!();
  assert.equal(step(), -1);
  camera.position.x += 2;
  assert.equal(step(), -1);
  camera.zoom = 2;
  camera.updateProjectionMatrix();
  assert.equal(step(), -1);
  camera.rotation.z = 0.4;
  assert.equal(step(), -1);
  ao.setSize(128, 64);
  assert.equal(step(), -1);
  assert.equal(ao.gtaoRenderTarget.width, 128);
  time += 200;
  assert.equal(step(), -1);
  fail = true;
  assert.throws(step, /failed pass/);
  fail = false;
  assert.equal(step(), -1);
  const disposed = new Set();
  for (const t of new Set(frames))
    t.addEventListener("dispose", () => disposed.add(t));
  ao.dispose();
  target.dispose();
  assert.equal(disposed.size, 2);
});

test("AO history keeps the original pass on unsupported shader layouts", () => {
  const camera = new THREE.OrthographicCamera();
  const ao = new GTAOPass(new THREE.Scene(), camera, 32, 32);
  const render = ao.render;
  enableAOHistory(ao, camera);
  assert.equal(ao.render, render);
  specialiseOrthographicAO(ao, true);
  ao.gtaoMaterial.fragmentShader = "";
  enableAOHistory(ao, camera);
  assert.equal(ao.render, render);
  ao.dispose();
});
