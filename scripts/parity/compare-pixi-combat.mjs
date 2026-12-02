// Run from the repository root with node --import tsx scripts/parity/compare-pixi-combat.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const versions = [
    ["v0.0.78", "legacy"], ["v0.0.79", "legacy"],
    ["28aecaf72cf825821bb2b7b03b05ac3c8328041c", "pixi-ts"], ["31032b92bf4890c6f884f4ee38015de1ad42db3e", "three"]
];
const tile = 64, top = tile * 48, center = top + 24;
const round = value => Math.round(value * 100) / 100;
const atBearing = (degrees, distance) => {
    const radians = degrees * Math.PI / 180;
    return { x: top + distance * Math.sin(radians), y: top - distance * Math.cos(radians) };
};
function moveTarget(target, start, bearing, speed, elapsed) {
    const radians = bearing * Math.PI / 180, travel = speed * elapsed / 1000;
    target.x = start.x + Math.cos(radians) * travel;
    target.y = start.y + Math.sin(radians) * travel;
}

function extract(ref, kind, base) {
    const dir = join(base, ref);
    mkdirSync(dir);
    const paths = kind === "legacy" ? ["client/src", "client/package.json", "server/src", "server/package.json", "shared"]
        : ["apps/client-ts/src", "apps/server-ts/src", "apps/server-ts/data/citySpawns.json", "packages", "tsconfig.base.json"];
    if (kind === "three") paths.push("apps/client-ts/public/assets/models/battlecity-defense-turret.glb");
    const archive = join(dir, "source.tar");
    execFileSync("git", ["archive", "--output=" + archive, ref, ...paths], { stdio: "inherit" });
    execFileSync("tar", ["-xf", archive, "-C", dir], { stdio: "inherit" });
    if (kind === "legacy") {
        // Vite loads the old shared .js modules as ESM. The historical server uses CommonJS.
        writeFileSync(join(dir, "shared/package.json"), '{"type":"module"}');
    } else {
        writeFileSync(join(dir, "package.json"), '{"type":"module"}');
        const scope = join(dir, "node_modules/@battlecity");
        mkdirSync(scope, { recursive: true });
        for (const pkg of ["sim-core", "protocol"]) symlinkSync("../../packages/" + pkg, join(scope, pkg));
    }
    return dir;
}

async function legacyAdapter(load, clock) {
    const { default: ItemFactory } = await load("client/src/factories/ItemFactory.js");
    const { default: BulletFactory } = await load("server/src/BulletFactory.js");
    const make = (target, type = 9) => {
        const player = { id: "pilot", city: 2, offset: target };
        let damage = 0;
        const server = new BulletFactory({ players: { pilot: player } }, {
            getPlayerTeam: () => player.city, applyDamage: (_id, amount) => { damage += amount; }
        });
        const game = { player, otherPlayers: {}, explosions: [], bulletFactory: { newBullet() {} },
            socketListener: { on() {}, sendBulletShot: payload => server.handleRequestFire({ id: player.id }, payload) } };
        const items = new ItemFactory(game);
        items.itemListHead = { id: "tower", ownerId: "owner", teamId: 1, isDefense: true, type, x: top, y: top, lastFired: 0 };
        return { server, damage: () => damage, fire: time => { clock(time); game.tick = time; items.cycle(); } };
    };
    return {
        shot(degrees, distance, type, strafeSpeed = 0) {
            const start = atBearing(degrees, distance), target = { ...start }, f = make(target, type);
            f.fire(1000);
            const b = [...f.server.bullets.values()][0];
            if (!b) return { fired: false, hit: false };
            for (let elapsed = 16; elapsed <= 1000 && !b._destroy; elapsed += 16) {
                moveTarget(target, start, degrees, strafeSpeed, elapsed);
                f.server.updateBullet(b, 16, 1000 + elapsed);
            }
            return { fired: true, hit: f.damage() > 0, damage: f.damage(), type: b.type, speed: round(b.speed * 1000),
                bearing: round((360 + Math.atan2(b.unitX, -b.unitY) * 180 / Math.PI) % 360) };
        },
        cadence() {
            const f = make(atBearing(0, 150)), times = [];
            for (let frame = 0; frame < 6 * 60; frame++) {
                const previous = f.server.bullets.size, time = 1000 + Math.round(frame * 1000 / 60);
                f.fire(time);
                if (f.server.bullets.size > previous) times.push(time - 1000);
            }
            return times;
        },
        grid() {
            const f = make({ x: top, y: top });
            return (dx, dy) => f.server.checkPlayerCollision({ x: center + dx, y: center + dy, shooterId: "owner", teamId: 1, damage: 8 });
        },
        playerMuzzle(heading) {
            const f = make({ x: top, y: top });
            f.server.handleRequestFire({ id: "pilot" }, { type: 0, angle: -heading });
            return [...f.server.bullets.values()][0];
        }
    };
}

async function typedAdapter(load, kind, clock) {
    const { createRuntimeState, DEFAULT_RUNTIME_CONFIG: config } = await load("apps/server-ts/src/runtime/types.ts");
    const { tickDefenseTurrets } = await load("apps/server-ts/src/domain/defense/DefenseTurretService.ts");
    const { tickBullets, createBulletFromRequest } = await load("apps/server-ts/src/runtime/bullet-runtime.ts");
    const { stepBulletAndResolve } = await load("packages/sim-core/src/combat.ts");
    const { createClientState } = await load("apps/client-ts/src/app/state.ts");
    const sendFire = kind === "three"
        ? (await load("apps/client-ts/src/app/three-game-actions.ts")).createThreeGameActions
        : (await load("apps/client-ts/src/app/intents.ts")).buildTickIntents;
    const make = (target, type = 9) => {
        const state = createRuntimeState(), emitter = { emit() {} };
        const player = { id: "pilot", city: 2, health: 40, maxHealth: 40, ...target };
        state.players.set(player.id, player);
        state.defenses.set("tower", { id: "tower", ownerId: "owner", cityId: 1, type, tileX: tile, tileY: tile, health: 100, maxHealth: 100 });
        return { state, emitter, fire: time => { clock(time); tickDefenseTurrets(state, config, emitter, time); } };
    };
    return {
        shot(degrees, distance, type, strafeSpeed = 0) {
            const start = atBearing(degrees, distance), f = make(start, type);
            f.fire(1000);
            const b = [...f.state.bullets.values()][0];
            if (!b) return { fired: false, hit: false };
            for (let elapsed = config.bulletTickMs; elapsed <= 2000 && f.state.bullets.size; elapsed += config.bulletTickMs) {
                clock(1000 + elapsed);
                moveTarget(f.state.players.get("pilot"), start, degrees, strafeSpeed, elapsed);
                tickBullets(f.state, config, f.emitter);
            }
            const damage = 40 - f.state.players.get("pilot").health;
            return { fired: true, hit: damage > 0, damage, type: b.type, speed: b.speed, bearing: ((b.direction + 8) % 32) * 360 / 32 };
        },
        cadence() {
            const f = make(atBearing(0, 150)), times = [];
            for (let time = 0; time < 6000; time += config.bulletTickMs) {
                const previous = f.state.bullets.size;
                f.fire(time + 1000);
                if (f.state.bullets.size > previous) times.push(time);
            }
            return times;
        },
        grid(tower) {
            const player = { id: "pilot", city: 2, x: center, y: center, health: 40, maxHealth: 40 };
            return (dx, dy) => stepBulletAndResolve({ id: "b", city: 1, ownerId: "owner", x: center + dx, y: center + dy,
                speed: 800, direction: 0, type: 1, isDefenseShot: tower }, 0, config.mapMax, config.mapMax, [player], []).kind === "hit_player";
        },
        playerMuzzle(heading) {
            const client = createClientState(), { state } = make({ x: top, y: top });
            Object.assign(client.local, { id: "pilot", x: top, y: top, direction: heading });
            client.debug.socketConnected = true;
            client.inventory.set(12, 1);
            client.controls.shoot = true;
            state.playerInventory.set("pilot", new Map([[12, 1]]));
            let payload;
            if (kind === "three") sendFire(client, (_type, shot) => { payload = shot; }).fire();
            else payload = sendFire(client, 10_000, 16).find(intent => intent.type === "bullet.fire.request").payload;
            const result = createBulletFromRequest(state, "pilot", payload, config, () => 1);
            assert.ok(result.ok);
            return result.value;
        }
    };
}

function countHitOffsets(footprint) {
    let count = 0;
    for (let dy = -32; dy <= 32; dy++) for (let dx = -32; dx <= 32; dx++) if (footprint(dx, dy)) count++;
    return count;
}

function hitCount(adapter, distance, type, firstBearing = 0, strafeSpeed = 0) {
    let hits = 0;
    for (let i = 0; i < 360; i++) {
        if (adapter.shot(i + firstBearing, distance, type, strafeSpeed).hit) hits++;
    }
    return hits;
}

function stationarySweep(adapter, distances, samplesPerDegree) {
    const byDistance = {}, count = 360 * samplesPerDegree;
    let reflections = 0, quarterTurns = 0;
    for (const distance of distances) {
        const outcomes = [];
        let shots = 0;
        for (let i = 0; i < count; i++) {
            const shot = adapter.shot(i / samplesPerDegree, distance, 9);
            if (shot.fired) shots++;
            outcomes.push(shot.hit);
        }
        byDistance[distance] = { hits: outcomes.filter(Boolean).length, shots };
        reflections += outcomes.filter((hit, i) => hit !== outcomes[(count - i) % count]).length;
        quarterTurns += outcomes.filter((hit, i) => hit !== outcomes[(i + count / 4) % count]).length;
    }
    return { byDistance, reflections, quarterTurns };
}

function measure(adapter) {
    const whole = stationarySweep(adapter, [120, 180, 220, 240, 260, 280, 300, 320, 340, 350, 360, 365, 370, 375, 380, 385, 390], 1);
    const towerHits = whole.byDistance;
    const originByHeading = Array.from({ length: 32 }, (_, heading) => {
        const b = adapter.playerMuzzle(heading), angle = heading * Math.PI / 16;
        assert.ok(b && Number.isFinite(b.x) && Number.isFinite(b.y));
        return round((b.x - center) * Math.sin(angle) - (b.y - center) * Math.cos(angle));
    });
    const times = adapter.cadence();
    assert.ok(times.length > 1);
    assert.equal(towerHits[120].hits, 360);
    for (const type of [10, 11]) {
        for (const distance of [120, 300, 380]) assert.equal(hitCount(adapter, distance, type), towerHits[distance].hits);
    }
    const additionalDistances = {};
    for (const distance of [145, 205, 255, 295, 325, 355, 368, 373, 377, 382]) {
        additionalDistances[distance] = hitCount(adapter, distance, 9, 0.5);
    }
    const movingTargetHitsAt240 = {};
    for (const speed of [-220, -80, 80, 220]) {
        movingTargetHitsAt240[speed] = hitCount(adapter, 240, 9, 0, speed);
    }
    const fine = stationarySweep(adapter, [120, 180, 205, 220, 240, 255, 265, 280, 300, 320, 340, 355, 360, 365, 370, 373, 375, 377, 380, 382, 385, 390], 8);
    const fineBearingHits = Object.fromEntries(Object.entries(fine.byDistance).map(([d, result]) => [d, result.hits]));
    return { tankHitOffsets: countHitOffsets(adapter.grid(false)), towerHitOffsets: countHitOffsets(adapter.grid(true)),
        reflectedHitMismatches: whole.reflections, quarterTurnHitMismatches: whole.quarterTurns,
        fineReflectedHitMismatches: fine.reflections, fineQuarterTurnHitMismatches: fine.quarterTurns,
        towerHits, fineBearingHits, additionalDistances, movingTargetHitsAt240, cardinalShotsAt300: [0, 90, 180, 270].map(b => adapter.shot(b, 300, 9)),
        towerTypesAt120: [9, 10, 11].map(type => adapter.shot(0, 120, type)),
        towerShotsInSixSeconds: times.length, shotIntervalsMs: [...new Set(times.slice(1).map((t, i) => t - times[i]))].sort((a, b) => a - b),
        playerMuzzleForwardByHeading: originByHeading };
}

async function measureBarrel(dir, load) {
    const { createLiveWorld } = await load("apps/client-ts/src/render/three/live-world.ts");
    const { createClientState } = await load("apps/client-ts/src/app/state.ts");
    const { applyServerEvent } = await load("apps/client-ts/src/app/network-events.ts");
    const bytes = readFileSync(join(dir, "apps/client-ts/public/assets/models/battlecity-defense-turret.glb"));
    const rig = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "")).scene;
    const errors = [];
    for (const orientation of [8, 16]) {
        const scene = new THREE.Scene(), state = createClientState();
        const world = createLiveWorld(scene, new THREE.Group(), new Map(), rig, () => new THREE.Group(), () => {}, () => {});
        const deliver = (type, payload) => {
            const event = { type, payload };
            world.observe(event);
            applyServerEvent(state, event);
        };
        deliver("defense.spawn", { id: "tower", cityId: 1, tileX: tile, tileY: tile, type: 9, health: 100, maxHealth: 100, orientation: 0 });
        world.update(state, 1 / 60);
        const direction = (orientation + 24) % 32;
        deliver("defense.update", { id: "tower", health: 100, maxHealth: 100, orientation });
        deliver("bullet.fired", { id: "shot", ownerId: "tower", city: 1, direction, position: { x: center, y: center }, speed: 800, type: 0 });
        world.update(state, 1 / 60);
        let muzzle;
        scene.traverse(part => { if (part.userData.role === "defense-muzzle") muzzle = part; });
        assert.ok(muzzle);
        const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(muzzle.getWorldQuaternion(new THREE.Quaternion()));
        forward.y = 0;
        const angle = direction * Math.PI / 16;
        errors.push(round(THREE.MathUtils.radToDeg(forward.angleTo(new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle))))));
    }
    return errors;
}

const cache = resolve(".cache");
mkdirSync(cache, { recursive: true });
const base = mkdtempSync(join(cache, "combat-replay-"));
const realNow = Date.now;
try {
    let now = 1000;
    Date.now = () => now;
    const clock = time => { now = time; };
    const results = {};
    for (const [ref, kind] of [...versions, ["workspace", "three"]]) {
        const dir = ref === "workspace" ? resolve(".") : extract(ref, kind, base);
        const load = path => import(pathToFileURL(join(dir, path)).href);
        const adapter = kind === "legacy" ? await legacyAdapter(load, clock) : await typedAdapter(load, kind, clock);
        results[ref] = measure(adapter);
        if (kind === "three") results[ref].barrelErrorDegreesFor90And180 = await measureBarrel(dir, load);
    }
    assert.deepEqual(results["v0.0.78"], results["v0.0.79"]);
    assert.equal(results.workspace.fineReflectedHitMismatches, 0);
    assert.equal(results.workspace.fineQuarterTurnHitMismatches, 0);
    console.log(JSON.stringify(results, null, 2));
} finally {
    Date.now = realNow;
    rmSync(base, { recursive: true });
}
