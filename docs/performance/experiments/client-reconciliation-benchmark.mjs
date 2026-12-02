import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createClientState } from "../../../apps/client-ts/src/app/state.ts";
import { reconcilePredictedMovement } from "../../../apps/client-ts/src/app/movement-prediction.ts";
import { loadBlockingTiles } from "../../../apps/server-ts/src/domain/map/MapService.ts";
import { applyCityArrival } from "../../../apps/client-ts/src/performance/city-arrival.ts";

assert.ok(process.argv[2], "pass the path to the baseline checkout");
const { reconcilePredictedMovement: baseline } = await import(
    pathToFileURL(
        resolve(
            process.argv[2],
            "apps/client-ts/src/app/movement-prediction.ts"
        )
    )
);
const terrain = loadBlockingTiles();
const speeds = [
    { frames: 6, fps: 60 },
    { frames: 60, fps: 120 },
    { frames: 144, fps: 144 }
];
const runState = () => {
    const state = createClientState();
    state.local.id = "pilot";
    state.world.blockingTiles = terrain;
    applyCityArrival(state);
    return state;
};
const state = runState();
const control = runState();
const ack = { direction: 8, seq: 1, clippedMs: 0 };
const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    return (
        (sorted[Math.floor((sorted.length - 1) / 2)] +
            sorted[Math.floor(sorted.length / 2)]) /
        2
    );
};
for (const { frames, fps } of speeds) {
    const pending = Array.from({ length: frames }, (_, i) => ({
        seq: i + 2,
        dtMs: 1000 / fps,
        throttle: 1,
        turn: i % 24 < 12 ? 1 : -1
    }));
    const run = (reconcile, client, index) => {
        const x = 31 * 48 + (index % 48),
            y = 29 * 48;
        Object.assign(client.local, { x, y, direction: 8 });
        Object.assign(client.movement, {
            pending,
            lastAck: ack.seq,
            visualOffsetX: 0,
            visualOffsetY: 0
        });
        reconcile(client, { offset: { x, y }, movementAck: ack });
    };
    const batch = (reconcile, client) => {
        const start = performance.now();
        for (let i = 0; i < 48; i++) run(reconcile, client, i);
        return (performance.now() - start) / 48;
    };
    for (let i = 0; i < 48; i++) {
        run(baseline, control, i);
        run(reconcilePredictedMovement, state, i);
        assert.deepEqual(state.local, control.local);
        assert.deepEqual(state.movement, control.movement);
    }
    const samples = [[], []];
    for (let trial = -2; trial < 8; trial++) {
        for (const i of trial % 2 ? [1, 0] : [0, 1]) {
            const ms =
                i === 0
                    ? batch(baseline, control)
                    : batch(reconcilePredictedMovement, state);
            if (trial >= 0) samples[i].push(ms);
        }
    }
    console.log(
        JSON.stringify({
            frames,
            fps,
            buildings: state.buildings.size,
            baselineMs: median(samples[0]),
            updatedMs: median(samples[1]),
            samples
        })
    );
}
