import { tileToRect, type BlockingRect } from "@battlecity/sim-core";
import type { ClientState } from "../../app/state.js";
import { TILE_SIZE } from "../world-viewport.js";

const BUILDING_FOOTPRINT_TILES = 3;

const resolveBlockingHeightTiles = (buildingType: number): number => {
    if (!Number.isFinite(buildingType)) {
        return BUILDING_FOOTPRINT_TILES;
    }
    if (buildingType === 0) {
        return 2;
    }
    if (buildingType >= 100) {
        const family = Math.floor(buildingType / 100);
        return family <= 2 ? 2 : BUILDING_FOOTPRINT_TILES;
    }
    return BUILDING_FOOTPRINT_TILES;
};

export const collectStructureBlockingRects = (state: ClientState): BlockingRect[] => {
    const blocks: BlockingRect[] = [];
    for (const building of state.buildings.values()) {
        const blockingHeightTiles = resolveBlockingHeightTiles(building.type);
        blocks.push({
            x: building.tileX * TILE_SIZE,
            y: building.tileY * TILE_SIZE,
            width: TILE_SIZE * BUILDING_FOOTPRINT_TILES,
            height: TILE_SIZE * blockingHeightTiles
        });
    }
    for (const defense of state.defenses.values()) {
        blocks.push(tileToRect(defense.tileX, defense.tileY, TILE_SIZE));
    }
    return blocks;
};
