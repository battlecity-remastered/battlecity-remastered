import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { collectCityMeshes, prepareCityModels } from "../src/render/three/prepare-city-models.js";

test("city preparation shares uploads across clones, including hidden batch sources", () => {
    const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
    const first = new THREE.Mesh(geometry, material), other = first.clone();
    const separate = new THREE.Mesh(geometry, material.clone());
    first.visible = false;
    const roots = [new THREE.Group(), new THREE.Group()];
    roots[0]!.add(first, separate); roots[1]!.add(other);
    assert.equal(collectCityMeshes(roots).length, 2);
    assert.equal(first.parent, roots[0]);
    assert.equal(first.visible, false);
});

test("preparation restores the render target and shadow state if an upload fails", async () => {
    const scene = new THREE.Scene(), camera = new THREE.Camera();
    const root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    scene.add(root, new THREE.DirectionalLight());
    const originalTarget = new THREE.WebGLRenderTarget();
    let target: THREE.WebGLRenderTarget | null = originalTarget;
    const renderer = {
        shadowMap: { needsUpdate: true },
        compileAsync: async () => {},
        getRenderTarget: () => target,
        setRenderTarget: (value: THREE.WebGLRenderTarget | null) => { target = value; },
        render: () => { throw new Error("upload failed"); }
    };
    await assert.rejects(prepareCityModels(renderer as unknown as THREE.WebGLRenderer, scene, camera, [root]), /upload failed/);
    assert.equal(target, originalTarget);
    assert.equal(renderer.shadowMap.needsUpdate, true);
    assert.equal(root.parent, scene);
    assert.equal(scene.children.length, 2);
});

test("city preparation warms instanced shadows with the battlefield light count", async () => {
    const world = new THREE.Scene(), camera = new THREE.Camera();
    const geometry = new THREE.BoxGeometry();
    const singleSided = new THREE.MeshStandardMaterial();
    const doubleSided = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
    for (const material of [singleSided, doubleSided, singleSided]) {
        const building = new THREE.InstancedMesh(geometry, material, 4);
        building.castShadow = true;
        world.add(building);
    }
    const lights = [new THREE.PointLight(), new THREE.PointLight(), new THREE.PointLight()];
    lights[2]!.visible = false;
    world.add(...lights);
    let samplesDisposed = 0;
    const renderer = {
        shadowMap: { needsUpdate: false },
        compileAsync: async () => {},
        getRenderTarget: () => null,
        setRenderTarget: () => {},
        render: (scene: THREE.Scene) => {
            const samples = scene.children.filter(object => object instanceof THREE.InstancedMesh);
            assert.deepEqual(samples.map(sample => (sample.material as THREE.Material).side), [THREE.FrontSide, THREE.DoubleSide]);
            assert.ok(samples.every(sample => sample.castShadow && !sample.frustumCulled && sample.count === 1));
            // WebGLShadowMap reuses its depth material even when the caster side changes.
            const depth = new THREE.MeshDepthMaterial();
            for (const sample of samples) {
                const version = depth.version;
                sample.onBeforeShadow(renderer, scene, camera, camera, geometry, depth, new THREE.Group());
                assert.equal(depth.version, version + 1, "each side requests its own program lookup");
            }
            depth.dispose();
            assert.equal(scene.children.filter(object => object instanceof THREE.PointLight).length, 2);
            assert.equal(renderer.shadowMap.needsUpdate, true);
            for (const sample of samples) sample.addEventListener("dispose", () => { samplesDisposed++; });
        }
    } as unknown as THREE.WebGLRenderer;

    await prepareCityModels(renderer, world, camera, []);
    assert.equal(samplesDisposed, 2);
    assert.ok(lights.every(light => light.parent === world));
    for (const child of world.children) if (child instanceof THREE.InstancedMesh) child.dispose();
    geometry.dispose();
    singleSided.dispose();
    doubleSided.dispose();
});
