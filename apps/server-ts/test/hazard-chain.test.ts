import assert from "node:assert/strict";
import test from "node:test";
import type { EventEnvelope } from "@battlecity/protocol";
import {
    detonateActiveBombsOwnedBy,
    tickHazards
} from "../src/domain/hazards/HazardService.js";
import { createRuntimeEmitter } from "../src/runtime/emitter.js";
import {
    createRuntimeState,
    DEFAULT_RUNTIME_CONFIG,
    type RuntimeState
} from "../src/runtime/types.js";

const { tileSize } = DEFAULT_RUNTIME_CONFIG;

const createBattle = () => {
    const state = createRuntimeState();
    const events: EventEnvelope[] = [];
    const emitter = createRuntimeEmitter(state, {
        emitAll: (event) => events.push(event),
        emitTo: () => {},
        reject: () => {}
    });
    return { state, events, emitter };
};

const addTank = (
    state: RuntimeState,
    id: string,
    city: number,
    x: number,
    y: number,
    health: number
) => {
    state.players.set(id, {
        id,
        city,
        x: x * tileSize,
        y: y * tileSize,
        health,
        maxHealth: 100,
        direction: 0,
        speed: 0
    });
};

const addBomb = (
    state: RuntimeState,
    id: string,
    ownerId: string,
    cityId: number,
    x: number,
    remainingMs: number
) => {
    state.hazards.set(id, {
        id,
        ownerId,
        cityId,
        x: x * tileSize,
        y: 10 * tileSize,
        type: 3,
        radius: tileSize,
        damage: 25,
        active: true,
        armed: true,
        remainingMs
    });
};

test("a bomb cleared by another bomb does not apply its blast damage", () => {
    const { state, events, emitter } = createBattle();
    addBomb(state, "first", "owner", 1, 10, 5000);
    addBomb(state, "cleared", "owner", 1, 11, 5000);
    addBomb(state, "separate", "owner", 1, 20, 5000);
    addTank(state, "nearCleared", 2, 12, 10, 100);
    addTank(state, "nearSeparate", 2, 20, 10, 100);

    detonateActiveBombsOwnedBy(state, emitter, DEFAULT_RUNTIME_CONFIG, "owner");

    assert.equal(state.players.get("nearCleared")?.health, 100);
    assert.equal(state.players.get("nearSeparate")?.health, 75);
    assert.equal(state.hazards.size, 0);
    assert.equal(
        events.filter((event) => event.type === "hazard.remove").length,
        3
    );
});

test("an in-progress bomb cannot detonate again when its owner dies in a retaliation blast", () => {
    const { state, events, emitter } = createBattle();
    addTank(state, "ownerA", 1, 11, 10, 25);
    addTank(state, "ownerB", 2, 10, 10, 25);
    addTank(state, "bystander", 3, 10, 11, 100);
    addBomb(state, "bombA", "ownerA", 1, 10, 100);
    addBomb(state, "bombB", "ownerB", 2, 11, 5000);

    tickHazards(state, DEFAULT_RUNTIME_CONFIG, emitter, 100);

    assert.deepEqual([...state.players.keys()], ["bystander"]);
    assert.equal(state.players.get("bystander")?.health, 50);
    assert.equal(state.hazards.size, 0);
    assert.equal(
        events.filter((event) => event.type === "hazard.remove").length,
        2
    );
});

test("a mine destroyed while its damage is being resolved stays removed", () => {
    const { state, events, emitter } = createBattle();
    addTank(state, "victim", 2, 10, 10, 19);
    state.hazards.set("mine", {
        id: "mine",
        ownerId: "miner",
        cityId: 1,
        x: 10 * tileSize,
        y: 10 * tileSize,
        type: 4,
        radius: tileSize,
        damage: 19,
        active: true,
        armed: true,
        remainingMs: Infinity
    });
    addBomb(state, "bomb", "victim", 2, 11, 5000);

    tickHazards(state, DEFAULT_RUNTIME_CONFIG, emitter, 100);

    assert.equal(state.players.has("victim"), false);
    assert.equal(state.hazards.size, 0);
    assert.equal(
        events.some((event) => event.type === "hazard.spawn"),
        false
    );
});
