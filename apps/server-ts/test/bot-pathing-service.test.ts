import assert from "node:assert/strict";
import test from "node:test";
import { createRuntimeState, DEFAULT_RUNTIME_CONFIG } from "../src/runtime/types.js";
import { BinaryMinHeap, createBotPathContext, findBotPath } from "../src/domain/bots/BotPathingService.js";

const TILE = 48;

test("bot pathing context reuses blocked-grid build for repeated queries", () => {
    const state = createRuntimeState();
    const config = {
        ...DEFAULT_RUNTIME_CONFIG,
        tileSize: TILE,
        mapMax: TILE * 128
    };

    state.buildings.set("wall_a", {
        id: "wall_a",
        ownerId: "x",
        cityId: 1,
        type: 300,
        tileX: 24,
        tileY: 24,
        health: 100,
        maxHealth: 100,
        population: 0
    });
    state.buildings.set("wall_b", {
        id: "wall_b",
        ownerId: "x",
        cityId: 1,
        type: 300,
        tileX: 28,
        tileY: 24,
        health: 100,
        maxHealth: 100,
        population: 0
    });

    const context = createBotPathContext();

    const first = findBotPath(
        state,
        config,
        20 * TILE,
        20 * TILE,
        35 * TILE,
        30 * TILE,
        { searchRadiusTiles: 48, maxNodes: 10_000, context }
    );
    const second = findBotPath(
        state,
        config,
        20 * TILE,
        20 * TILE,
        35 * TILE,
        30 * TILE,
        { searchRadiusTiles: 48, maxNodes: 10_000, context }
    );

    assert.ok(first && first.length > 0);
    assert.ok(second && second.length > 0);
    assert.equal(context.stats.blockedSetBuilds, 1);
});

test("bot pathing with context preserves endpoint parity with direct pathing", () => {
    const state = createRuntimeState();
    const config = {
        ...DEFAULT_RUNTIME_CONFIG,
        tileSize: TILE,
        mapMax: TILE * 128
    };
    const context = createBotPathContext();

    const direct = findBotPath(
        state,
        config,
        4 * TILE,
        4 * TILE,
        30 * TILE,
        28 * TILE,
        { searchRadiusTiles: 64, maxNodes: 10_000 }
    );
    const cached = findBotPath(
        state,
        config,
        4 * TILE,
        4 * TILE,
        30 * TILE,
        28 * TILE,
        { searchRadiusTiles: 64, maxNodes: 10_000, context }
    );

    assert.ok(direct && direct.length > 0);
    assert.ok(cached && cached.length > 0);
    assert.deepEqual(cached.at(0), direct.at(0));
    assert.deepEqual(cached.at(-1), direct.at(-1));
});

test("bot pathing cannot snap a blocked endpoint outside its search bounds", () => {
    const state = createRuntimeState({ blockingTiles: new Set(["6,6"]) });
    const start = 6 * TILE;
    const options = { searchRadiusTiles: 0, maxNodes: 100 };

    assert.equal(findBotPath(state, DEFAULT_RUNTIME_CONFIG, start, start, start, start, options), null);
    assert.deepEqual(findBotPath(state, DEFAULT_RUNTIME_CONFIG, start, start, start, start, {
        ...options, searchRadiusTiles: 1
    }), [{ x: 5 * TILE, y: 5 * TILE }]);
});

test("bot pathing accounts for adjacent defense clearance with small tiles", () => {
    const state = createRuntimeState();
    state.defenses.set("wall", {
        id: "wall", cityId: 1, ownerId: "owner", type: 8, tileX: 5, tileY: 6,
        orientation: 0, health: 40, maxHealth: 40
    });
    const options = { searchRadiusTiles: 0, maxNodes: 100 };
    const pathAtTileSize = (tileSize: number) => {
        // Pathfinding maps positions from the tank center, 24px from its top-left.
        const start = 6.5 * tileSize - 24;
        const config = { ...DEFAULT_RUNTIME_CONFIG, tileSize };
        return findBotPath(state, config, start, start, start, start, options);
    };

    assert.equal(pathAtTileSize(32), null);
    assert.equal(pathAtTileSize(36), null, "the tank touches the neighboring tile at radius 18");
    assert.deepEqual(pathAtTileSize(TILE), [{ x: 6 * TILE, y: 6 * TILE }]);
});

test("an unreachable bot route checks each terrain tile once per search", context => {
    const terrain = new Set(["24,24", "25,24", "26,24", "24,25", "26,25", "24,26", "25,26", "26,26"]);
    const lookups = new Map<string, number>();
    const has = terrain.has.bind(terrain);
    context.mock.method(terrain, "has", (key: string) => {
        lookups.set(key, (lookups.get(key) ?? 0) + 1);
        return has(key);
    });
    const state = createRuntimeState({ blockingTiles: terrain });
    const options = { searchRadiusTiles: 8, maxNodes: 2_000 };
    const findRoute = () => findBotPath(state, DEFAULT_RUNTIME_CONFIG, 15 * TILE, 15 * TILE, 25 * TILE, 25 * TILE, options);

    assert.equal(findRoute(), null);
    assert.ok(lookups.size > 200, "the search reaches the terrain around the destination");
    assert.ok([...lookups.values()].every(count => count === 1), "neighbors reuse the earlier passability check");

    terrain.delete("25,24");
    assert.deepEqual(findRoute()?.at(-1), { x: 25 * TILE, y: 25 * TILE });
});

test("binary heap maintains min-order with updates", () => {
    const heap = new BinaryMinHeap<{ id: string; score: number }>((left, right) => left.score - right.score);
    heap.push({ id: "c", score: 30 });
    heap.push({ id: "a", score: 10 });
    heap.push({ id: "b", score: 20 });
    const elevated = { id: "z", score: 100 };
    heap.push(elevated);
    elevated.score = 5;
    heap.update(elevated);

    assert.equal(heap.pop()?.id, "z");
    assert.equal(heap.pop()?.id, "a");
    assert.equal(heap.pop()?.id, "b");
    assert.equal(heap.pop()?.id, "c");
    assert.equal(heap.pop(), undefined);
});
