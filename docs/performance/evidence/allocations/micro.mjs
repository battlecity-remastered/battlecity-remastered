import { execFileSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import { createClientState } from "../../../../apps/client-ts/src/app/state.js";
import { createLiveWorld } from "../../../../apps/client-ts/src/render/three/live-world.js";
import { createLiveRadarSites } from "../../../../apps/client-ts/src/render/three/inventory-radar.js";
import { collectStructureBlockingRects } from "../../../../apps/client-ts/src/gameplay/collision/collision-helpers.js";
mkdirSync(".cache", {recursive:true});
const folder = mkdtempSync(resolve(".cache","allocation-benchmark-"));
function baseline(path, extra = "") {
    const file = "apps/client-ts/src/" + path + ".ts";
    const source = execFileSync(
        "git",
        ["show", "8ddca2e8f31dcc549771b3ae57e59315f7c59fb7:" + file],
        { encoding: "utf8" },
    );
    const output = resolve(folder, path.split("/").at(-1) + ".ts");
    writeFileSync(
        output,
        source.replace(
            /from "([.][^"]+)"/g,
            (_, p) => 'from "' + resolve(dirname(file), p) + '"',
        ) + extra,
    );
    return import(output);
}
const { createLiveWorld: priorWorld } = await baseline(
    "render/three/live-world",
);
const { syncLiveSites } = await baseline(
    "render/three/inventory-radar",
    "\nexport {syncLiveSites};",
);
const { collectStructureBlockingRects: priorBlocks } = await baseline(
    "gameplay/collision/collision-helpers",
);
const state = createClientState(),
    center = { x: 100, y: 100 };
for (let i = 0; i < 281; i++) {
    const id = String(i);
    state.buildings.set(id, {
        id,
        type: 100 + (i % 13),
        tileX: 80 + 3 * (i % 20),
        tileY: 80 + 3 * Math.floor(i / 20),
        cityId: i % 8,
    });
}
const node = { append() {}, setAttribute() {}, remove() {} };
globalThis.document = { createElementNS: () => node };
const world = (f) =>
    f(
        new THREE.Scene(),
        new THREE.Group(),
        new Map(),
        new THREE.Group(),
        () => new THREE.Group(),
        () => {},
        () => {},
    );
const oldWorld = world(priorWorld),
    newWorld = world(createLiveWorld);
const sites = new Map(),
    newSites = createLiveRadarSites(node, node);
const cases = {
    collision: [
        () => priorBlocks(state),
        () => collectStructureBlockingRects(state),
    ],
    world: [
        () => oldWorld.update(state, 0.016),
        () => newWorld.update(state, 0.016),
    ],
    radar: [
        () => syncLiveSites(state, center, sites, node, node),
        () => newSites(state, center),
    ],
};
const rows = {};
for (const [name, fns] of Object.entries(cases)) {
    const times = [];
    for (const f of fns) for (let i = 0; i < 300; i++) f();
    for (let r = 0; r < 24; r++) {
        const row = [];
        for (const i of r % 2 ? [1, 0] : [0, 1]) {
            const f = fns[i],
                start = process.cpuUsage();
            for (let k = 0; k < 300; k++) f();
            const elapsed = process.cpuUsage(start);
            row[i] = (elapsed.user + elapsed.system) / 300;
        }
        times.push(row);
    }
    rows[name] = times;
}
console.log(JSON.stringify(rows));
