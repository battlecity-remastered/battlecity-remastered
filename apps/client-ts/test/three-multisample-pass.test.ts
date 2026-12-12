import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { MultisampleScenePass } from "../src/render/three/multisample-scene-pass.js";
import { specialiseOrthographicAO } from "../src/render/three/orthographic-ao.js";

test("scene resolves directly into the 4x HDR composer buffer across frames and resize", context => {
    const renderer = {
        getPixelRatio: () => 1, getSize: (size: THREE.Vector2) => size.set(521, 377),
        getRenderTarget: () => null, setRenderTarget: () => {}
    } as unknown as THREE.WebGLRenderer;
    const target = new THREE.WebGLRenderTarget(521, 377, { type: THREE.HalfFloatType, samples: 4, resolveDepthBuffer: false });
    const composer = new EffectComposer(renderer, target);
    composer.writeBuffer.samples = 0; composer.writeBuffer.depthBuffer = false;
    const scene = new THREE.Scene(), camera = new THREE.Camera();
    const pass = new MultisampleScenePass(scene, camera), ao = new GTAOPass(scene, camera), output = new OutputPass();
    const sources: THREE.WebGLRenderTarget[] = [];
    context.mock.method(RenderPass.prototype, "render", (_renderer, _write, read) => { sources.push(read); });
    context.mock.method(ao, "render", (_renderer, write, read) => {
        assert.equal(read.samples, 4); assert.equal(write.samples, 0); assert.equal(write.depthBuffer, false);
        assert.equal(read.texture.type, THREE.HalfFloatType); assert.equal(write.texture.type, THREE.HalfFloatType);
    });
    context.mock.method(output, "render", (_renderer, _write, read) => { assert.equal(read.samples, 0); });
    composer.addPass(pass); composer.addPass(ao); composer.addPass(output);
    try {
        const original = composer.readBuffer;
        for (const [width, height] of [[521, 377], [1440, 900]]) {
            composer.setSize(width!, height!);
            composer.render(1 / 60); composer.render(1 / 60);
            assert.equal(composer.readBuffer, original, "two post-processing swaps preserve next frame's MSAA scene buffer");
            assert.equal(sources.at(-1), original, "no intermediary scene target or HDR copy");
            assert.equal(original.width, width); assert.equal(original.height, height);
            assert.equal(original.samples, 4); assert.equal(original.resolveDepthBuffer, false);
        }
        assert.equal(sources.length, 4);
        assert.throws(() => pass.render(renderer, composer.writeBuffer, composer.writeBuffer, 0, false), /4x MSAA/);
        pass.renderToScreen = true; pass.render(renderer, composer.writeBuffer, composer.writeBuffer, 0, false);
        assert.equal(sources.length, 5, "native screen rendering remains supported");
    } finally { ao.dispose(); output.dispose(); composer.dispose(); }
});

test("AO projects depth samples with the diagonal matrix on the gameplay camera", () => {
    const scene = new THREE.Scene();
    const ortho = new GTAOPass(scene, new THREE.OrthographicCamera());
    const perspective = new GTAOPass(scene, new THREE.PerspectiveCamera());
    try {
        const original = perspective.gtaoMaterial.fragmentShader;
        specialiseOrthographicAO(ortho, true);
        specialiseOrthographicAO(perspective, true);
        assert.match(ortho.gtaoMaterial.fragmentShader, /sampleViewPos\.xy \* projectionScale/);
        assert.doesNotMatch(ortho.gtaoMaterial.fragmentShader, /sampleClipPos\.xy \/ sampleClipPos\.w/);
        assert.equal(perspective.gtaoMaterial.fragmentShader, original);
        assert.equal(ortho.gtaoMaterial.defines.SAMPLES, perspective.gtaoMaterial.defines.SAMPLES);
        assert.match(ortho.gtaoMaterial.fragmentShader, /viewDelta = vec3\(sampleViewOffset\.xy,/);
        assert.match(ortho.gtaoMaterial.fragmentShader, /viewDelta = vec3\(-sampleViewOffset\.xy,/);
        assert.doesNotMatch(ortho.gtaoMaterial.fragmentShader, /sampleSceneViewPos - viewPos/);
        assert.equal(ortho.gtaoRenderTarget.texture.format, THREE.RedFormat);
        assert.equal(ortho.gtaoRenderTarget.texture.type, THREE.HalfFloatType);
        assert.equal(ortho.pdRenderTarget.texture.format, THREE.RGBAFormat);
        assert.equal(perspective.gtaoRenderTarget.texture.format, THREE.RGBAFormat);
        assert.equal(ortho.pdMaterial.fragmentShader.match(/(?:texel|sampleTexel)\.rrr/g)?.length, 3);
        assert.doesNotMatch(ortho.pdMaterial.fragmentShader, /(?:texel|sampleTexel)\.rgb/);
    } finally {
        ortho.dispose();
        perspective.dispose();
    }
});

test("unrecognised AO shader layouts retain full colour storage and both native horizon calculations", () => {
    const ao = new GTAOPass(new THREE.Scene(), new THREE.OrthographicCamera());
    try {
        ao.pdMaterial.fragmentShader = ao.pdMaterial.fragmentShader.replace("sampleTexel.rgb", "sampleTexel.xyz");
        ao.gtaoMaterial.fragmentShader = ao.gtaoMaterial.fragmentShader.replace("vec3 viewDelta =", "vec3 viewDelta=");
        specialiseOrthographicAO(ao, true);
        assert.equal(ao.gtaoRenderTarget.texture.format, THREE.RGBAFormat);
        assert.doesNotMatch(ao.pdMaterial.fragmentShader, /\.rrr/);
        assert.equal(ao.gtaoMaterial.fragmentShader.match(/sampleSceneViewPos - viewPos/g)?.length, 2);
    } finally { ao.dispose(); }
});

test("AO retains its RGBA intermediate when single-channel float rendering is unavailable", () => {
    const ao = new GTAOPass(new THREE.Scene(), new THREE.OrthographicCamera());
    try {
        specialiseOrthographicAO(ao, false);
        assert.equal(ao.gtaoRenderTarget.texture.format, THREE.RGBAFormat);
        assert.match(ao.pdMaterial.fragmentShader, /sampleTexel\.rgb/);
        assert.match(ao.gtaoMaterial.fragmentShader, /viewDelta = vec3\(sampleViewOffset\.xy,/);
    } finally { ao.dispose(); }
});
