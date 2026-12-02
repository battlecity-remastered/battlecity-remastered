import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import * as THREE from "three";
import { createCannonEffects } from "../src/render/three/cannon-effects.js";
import { createCannonParticles } from "../src/render/three/cannon-particles.js";
import { TANK_MUZZLE_DISTANCE, TANK_MUZZLE_HEIGHT, type CombatPoint } from "../src/render/three/demo-combat.js";

function installWindow(t: TestContext) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: Object.assign(new EventTarget(), { devicePixelRatio: 1 })
    });
    t.after(() => {
        if (previous) Object.defineProperty(globalThis, "window", previous);
        else Reflect.deleteProperty(globalThis, "window");
    });
}

test("cannon particles upload only changed attributes and ground-test only sparks", (t) => {
    installWindow(t);
    const scene = new THREE.Scene(),
        ground = t.mock.fn(() => 1);
    const particles = createCannonParticles(scene, ground);
    const geometry = (scene.children[0] as THREE.Points).geometry;
    const attr = (key: string) => geometry.getAttribute(key) as THREE.BufferAttribute;
    const position = attr("position"),
        color = attr("particleColor"),
        kind = attr("particleKind"),
        opacity = attr("particleOpacity"),
        size = attr("particleSize");
    const attributes = [position, color, kind, opacity, size];
    const versions = () => attributes.map((a) => a.version);
    const initial = versions();
    particles.update(0.1);
    assert.deepEqual(versions(), initial);
    assert.equal(geometry.drawRange.count, 0);
    for (const k of [0, 1, 2])
        particles.emit({ x: k, y: 0, z: 2 }, new THREE.Vector3(0, -1, 0), k, 0.2, 1, new THREE.Color(0.1, 0.2, 0.3));
    particles.update(0.1);
    assert.equal(ground.mock.callCount(), 1);
    assert.ok(position.getY(0) < 0 && position.getY(2) < 0);
    assert.equal(position.getY(1), Math.fround(1.015));
    assert.equal(size.getX(1), Math.fround(0.2));
    assert.equal(size.getX(0), Math.fround(0.26));
    assert.equal(color.getY(1), Math.fround(0.2));
    assert.deepEqual(geometry.drawRange, { start: 0, count: 3 });
    assert.deepEqual(position.updateRanges, [{ start: 0, count: 9 }]);
    assert.deepEqual(color.updateRanges, [{ start: 0, count: 9 }]);
    assert.deepEqual(kind.updateRanges, [{ start: 1, count: 2 }]);
    for (const attribute of attributes) attribute.clearUpdateRanges();
    const staticVersions = [color.version, kind.version];
    particles.update(0.1);
    assert.deepEqual([color.version, kind.version], staticVersions);
    assert.deepEqual(color.updateRanges, []);
    particles.update(1);
    assert.equal(geometry.drawRange.count, 0);
    assert.deepEqual(Array.from(opacity.array.slice(0, 3)), [0, 0, 0]);
    const expired = versions();
    particles.update(0.1);
    assert.deepEqual(versions(), expired);
    assert.equal(ground.mock.callCount(), 2);
});

test("particle slot order, opacity holes and pending GPU writes survive capacity wrap", (t) => {
    installWindow(t);
    const scene = new THREE.Scene(),
        { emit, update } = createCannonParticles(scene, () => 0);
    const geometry = (scene.children[0] as THREE.Points).geometry;
    const position = geometry.getAttribute("position") as THREE.BufferAttribute;
    const opacity = geometry.getAttribute("particleOpacity") as THREE.BufferAttribute;
    const velocity = new THREE.Vector3(),
        color = new THREE.Color(1, 1, 1);
    for (let i = 0; i < 510; i++) emit({ x: i, y: 1, z: 0 }, velocity, 0, 0.1, i === 1 ? 1 : 0.01, color);
    update(0.1);
    update(0.1);
    assert.deepEqual(geometry.drawRange, { start: 1, count: 1 });
    for (const i of [510, 511, 512]) emit({ x: i, y: 1, z: 0 }, velocity, 0, 0.1, 1, color);
    update(0.1);
    assert.deepEqual(position.updateRanges, [{ start: 0, count: 512 * 3 }]);
    const visibleX = Array.from({ length: geometry.drawRange.count }, (_, i) => i + geometry.drawRange.start)
        .filter((i) => opacity.getX(i) > 0)
        .map((i) => position.getX(i));
    assert.deepEqual(visibleX, [512, 1, 510, 511]);
    emit({ x: 513, y: 1, z: 0 }, velocity, 1, 0.1, 0.01, color);
    update(0.1);
    assert.equal(opacity.getX(1), 0, "an overwritten slot that expires immediately clears the previous particle");
});

test("network fire uses its supplied muzzle and demo fire updates only the socket ancestor chain", (t) => {
    installWindow(t);
    t.mock.method(performance, "now", () => 1000);
    const scene = new THREE.Scene(),
        tank = new THREE.Group(),
        gun = new THREE.Group(),
        socket = new THREE.Group(),
        tracks = new THREE.Group();
    tank.add(gun, tracks);
    gun.add(socket);
    scene.add(tank);
    socket.userData.role = "tank-muzzle";
    socket.position.set(0.25, 0.5, -1);
    const read = t.mock.method(socket, "getWorldPosition"),
        unrelated = t.mock.method(tracks, "updateWorldMatrix");
    const muzzles: CombatPoint[] = [];
    const effects = createCannonEffects(
        scene,
        tank,
        (_from, to) => {
            muzzles.push({ ...to });
            return undefined;
        },
        () => false,
        () => 0
    );
    effects.update(0.016, false, 0);
    const supplied = { x: 8, y: 3, z: 1 };
    const network = effects.update(0.016, true, 0, "laser", {
        shots: [{ id: 1, owner: "turret", muzzle: supplied, forward: { x: 1, y: 0, z: 0 }, weapon: "laser" }],
        impacts: [],
        shells: []
    });
    assert.equal(network.turretShots, 1);
    assert.ok(
        scene.children.some(
            (child) => child instanceof THREE.PointLight && child.position.equals(new THREE.Vector3(8, 3, 1))
        )
    );
    assert.equal(read.mock.callCount(), 0);
    assert.equal(unrelated.mock.callCount(), 0);
    tank.position.set(3, 1, 4);
    tank.rotation.y = Math.PI / 2;
    gun.position.set(0, 1, 0);
    assert.equal(effects.update(0.016, true, 8).shotsFired, 1);
    assert.equal(read.mock.callCount(), 1);
    assert.equal(unrelated.mock.callCount(), 0);
    assert.deepEqual(muzzles, [{ x: 2, y: 2.5, z: 3.75 }]);
    effects.update(0.016, true, 8);
    assert.equal(read.mock.callCount(), 1, "a held trigger does not read the socket during cooldown");
    effects.dispose();
});

test("demo fire falls back to the tank heading and cannon height for models without a socket", (t) => {
    installWindow(t);
    const scene = new THREE.Scene(),
        tank = new THREE.Group(),
        muzzles: CombatPoint[] = [];
    tank.position.set(2, 1, 3);
    const effects = createCannonEffects(
        scene,
        tank,
        (_from, to) => {
            muzzles.push({ ...to });
            return undefined;
        },
        () => false,
        () => 0
    );
    effects.update(0.016, true, 8);
    assert.deepEqual(muzzles, [{ x: 2 + TANK_MUZZLE_DISTANCE, y: 1 + TANK_MUZZLE_HEIGHT, z: 3 }]);
    effects.dispose();
});
