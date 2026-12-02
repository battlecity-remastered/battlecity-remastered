import { clamp } from "./geometry.js";

const MOVEMENT_TERRAIN_RADIUS_TILES = 14;

export type BlockingRect = {
    x: number;
    y: number;
    width: number;
    height: number;
};

export type CollisionWorld = {
    maxX: number;
    maxY: number;
    blocks: ReadonlyArray<BlockingRect>;
    terrain?: BlockingTileWindow;
};

type BlockingTileWindow = {
    tiles: ReadonlySet<string>;
    tileSize: number;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
};

// Keep the movement world's existing 14-tile search radius, including for
// custom tile sizes and stuck recovery. Read occupancy only where tested.
export const movementTerrainWindow = (
    tiles: ReadonlySet<string>,
    tileSize: number,
    mapSize: number,
    centerX: number,
    centerY: number
): BlockingTileWindow => {
    const x = Math.floor(centerX / tileSize);
    const y = Math.floor(centerY / tileSize);
    return {
        tiles,
        tileSize,
        minX: Math.max(0, x - MOVEMENT_TERRAIN_RADIUS_TILES),
        minY: Math.max(0, y - MOVEMENT_TERRAIN_RADIUS_TILES),
        maxX: Math.min(mapSize - 1, x + MOVEMENT_TERRAIN_RADIUS_TILES),
        maxY: Math.min(mapSize - 1, y + MOVEMENT_TERRAIN_RADIUS_TILES)
    };
};

export type CollisionPoint = {
    x: number;
    y: number;
};

const circleIntersectsRect = (point: CollisionPoint, radius: number, rect: BlockingRect): boolean => {
    const closestX = clamp(point.x, rect.x, rect.x + rect.width);
    const closestY = clamp(point.y, rect.y, rect.y + rect.height);
    const dx = point.x - closestX;
    const dy = point.y - closestY;
    return (dx * dx) + (dy * dy) <= radius * radius;
};

const collidesWithTerrain = (
    terrain: BlockingTileWindow,
    point: CollisionPoint,
    radius: number
): boolean => {
    const { tileSize, tiles } = terrain;
    // Rectangles include both edges. At an exact boundary the circle can
    // touch the preceding tile even when its bounding box starts on the line.
    const left = Math.max(terrain.minX, Math.ceil((point.x - radius) / tileSize) - 1);
    const top = Math.max(terrain.minY, Math.ceil((point.y - radius) / tileSize) - 1);
    const right = Math.min(terrain.maxX, Math.floor((point.x + radius) / tileSize));
    const bottom = Math.min(terrain.maxY, Math.floor((point.y + radius) / tileSize));
    for (let x = left; x <= right; x++) {
        for (let y = top; y <= bottom; y++) {
            if (tiles.has(`${x},${y}`) && circleIntersectsRect(point, radius, tileToRect(x, y, tileSize))) {
                return true;
            }
        }
    }
    return false;
};

export const collidesAt = (
    world: CollisionWorld,
    point: CollisionPoint,
    radius: number
): boolean => {
    if ((point.x - radius) < 0 || (point.y - radius) < 0 || (point.x + radius) > world.maxX || (point.y + radius) > world.maxY) {
        return true;
    }
    for (const block of world.blocks) {
        if (circleIntersectsRect(point, radius, block)) {
            return true;
        }
    }
    return world.terrain !== undefined && collidesWithTerrain(world.terrain, point, radius);
};

export const clampToWorld = (world: CollisionWorld, point: CollisionPoint, radius: number): CollisionPoint => {
    return {
        x: clamp(point.x, radius, world.maxX - radius),
        y: clamp(point.y, radius, world.maxY - radius)
    };
};

export const tileToRect = (tileX: number, tileY: number, tileSize: number): BlockingRect => {
    return {
        x: tileX * tileSize,
        y: tileY * tileSize,
        width: tileSize,
        height: tileSize
    };
};

export const findNearestSafePoint = (
    world: CollisionWorld,
    origin: CollisionPoint,
    radius: number,
    searchStep: number,
    maxSearchDistance: number
): CollisionPoint | null => {
    const clampedOrigin = clampToWorld(world, origin, radius);
    if (!collidesAt(world, clampedOrigin, radius)) {
        return clampedOrigin;
    }

    for (let distance = searchStep; distance <= maxSearchDistance; distance += searchStep) {
        for (let dx = -distance; dx <= distance; dx += searchStep) {
            for (let dy = -distance; dy <= distance; dy += searchStep) {
                if (Math.abs(dx) !== distance && Math.abs(dy) !== distance) {
                    continue;
                }
                const candidate = clampToWorld(world, {
                    x: clampedOrigin.x + dx,
                    y: clampedOrigin.y + dy
                }, radius);
                if (!collidesAt(world, candidate, radius)) {
                    return candidate;
                }
            }
        }
    }

    return null;
};
