import test from "node:test";
import assert from "node:assert/strict";
import {
    collidesAt,
    findNearestSafePoint,
    movementTerrainWindow,
    tileToRect,
    type CollisionWorld
} from "../src/index.js";

test("collidesAt returns true when candidate intersects blocking tile", () => {
    const world: CollisionWorld = {
        maxX: 512,
        maxY: 512,
        blocks: [tileToRect(2, 2, 48)]
    };

    assert.equal(collidesAt(world, { x: 110, y: 110 }, 12), true);
    assert.equal(collidesAt(world, { x: 40, y: 40 }, 12), false);
});

test("findNearestSafePoint returns nearest unclipped edge candidate", () => {
    const world: CollisionWorld = {
        maxX: 256,
        maxY: 256,
        blocks: [tileToRect(1, 1, 48)]
    };

    const safe = findNearestSafePoint(world, { x: 72, y: 72 }, 12, 8, 64);
    assert.notEqual(safe, null);
    assert.equal(collidesAt(world, safe!, 12), false);
});

test("terrain queries match explicit rectangles at tangencies, corners and during stuck recovery", () => {
    for (const tileSize of [8, 32, 48]) {
        const max = tileSize * 24;
        const cells = [
            [4, 6],
            [5, 6],
            [6, 6],
            [7, 5],
            [7, 7],
            [0, 2],
            [11, 0]
        ];
        const terrain = movementTerrainWindow(
            new Set(cells.map((cell) => cell.join(","))),
            tileSize,
            24,
            max / 2,
            max / 2
        );
        const blocks = cells.map(([x, y]) => tileToRect(x!, y!, tileSize));
        const explicit = { maxX: max, maxY: max, blocks };
        const indexed = { maxX: max, maxY: max, blocks: [], terrain };
        const radius = 12;
        for (const block of blocks) {
            const offsets = [
                -radius,
                -radius + 0.01,
                -9,
                -8,
                0,
                tileSize / 2,
                tileSize,
                tileSize + radius,
                tileSize + radius + 0.01
            ];
            for (const x of offsets)
                for (const y of offsets) {
                    const point = { x: block.x + x, y: block.y + y };
                    assert.equal(
                        collidesAt(indexed, point, radius),
                        collidesAt(explicit, point, radius)
                    );
                }
            const origin = {
                x: block.x + tileSize / 2,
                y: block.y + tileSize / 2
            };
            assert.deepEqual(
                findNearestSafePoint(indexed, origin, radius, 8, 192),
                findNearestSafePoint(explicit, origin, radius, 8, 192)
            );
        }
    }
});
