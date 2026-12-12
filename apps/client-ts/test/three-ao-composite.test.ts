import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { combineAOOutput } from "../src/render/three/ao-composite.js";

test("AO uses one composite draw, follows resizing and restores the pass on failure", (context) => {
  const ao = new GTAOPass(new THREE.Scene(), new THREE.OrthographicCamera());
  const original = ao.copyMaterial;
  const target = new THREE.WebGLRenderTarget();
  let combined: THREE.ShaderMaterial | undefined;
  let fail = false;
  context.mock.method(ao, "render", () => {
    assert.equal(ao.output, GTAOPass.OUTPUT.Diffuse);
    combined ??= ao.copyMaterial;
    assert.equal(ao.copyMaterial, combined);
    assert.notEqual(combined, original);
    assert.equal(combined.uniforms.occlusion!.value, ao.pdRenderTarget.texture);
    assert.equal(combined.uniforms.intensity!.value, ao.blendIntensity);
    assert.match(
      combined.fragmentShader,
      /texel \* vec4\(mix\(vec3\(1\.\), ao.rgb, intensity\), ao.a\)/,
    );
    if (fail) throw Error("draw failed");
  });
  combineAOOutput(ao);
  const draw = () =>
    ao.render({} as THREE.WebGLRenderer, target, target, 0, false);
  draw();
  assert.equal(ao.copyMaterial, original);
  assert.equal(ao.output, GTAOPass.OUTPUT.Default);
  ao.setSize(513, 309);
  ao.blendIntensity = 0.72;
  fail = true;
  assert.throws(draw, /draw failed/);
  assert.equal(ao.copyMaterial, original);
  assert.equal(ao.output, GTAOPass.OUTPUT.Default);
  let disposed = 0;
  combined!.addEventListener("dispose", () => disposed++);
  ao.dispose();
  target.dispose();
  assert.equal(disposed, 1);
});

test("AO diagnostic views, screen output and unknown copy shaders retain the native path", (context) => {
  const ao = new GTAOPass(new THREE.Scene(), new THREE.OrthographicCamera());
  const target = new THREE.WebGLRenderTarget();
  const original = ao.copyMaterial;
  const outputs: number[] = [];
  context.mock.method(ao, "render", () => {
    assert.equal(ao.copyMaterial, original);
    outputs.push(ao.output);
  });
  const draw = () =>
    ao.render({} as THREE.WebGLRenderer, target, target, 0, false);
  const source = original.fragmentShader;
  original.fragmentShader = "";
  combineAOOutput(ao);
  draw();
  original.fragmentShader = source;
  combineAOOutput(ao);
  ao.output = GTAOPass.OUTPUT.Denoise;
  draw();
  ao.output = GTAOPass.OUTPUT.Default;
  ao.renderToScreen = true;
  draw();
  assert.deepEqual(outputs, [
    GTAOPass.OUTPUT.Default,
    GTAOPass.OUTPUT.Denoise,
    GTAOPass.OUTPUT.Default,
  ]);
  ao.dispose();
  target.dispose();
});
