import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { classicBulletRange, classicBulletSpeed } from "@battlecity/sim-core";
import {
    findBotPath,
    createBotPathContext
} from "../../apps/server-ts/src/domain/bots/BotPathingService.ts";
import {
    loadConfiguredFakeCityIds,
    tickFakeCityLifecycle
} from "../../apps/server-ts/src/domain/fake-cities/FakeCityService.ts";
import {
    buildBlockingTileSet,
    loadMapData
} from "../../apps/server-ts/src/domain/map/MapService.ts";
import { tickBullets } from "../../apps/server-ts/src/runtime/bullet-runtime.ts";
import {
    createRuntimeState,
    DEFAULT_RUNTIME_CONFIG
} from "../../apps/server-ts/src/runtime/types.ts";

const samples = Number(process.argv[2] ?? 120);
assert.ok(Number.isInteger(samples) && samples > 0);
const warmup = Math.ceil(samples / 2);
const config = DEFAULT_RUNTIME_CONFIG;
const { tileSize } = config;
const terrain = loadMapData();
const blockingTiles = buildBlockingTileSet(terrain);
const bulletBlockingTiles = buildBlockingTileSet(terrain, false);

const setup = (count) => {
    const state = createRuntimeState({
        blockingTiles,
        bulletBlockingTiles,
        fakeCityIds: loadConfiguredFakeCityIds().slice(0, count)
    });
    state.players.set("pilot", {
        id: "pilot",
        city: 0,
        x: 0,
        y: 0,
        direction: 0,
        speed: 0,
        health: 100,
        maxHealth: 100
    });
    const emit = () => {};
    const random = Math.random;
    let seed = 1729;
    Math.random = () =>
        (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    try {
        tickFakeCityLifecycle(state, config, { emit, emitTo: emit }, 10000);
    } finally {
        Math.random = random;
    }
    const cities = [...state.fakeCities.values()].filter((city) => city.active);
    assert.equal(cities.length, count);
    return { cities, state };
};

const measure = (prepare, run) => {
    const times = [];
    let output;
    for (let i = -warmup; i < samples; i += 1) {
        prepare();
        const start = performance.now();
        output = run();
        const elapsed = performance.now() - start;
        if (i >= 0) times.push(elapsed);
    }
    times.sort((a, b) => a - b);
    const percentile = (p) =>
        Number(times[Math.ceil(p * samples) - 1].toFixed(3));
    return { p50Ms: percentile(0.5), p95Ms: percentile(0.95), output };
};

const benchmarkBullets = (state, cities) => {
    const shots = cities.flatMap(({ cityId, baseTileX, baseTileY }) =>
        [
            [-1, 0.5, 0, 0],
            [1.5, 2.5, 24, 1],
            [2.5, 3.5, 0, 0],
            [5.5, 8.5, 12, 3]
        ].map(([x, y, direction, type], index) => ({
            id: `${cityId}-${index}`,
            ownerId: "pilot",
            city: 0,
            x: (baseTileX + x) * tileSize,
            y: (baseTileY + y) * tileSize,
            direction,
            type,
            speed: classicBulletSpeed(type, config.bulletSpeed),
            remainingRange: classicBulletRange(type)
        }))
    );
    const buildings = new Map(state.buildings);
    const defenses = new Map(state.defenses);
    const hazards = new Map(state.hazards);
    for (const target of [...buildings.values(), ...defenses.values()])
        target.health = 100_000;
    const events = [];
    const { output: _, ...timings } = measure(
        () => {
            events.length = 0;
            state.bullets = new Map(shots.map((shot) => [shot.id, shot]));
            state.buildings = new Map(buildings);
            state.defenses = new Map(defenses);
            state.hazards = new Map(hazards);
        },
        () => {
            tickBullets(state, config, {
                emit: (type, payload) => events.push([type, payload]),
                emitTo: () => {}
            });
        }
    );
    assert.ok(
        events.some(
            ([type, payload]) =>
                type === "bullet.resolved" && payload.reason === "hit_building"
        )
    );
    const output = [
        events,
        [...state.bullets],
        [...state.buildings],
        [...state.defenses],
        [...state.hazards]
    ];
    return { shots: shots.length, ...timings, checksum: checksum(output) };
};

const checksum = (value) =>
    createHash("sha256").update(JSON.stringify(value)).digest("hex");

const benchmarkPaths = (state, cities) => {
    const routes = cities.flatMap(({ baseTileX, baseTileY }) =>
        [
            [-7, 2, 1, 2],
            [9, 3, -1, 7],
            [-4, 12, 18, -4]
        ].map(([x, y, goalX, goalY]) => [
            (baseTileX + x) * tileSize,
            (baseTileY + y) * tileSize,
            (baseTileX + goalX) * tileSize,
            (baseTileY + goalY) * tileSize
        ])
    );
    const { output, ...timings } = measure(
        () => {},
        () => {
            const context = createBotPathContext();
            return routes.map((route) =>
                findBotPath(state, config, ...route, {
                    searchRadiusTiles: 32,
                    maxNodes: 8000,
                    context
                })
            );
        }
    );
    const found = output.filter(Boolean).length;
    assert.ok(found > 0);
    return {
        routes: routes.length,
        found,
        ...timings,
        checksum: checksum(output)
    };
};

for (const count of [1, 6]) {
    const { cities, state } = setup(count);
    const paths = benchmarkPaths(state, cities);
    const bullets = benchmarkBullets(state, cities);
    console.log(
        JSON.stringify({
            count,
            samples,
            warmup,
            buildings: state.buildings.size,
            paths,
            bullets
        })
    );
}
