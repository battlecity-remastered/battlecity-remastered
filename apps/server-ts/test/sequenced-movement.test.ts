import test from "node:test";
import assert from "node:assert/strict";
import { makeEnvelope } from "@battlecity/protocol";
import { GameRuntime } from "../src/runtime/GameRuntime.js";
import { createRuntimeState, DEFAULT_RUNTIME_CONFIG } from "../src/runtime/types.js";
import { buildCollisionWorld } from "../src/runtime/collision-world.js";
import { buildPlayersSnapshot } from "../src/runtime/snapshot.js";
import { collidesAt, stepTankInput } from "@battlecity/sim-core";
import capturedBurst from "./fixtures/movement-burst.json" with { type: "json" };

const harness = (now: number, blockingTiles = new Set<string>()) => {
    const state = createRuntimeState({ blockingTiles });
    state.socketCities.set("pilot", 0);
    state.players.set("pilot", { id: "pilot", city: 0, x: 480, y: 480, direction: 8, speed: 600,
        health: 100, maxHealth: 100, lastMovementInputSeq: 0, lastAcceptedUpdateAt: now });
    const rejected: string[] = [];
    const runtime = new GameRuntime({ emitAll: () => {}, emitTo: () => {}, reject: (_id, reason) => rejected.push(reason) }, {}, state);
    let seq = 0;
    const update = (frames: Array<{ seq: number; dtMs: number; turn: number; throttle: number }>) => runtime.handleRawEvent("pilot", makeEnvelope("player.update", ++seq, {
        id: "pilot", city: 0, direction: 8, isMoving: true, offset: { x: 20_000, y: 20_000 }, inputFrames: frames
    }));
    return { runtime, rejected, update, player: state.players.get("pilot")! };
};

test("the captured production burst retains every millisecond of travel and turning", context => {
    let now = 10_000;
    context.mock.method(Date, "now", () => now);
    const { update, player, rejected } = harness(now);
    let expected = { x: player.x, y: player.y, direction: player.direction };
    for (const frame of capturedBurst) expected = stepTankInput(expected, frame, 600, { maxX: 24576, maxY: 24576, blocks: [] });
    // Production delivered 1083.3 ms of input together. The old one-second
    // credit cap discarded 83.3 ms but still acknowledged all fourteen frames.
    now += 1100;
    update(capturedBurst);
    assert.equal(player.movementClippedMs, 0);
    assert.deepEqual({ x: player.x, y: player.y, direction: player.direction }, expected);
    assert.deepEqual(rejected, []);
});

test("sequenced inputs cannot teleport, duplicate travel or skip acknowledgements", context => {
    context.mock.method(Date, "now", () => 10_000);
    const { update, player, rejected, runtime } = harness(10_000);
    const frame = { seq: 1, dtMs: 50, turn: 1, throttle: 1 };
    update([frame]);
    const pose = { x: player.x, y: player.y, direction: player.direction };
    assert.ok(Math.hypot(player.x - 480, player.y - 480) <= 30);
    assert.ok(Math.abs(player.direction - 8.6) < 1e-10);
    update([frame]);
    assert.deepEqual({ x: player.x, y: player.y, direction: player.direction }, pose);
    update([{ ...frame, seq: 3 }]);
    update([{ ...frame, seq: 2, dtMs: 101 }]);
    update([{ ...frame, seq: 2, turn: 2 }]);
    update([{ ...frame, seq: 2, throttle: 2 }]);
    assert.deepEqual(rejected, Array(4).fill("ValidationFailed"));
    const snapshot = buildPlayersSnapshot(runtime.getReadonlyState());
    assert.deepEqual(snapshot.players[0]!.movementAck, { seq: 1, direction: pose.direction, clippedMs: 0 });
});

test("claimed frame durations remain bounded by elapsed server time", context => {
    let now = 10_000;
    context.mock.method(Date, "now", () => now);
    const { update, player, rejected } = harness(now);
    const frames = Array.from({ length: 32 }, (_, i) => ({ seq: i + 1, dtMs: 100, turn: 0, throttle: 1 }));
    update(frames);
    assert.ok(player.x <= 480 + 150 + 1e-6);
    assert.equal(player.lastMovementInputSeq, 32);
    now += 50;
    update([{ seq: 33, dtMs: 100, turn: 0, throttle: 1 }]);
    assert.ok(player.x <= 480 + 180 + 1e-6);
    assert.deepEqual(rejected, []);
});

test("long input frames cannot tunnel through a tile; freeze also stops turning", context => {
    let now = 10_000;
    context.mock.method(Date, "now", () => now);
    const { update, player, rejected } = harness(now, new Set(["11,10"]));
    update([{ seq: 1, dtMs: 100, turn: 0, throttle: 1 }]);
    assert.ok(player.x + 24 + 12 <= 11 * 48);
    const x = player.x;
    player.frozenUntil = now + 2000;
    now += 100;
    update([{ seq: 2, dtMs: 100, turn: 1, throttle: -1 }]);
    assert.equal(player.x, x);
    assert.equal(player.direction, 8);
    assert.equal(player.lastMovementInputSeq, 2);
    assert.deepEqual(rejected, []);
});

test("a burst queries only the tiles it approaches and the next packet sees newly blocked terrain", context => {
    context.mock.method(Date, "now", () => 10_000);
    const blockingTiles = new Set<string>();
    const terrainLookup = context.mock.method(blockingTiles, "has");
    const { update, player, rejected } = harness(10_000, blockingTiles);
    update(Array.from({ length: 4 }, (_, index) => ({ seq: index + 1, dtMs: 4, turn: 0, throttle: 1 })));
    assert.ok(player.x > 480 && player.x + 24 < 11 * 48);
    assert.ok(terrainLookup.mock.callCount() <= 16, "four short frames only query their tank footprints");

    blockingTiles.add("11,10");
    update([{ seq: 5, dtMs: 100, turn: 0, throttle: 1 }]);
    assert.ok(player.x + 24 + 12 <= 11 * 48);
    assert.equal(player.lastMovementInputSeq, 5);
    assert.deepEqual(rejected, []);
});

test("a delayed movement burst refreshes terrain as it passes its starting region", context => {
    let now = 10_000;
    context.mock.method(Date, "now", () => now);
    const { update, player, rejected } = harness(now, new Set(["28,10"]));
    now += 2_000;
    update(Array.from({ length: 20 }, (_, index) => ({ seq: index + 1, dtMs: 100, turn: 0, throttle: 1 })));

    assert.ok(player.x + 24 + 12 <= 28 * 48);
    assert.ok(player.x + 24 + 12 > 28 * 48 - 8, "the tank reaches the new wall");
    assert.equal(player.lastMovementInputSeq, 20);
    assert.equal(player.movementClippedMs, 0);
    assert.deepEqual(rejected, []);
});

test("each collision world includes the current search window after diagonal moves, reversals and teleports", () => {
    const state = createRuntimeState();
    const config = { ...DEFAULT_RUNTIME_CONFIG, mapMax: 80 * 48 };
    const positions = [[22, 22], [23, 23], [22, 22], [21, 23], [21, 65], [76, 78], [0, 0], [0, 1]] as const;
    for (let x = 0; x < 80; x++) {
        for (let y = 0; y < 80; y++) state.blockingTiles.add(`${x},${y}`);
    }
    for (const [x, y] of positions) {
        const world = buildCollisionWorld(state, config, x * 48, y * 48);
        for (const offset of [-15, -14, 0, 14, 15]) {
            const tileX = Math.max(0, Math.min(79, x + offset));
            const tileY = Math.max(0, Math.min(79, y - offset));
            const point = { x: tileX * 48 + 24, y: tileY * 48 + 24 };
            assert.equal(collidesAt(world, point, 12), Math.abs(tileX - x) <= 14 && Math.abs(tileY - y) <= 14);
        }
    }
});
