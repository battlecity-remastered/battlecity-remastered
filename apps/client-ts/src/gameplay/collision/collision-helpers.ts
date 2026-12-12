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

const buildStructureBlockingRects = (state: ClientState): BlockingRect[] => {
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

// Keep one snapshot per client. Prediction can hold an older snapshot during
// replay, so replace the array on change and never edit published rectangles.
const snapshots = new WeakMap<ClientState, readonly BlockingRect[]>();

const matchesLayout = (state: ClientState, blocks: readonly BlockingRect[]): boolean => {
    if (blocks.length !== state.buildings.size + state.defenses.size) return false;
    let index = 0;
    for (const building of state.buildings.values()) {
        const block = blocks[index++]!;
        if (block.x !== building.tileX * TILE_SIZE || block.y !== building.tileY * TILE_SIZE ||
            block.width !== TILE_SIZE * BUILDING_FOOTPRINT_TILES ||
            block.height !== TILE_SIZE * resolveBlockingHeightTiles(building.type)) return false;
    }
    for (const defense of state.defenses.values()) {
        const block = blocks[index++]!;
        if (block.x !== defense.tileX * TILE_SIZE || block.y !== defense.tileY * TILE_SIZE ||
            block.width !== TILE_SIZE || block.height !== TILE_SIZE) return false;
    }
    return true;
};

export const collectStructureBlockingRects = (state: ClientState): readonly BlockingRect[] => {
    const previous = snapshots.get(state);
    if (previous && matchesLayout(state, previous)) return previous;
    const blocks = buildStructureBlockingRects(state);
    snapshots.set(state, blocks);
    return blocks;
};
