import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { makeKnownEnvelope, type KnownTypedEventEnvelope } from "@battlecity/protocol";
import { applyServerEvent } from "../src/app/network-events.js";
import { createClientState } from "../src/app/state.js";
import { createDeployedDefense, DEPLOYED_DEFENSE_RADIUS } from "../src/render/three/deployed-defense.js";
import { createLiveWorld } from "../src/render/three/live-world.js";

function frustumAt(x: number) {
    const camera = new THREE.OrthographicCamera(-4, 4, 4, -4, 0.1, 40);
    camera.position.set(x, 1, 8);
    camera.updateMatrixWorld();
    return new THREE.Frustum().setFromProjectionMatrix(
        camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse)
    );
}

const near = frustumAt(0),
    far = frustumAt(90);
const away = { camera: far, shadow: far };

function testWorld() {
    const scene = new THREE.Scene(),
        template = new THREE.Group(),
        head = new THREE.Group();
    scene.matrixAutoUpdate = false;
    head.userData.role = head.name = "defense-head";
    const gun = new THREE.Mesh(
        new THREE.BoxGeometry(),
        new THREE.MeshStandardMaterial({ emissive: 0xff7700, emissiveIntensity: 2.2 })
    );
    gun.userData.role = gun.name = "defense-gun";
    gun.position.z = -0.25;
    head.add(gun);
    template.add(head);
    const destroyed: THREE.Object3D[] = [];
    const world = createLiveWorld(
        scene,
        template,
        new Map(),
        template,
        () => template,
        () => {},
        () => {},
        (model) => {
            destroyed.push(model);
            return true;
        }
    );
    return { scene, world, destroyed };
}

function pose(model: THREE.Object3D) {
    const head = model.getObjectByName("defense-head")!;
    const gun = model.getObjectByName("defense-gun") as THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
    return [
        model.userData.deploymentProgress,
        model.children[0]!.scale.y,
        head.rotation.y,
        head.scale.y,
        gun.position.z,
        gun.material.emissiveIntensity
    ];
}

test("a live tower faces the fired round on its first frame, even if the round already resolved", () => {
    const state = createClientState(), { scene, world } = testWorld();
    const deliver = (event: KnownTypedEventEnvelope): void => {
        world.observe(event);
        applyServerEvent(state, event);
    };
    const hull = { id: "tower", health: 100, maxHealth: 100 };
    deliver(makeKnownEnvelope("defense.spawn", 1, { ...hull, cityId: 1, tileX: 256, tileY: 256, type: 9, orientation: 0 }));
    world.update(state, 1 / 60);
    for (const direction of [0, 16, 24, 8, 31]) {
        const heading = (direction + 8) % 32;
        deliver(makeKnownEnvelope("defense.update", 2, { ...hull, orientation: heading }));
        deliver(makeKnownEnvelope("bullet.fired", 3, { id: "shell", ownerId: hull.id, city: 1, type: 0, speed: 800, direction, position: { x: 0, y: 0 } }));
        deliver(makeKnownEnvelope("bullet.resolved", 4, { id: "shell", reason: "hit_terrain" }));
        deliver(makeKnownEnvelope("defense.update", 5, { ...hull, orientation: (heading + 4) % 32 }));
        world.update(state, 1 / 60);
        const head = scene.getObjectByName("defense-head")!;
        const yaw = head.rotation.y, expected = -heading * Math.PI / 16;
        assert.ok(Math.abs(Math.atan2(Math.sin(yaw - expected), Math.cos(yaw - expected))) < 1e-8);
        world.update(state, 1 / 60);
        assert.notEqual(head.rotation.y, yaw, "tracking resumes on the following frame");
    }
});

test("a culled tower maintains the exact firing pose for its first shadow, camera frame, and destruction", (t) => {
    const state = createClientState(),
        reference = testWorld(),
        culled = testWorld();
    const defense = {
        id: "tower",
        type: 9,
        cityId: 0,
        ownerId: "mayor",
        tileX: 256,
        tileY: 256,
        orientation: 0,
        health: 100,
        maxHealth: 100
    };
    const tick = (dt: number, view = away) => {
        reference.world.update(state, dt);
        culled.world.update(state, dt, view);
        reference.scene.updateMatrixWorld();
        culled.scene.updateMatrixWorld();
    };
    tick(0);
    state.defenses.set(defense.id, defense);
    tick(0.1, { camera: near, shadow: far });
    const model = culled.scene.children[0]!,
        control = reference.scene.children[0]!;
    const initial = pose(model);
    const children = t.mock.method(model.children[0]!, "updateMatrixWorld");
    for (const orientation of [4, 11, 1, 31, 18, 9, 28, 3]) {
        defense.orientation = orientation;
        const id = String(orientation);
        const shot = makeKnownEnvelope("bullet.fired", orientation, {
            id, ownerId: defense.id, city: 0, position: { x: 0, y: 0 },
            speed: 1, type: 0, direction: (orientation + 24) % 32
        });
        reference.world.observe(shot);
        culled.world.observe(shot);
        applyServerEvent(state, shot);
        tick(0.08);
    }
    assert.equal(model.visible, false);
    assert.equal(children.mock.callCount(), 0);
    assert.deepEqual(pose(model), initial);
    assert.notDeepEqual(pose(control), initial);
    tick(0.016, { camera: far, shadow: near });
    assert.equal(model.visible, true);
    assert.deepEqual(pose(model), pose(control));
    assert.ok(children.mock.callCount() > 0);
    tick(0.05);
    tick(0.016, { camera: near, shadow: far });
    assert.deepEqual(pose(model), pose(control));
    tick(0.2);
    const remove = { type: "defense.remove", payload: { id: defense.id, reason: "destroyed" } } as Parameters<
        typeof culled.world.observe
    >[0];
    culled.world.observe(remove);
    state.defenses.clear();
    tick(0);
    assert.deepEqual(culled.destroyed, [model]);
    assert.equal(model.visible, true);
    assert.deepEqual(pose(model), pose(control));
});

test("a sleeper unfolds on a gameplay reveal and keeps that progress across camera culling", () => {
    const state = createClientState(),
        { scene, world } = testWorld();
    state.local.city = 0;
    state.defenses.set("sleeper", {
        id: "sleeper",
        type: 10,
        cityId: 1,
        ownerId: "enemy",
        tileX: 256,
        tileY: 256,
        health: 100,
        maxHealth: 100
    });
    world.update(state, 0.1, { camera: near, shadow: near });
    const model = scene.children[0]!;
    assert.equal(model.visible, false);
    state.local.x = state.local.y = 256 * 48;
    world.update(state, 0.675, away);
    assert.equal(model.visible, false);
    world.update(state, 0, { camera: near, shadow: far });
    assert.equal(model.visible, true);
    assert.equal(model.userData.deploymentProgress, 0.5);
    world.update(state, 1, away);
    world.update(state, 0, { camera: far, shadow: near });
    assert.equal(model.userData.deploymentProgress, 1);
    state.local.x = 0;
    world.update(state, 1, { camera: near, shadow: near });
    assert.equal(model.visible, false);
    state.local.x = 256 * 48;
    world.update(state, 0, { camera: near, shadow: near });
    assert.equal(model.userData.deploymentProgress, 0);
});

test("the culling sphere encloses the shipped wall, turret, sleeper and plasma models across all headings", async () => {
    const load = async (name: string) => {
        const bytes = await readFile(new URL(`../public/assets/models/battlecity-${name}.glb`, import.meta.url));
        return (
            await new GLTFLoader().parseAsync(
                bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
                ""
            )
        ).scene;
    };
    const turret = await load("defense-turret");
    for (const [i, name] of ["wall", "turret", "sleeper", "plasma"].entries()) {
        const deployment = createDeployedDefense(8 + i, turret, await load(`${name}-item`), false);
        let head: THREE.Object3D | undefined;
        deployment.root.traverse((part) => {
            if (part.userData.role === "defense-head") head = part;
        });
        for (let heading = 0; heading < 32; heading++) {
            if (head) head.rotation.y = (heading * Math.PI) / 16;
            deployment.update(0, undefined, true);
            const bounds = new THREE.Box3().setFromObject(deployment.root);
            const reach = (axis: "x" | "y" | "z") => Math.max(Math.abs(bounds.min[axis]), Math.abs(bounds.max[axis]));
            assert.ok(Math.hypot(reach("x"), reach("y"), reach("z")) < DEPLOYED_DEFENSE_RADIUS, name);
        }
        deployment.dispose();
    }
});
