import test from "node:test";
import assert from "node:assert/strict";
import { stepBulletAndResolve, type BulletState } from "../src/index.js";

const mkBullet = (overrides: Partial<BulletState> = {}): BulletState => {
    return {
        id: "b1",
        ownerId: "p1",
        city: 1,
        x: 100,
        y: 100,
        direction: 0,
        speed: 900,
        type: 0,
        ...overrides
    };
};

test("bullet hits enemy player and computes next health", () => {
    const result = stepBulletAndResolve(
        mkBullet(),
        100,
        2000,
        2000,
        [
            { id: "p2", city: 2, x: 190, y: 100, health: 100, maxHealth: 100 }
        ],
        []
    );

    assert.equal(result.kind, "hit_player");
    if (result.kind === "hit_player") {
        assert.equal(result.playerId, "p2");
        assert.equal(result.nextHealth, 95);
        assert.equal(result.isDead, false);
    }
});

test("tower shells overlap a centred Pixi-sized tank equally on every side", () => {
    const tank = { id: "enemy", city: 2, x: 100, y: 100, health: 40, maxHealth: 40 };
    const hit = (dx: number, dy: number, isDefenseShot: boolean) => stepBulletAndResolve(
        mkBullet({ x: tank.x + dx, y: tank.y + dy, isDefenseShot }), 0, 2000, 2000, [tank], []
    ).kind === "hit_player";
    for (const sign of [-1, 1]) {
        assert.equal(hit(sign * 17.9, sign * 17.9, true), true);
        assert.equal(hit(sign * 18, 0, true), false);
        assert.equal(hit(0, sign * 18, true), false);
        assert.equal(hit(sign * 20, 0, false), true);
        assert.equal(hit(sign * 17.9, sign * 17.9, false), false);
    }
});

test("bullet ignores friendly players and continues", () => {
    const result = stepBulletAndResolve(
        mkBullet(),
        100,
        2000,
        2000,
        [
            { id: "p3", city: 1, x: 190, y: 100, health: 100, maxHealth: 100 }
        ],
        []
    );

    assert.equal(result.kind, "none");
});

test("bullet resolves out_of_bounds", () => {
    const result = stepBulletAndResolve(
        mkBullet({ x: 1999, y: 1999, direction: 4 }),
        100,
        2000,
        2000,
        [],
        []
    );

    assert.equal(result.kind, "out_of_bounds");
});

test("bullet can resolve against hazards", () => {
    const result = stepBulletAndResolve(
        mkBullet(),
        100,
        2000,
        2000,
        [],
        [],
        [
            { id: "h1", x: 190, y: 100, radius: 96 }
        ]
    );

    assert.equal(result.kind, "hit_hazard");
    if (result.kind === "hit_hazard") {
        assert.equal(result.hazardId, "h1");
    }
});

test("bullet resolves against blocking terrain tiles", () => {
    const result = stepBulletAndResolve(
        mkBullet(),
        100,
        2000,
        2000,
        [],
        [],
        [],
        (tileX, tileY) => tileX === 3 && tileY === 2
    );

    assert.equal(result.kind, "hit_terrain");
});

test("bullet terrain collision checks swept path to prevent tunneling", () => {
    const result = stepBulletAndResolve(
        mkBullet({ speed: 1800 }),
        100,
        2000,
        2000,
        [],
        [],
        [],
        (tileX, tileY) => tileX === 3 && tileY === 2
    );

    assert.equal(result.kind, "hit_terrain");
});

test("terrain collision checks all four tiles under a bullet at a tile intersection", () => {
    const bullet = mkBullet({ x: 94, y: 94, speed: 0 });
    for (const [blockedX, blockedY] of [[1, 1], [1, 2], [2, 1], [2, 2]]) {
        const result = stepBulletAndResolve(bullet, 100, 2000, 2000, [], [], [],
            (tileX, tileY) => tileX === blockedX && tileY === blockedY);
        assert.equal(result.kind, "hit_terrain", `blocked tile ${blockedX},${blockedY}`);
    }
});

test("bullet collides with full building tile footprint at corners", () => {
    const result = stepBulletAndResolve(
        mkBullet({
            x: 96,
            y: 96,
            speed: 0
        }),
        100,
        2000,
        2000,
        [],
        [
            {
                id: "building_corner",
                cityId: 2,
                tileX: 2,
                tileY: 2,
                health: 100,
                maxHealth: 100
            }
        ]
    );

    assert.equal(result.kind, "hit_building");
    if (result.kind === "hit_building") {
        assert.equal(result.buildingId, "building_corner");
    }
});

test("friendly-city buildings still block bullets", () => {
    const result = stepBulletAndResolve(
        mkBullet({
            x: 97,
            y: 97,
            speed: 0,
            city: 1
        }),
        100,
        2000,
        2000,
        [],
        [
            {
                id: "friendly_building",
                cityId: 1,
                tileX: 2,
                tileY: 2,
                health: 100,
                maxHealth: 100
            }
        ]
    );

    assert.equal(result.kind, "hit_building");
    if (result.kind === "hit_building") {
        assert.equal(result.buildingId, "friendly_building");
    }
});

test("bullet collides with hazards at their tile corners", () => {
    const result = stepBulletAndResolve(
        mkBullet({
            x: 96,
            y: 96,
            speed: 0
        }),
        100,
        2000,
        2000,
        [],
        [],
        [
            { id: "hazard_corner", x: 120, y: 120, radius: 48 }
        ]
    );

    assert.equal(result.kind, "hit_hazard");
    if (result.kind === "hit_hazard") {
        assert.equal(result.hazardId, "hazard_corner");
    }
});
