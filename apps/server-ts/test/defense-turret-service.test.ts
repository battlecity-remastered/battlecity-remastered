import test from "node:test";
import assert from "node:assert/strict";
import { tickDefenseTurrets } from "../src/domain/defense/DefenseTurretService.js";
import { tickBullets } from "../src/runtime/bullet-runtime.js";
import { createRuntimeEmitter } from "../src/runtime/emitter.js";
import { createRuntimeState, DEFAULT_RUNTIME_CONFIG } from "../src/runtime/types.js";
import type { EventEnvelope } from "@battlecity/protocol";

const makeStateAndBroadcast = () => {
    const state = createRuntimeState();
    const broadcast: EventEnvelope[] = [];
    const emitter = createRuntimeEmitter(state, {
        emitAll: (event) => broadcast.push(event),
        emitTo: () => undefined,
        reject: () => undefined
    });
    return { state, broadcast, emitter };
};

test("sustained tower fire matches the Pixi cadence on the 100ms server clock and restarts after idle", () => {
    const { state, broadcast, emitter } = makeStateAndBroadcast();
    const config = { ...DEFAULT_RUNTIME_CONFIG };

    state.defenses.set("def_1", {
        id: "def_1",
        cityId: 1,
        type: 9,
        tileX: 10,
        tileY: 10,
        health: 100,
        maxHealth: 100,
        orientation: 0
    });
    state.players.set("enemy", {
        id: "enemy",
        city: 2,
        x: 480,
        y: 176,
        direction: 0,
        speed: 0,
        health: 100,
        maxHealth: 100
    });

    const shotTimes: number[] = [];
    const tick = (now: number): void => {
        broadcast.length = 0;
        tickDefenseTurrets(state, config, emitter, now);
        if (broadcast.some(event => event.type === "bullet.fired")) shotTimes.push(now);
    };
    for (let now = 0; now < 6000; now += 100) tick(now);
    assert.equal(shotTimes.length, 14);
    assert.equal(shotTimes[0], 0);
    for (const [i, time] of shotTimes.entries()) {
        const expected = i * 433;
        assert.ok(time >= expected && time < expected + 100);
    }
    const target = state.players.get("enemy")!;
    state.players.clear();
    tick(30_000);
    state.players.set(target.id, target);
    for (let now = 40_000; now <= 40_500; now += 100) tick(now);
    assert.deepEqual(shotTimes.slice(14), [40_000, 40_500]);
});

test("defense turret does not idle-spin without targets", () => {
    const { state, broadcast, emitter } = makeStateAndBroadcast();
    const config = { ...DEFAULT_RUNTIME_CONFIG };

    state.defenses.set("def_1", {
        id: "def_1",
        cityId: 1,
        type: 9,
        tileX: 10,
        tileY: 10,
        health: 100,
        maxHealth: 100,
        orientation: 7
    });

    tickDefenseTurrets(state, config, emitter, 0);

    const defense = state.defenses.get("def_1");
    assert.equal(defense?.orientation, 7);
    const orientationEvents = broadcast.filter((event) => event.type === "defense.update");
    assert.equal(orientationEvents.length, 0);
});

test("all tower types share the Pixi range falloff on opposing and perpendicular approaches", () => {
    for (const type of [9, 10, 11]) {
        for (const [distance, bearing, expectedHit] of [[373, 0, true], [375, 0, false], [380, 45, true], [385, 45, false]] as const) {
            for (const rotation of [0, 90, 180, 270]) {
                const { state, emitter } = makeStateAndBroadcast();
                const angle = (bearing + rotation) * Math.PI / 180;
                state.defenses.set("tower", { id: "tower", cityId: 1, type, tileX: 64, tileY: 64, health: 100, maxHealth: 100 });
                state.players.set("pilot", {
                    id: "pilot", city: 2, x: 64 * 48 + distance * Math.sin(angle), y: 64 * 48 - distance * Math.cos(angle),
                    direction: 0, speed: 0, health: 40, maxHealth: 40
                });
                tickDefenseTurrets(state, DEFAULT_RUNTIME_CONFIG, emitter, 1000);
                assert.equal(state.bullets.size, 1);
                for (let tick = 0; tick < 5; tick++) tickBullets(state, DEFAULT_RUNTIME_CONFIG, emitter);
                assert.equal(state.bullets.size, 0);
                assert.equal(state.players.get("pilot")!.health, expectedHit ? 32 : 40);
            }
        }
    }
});

test("tower aim breaks exact half-heading ties symmetrically and takes the nearest heading on either side", () => {
    const { state, emitter } = makeStateAndBroadcast();
    state.defenses.set("tower", { id: "tower", cityId: 1, type: 9, tileX: 64, tileY: 64, health: 100, maxHealth: 100 });
    let now = 1000;
    for (let lower = 0; lower < 32; lower++) {
        for (const offset of [-0.0001, 0, 0.0001]) {
            const angle = (lower + 0.5 + offset) * Math.PI / 16;
            state.players.set("pilot", {
                id: "pilot", city: 2, x: 64 * 48 + 205 * Math.sin(angle), y: 64 * 48 - 205 * Math.cos(angle),
                direction: 0, speed: 0, health: 40, maxHealth: 40
            });
            tickDefenseTurrets(state, DEFAULT_RUNTIME_CONFIG, emitter, now);
            const expected = offset === 0 ? lower + lower % 2 : lower + Number(offset > 0);
            assert.equal(state.defenses.get("tower")!.orientation, expected % 32);
            assert.equal([...state.bullets.values()][0]!.direction, (expected + 24) % 32);
            state.bullets.clear();
            now += 1000;
        }
    }
});

test("defense turret snaps to target heading and can fire immediately", () => {
    const { state, broadcast, emitter } = makeStateAndBroadcast();
    const config = { ...DEFAULT_RUNTIME_CONFIG };

    state.defenses.set("def_1", {
        id: "def_1",
        cityId: 1,
        type: 9,
        tileX: 10,
        tileY: 10,
        health: 100,
        maxHealth: 100,
        orientation: 0
    });
    state.players.set("enemy", {
        id: "enemy",
        city: 2,
        x: 100,
        y: 480,
        direction: 0,
        speed: 0,
        health: 100,
        maxHealth: 100
    });

    tickDefenseTurrets(state, config, emitter, 0);

    const orientationEvents = broadcast.filter((event) => event.type === "defense.update");
    assert.ok(orientationEvents.length >= 1);
    const defenseShots = broadcast.filter((event) => {
        if (event.type !== "bullet.fired") {
            return false;
        }
        const payload = event.payload as { ownerId?: string };
        return payload.ownerId === "def_1";
    });
    assert.equal(defenseShots.length, 1);
});
