import { BUILDING_FOOTPRINT_TILES, movementTerrainWindow, tileToRect, type BlockingRect, type CollisionWorld } from "@battlecity/sim-core";
import type { RuntimeConfig, RuntimeState } from "./types.js";
import { resolveBuildingBlockingHeightTiles } from "./blocking-height.js";

const collectStructureBlockingRects = (
    state: RuntimeState,
    config: RuntimeConfig
): BlockingRect[] => {
    const blocks: BlockingRect[] = [];

    for (const building of state.buildings.values()) {
        if (!Number.isFinite(building.tileX) || !Number.isFinite(building.tileY)) {
            continue;
        }
        const blockingHeightTiles = resolveBuildingBlockingHeightTiles(building.type);
        blocks.push({
            x: Math.floor(building.tileX) * config.tileSize,
            y: Math.floor(building.tileY) * config.tileSize,
            width: config.tileSize * BUILDING_FOOTPRINT_TILES,
            height: config.tileSize * blockingHeightTiles
        });
    }

    for (const defense of state.defenses.values()) {
        if (!Number.isFinite(defense.tileX) || !Number.isFinite(defense.tileY)) {
            continue;
        }
        blocks.push(tileToRect(Math.floor(defense.tileX), Math.floor(defense.tileY), config.tileSize));
    }
    return blocks;
};

export const buildCollisionWorld = (
    state: RuntimeState,
    config: RuntimeConfig,
    centerX: number,
    centerY: number,
    structures: CollisionWorld["blocks"] = collectStructureBlockingRects(state, config)
): CollisionWorld => ({
    maxX: config.mapMax,
    maxY: config.mapMax,
    blocks: structures,
    terrain: movementTerrainWindow(
        state.blockingTiles,
        config.tileSize,
        Math.max(1, Math.floor(config.mapMax / config.tileSize)),
        centerX,
        centerY
    )
});
