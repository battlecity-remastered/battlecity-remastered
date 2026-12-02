import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { applyPlayerInputFrames as updated } from "../../../apps/server-ts/src/runtime/player-input-runtime.ts";
import {
    createRuntimeState,
    DEFAULT_RUNTIME_CONFIG as config
} from "../../../apps/server-ts/src/runtime/types.ts";
import { loadBlockingTiles } from "../../../apps/server-ts/src/domain/map/MapService.ts";
import {
    loadConfiguredFakeCityIds,
    tickFakeCityLifecycle
} from "../../../apps/server-ts/src/domain/fake-cities/FakeCityService.ts";

const baselineRoot = process.argv[2];
assert.ok(baselineRoot, "pass the path to the isolated baseline checkout");
const { applyPlayerInputFrames: baseline } = await import(
    pathToFileURL(
        `${baselineRoot}/apps/server-ts/src/runtime/player-input-runtime.ts`
    )
);
const state = createRuntimeState({
    blockingTiles: loadBlockingTiles(),
    fakeCityIds: loadConfiguredFakeCityIds()
});
const pilot = {
    id: "pilot",
    city: 0,
    x: 31 * 48,
    y: 29 * 48,
    direction: 8,
    speed: config.playerSpeed,
    health: 100,
    maxHealth: 100,
    movementTimeCreditMs: 3000
};
state.players.set("pilot", pilot);
let seed = 1729;
const random = Math.random;
Math.random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
try {
    tickFakeCityLifecycle(state, config, { emit() {}, emitTo() {} }, 10_000);
} finally {
    Math.random = random;
}
const captured = JSON.parse(
    readFileSync(
        new URL(
            "../../../apps/server-ts/test/fixtures/movement-burst.json",
            import.meta.url
        )
    )
);
const short = Array.from({ length: 4 }, (_, index) => ({
    seq: index + 1,
    dtMs: 1000 / 60,
    turn: 0,
    throttle: 1
}));
const now = Date.now;
Date.now = () => 10_000;
const run = (apply, frames, index) => {
    const player = { ...pilot, x: pilot.x + (index % 48) };
    apply(state, player, frames, config);
    return player;
};
const timings = (apply, frames, iterations) => {
    const start = performance.now();
    for (let index = 0; index < iterations; index++) run(apply, frames, index);
    return (performance.now() - start) / iterations;
};
const median = (values) => {
    const ordered = [...values].sort((left, right) => left - right);
    return (
        (ordered[Math.floor((ordered.length - 1) / 2)] +
            ordered[Math.floor(ordered.length / 2)]) /
        2
    );
};
try {
    for (const frames of [short.slice(0, 1), short, captured]) {
        for (let index = 0; index < 48; index++)
            assert.deepEqual(
                run(updated, frames, index),
                run(baseline, frames, index)
            );
        timings(baseline, frames, 1000);
        timings(updated, frames, 1000);
        const times = { baseline: [], updated: [] };
        for (let trial = 0; trial < 8; trial++) {
            const order =
                trial % 2 ? ["updated", "baseline"] : ["baseline", "updated"];
            for (const key of order)
                times[key].push(
                    timings(
                        key === "baseline" ? baseline : updated,
                        frames,
                        500
                    )
                );
        }
        console.log(
            JSON.stringify({
                frames: frames.length,
                buildings: state.buildings.size,
                baselineMedianMs: median(times.baseline),
                updatedMedianMs: median(times.updated),
                times
            })
        );
    }
} finally {
    Date.now = now;
}
