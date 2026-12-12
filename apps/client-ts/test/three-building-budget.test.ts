import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Mesh } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// Count instances in the exported scene, including moving parts, before city batching.
const budgets = [
    ["command-center", 7000, 13],
    ["housing", 3500, 8],
    ["research-center", 6000, 12],
    ["factory", 3500, 10],
    ["weapon-factory", 4000, 10],
    ["mine-factory", 5000, 12],
    ["rocket-factory", 9000, 11],
    ["orb-factory", 7000, 15],
] as const;

for (const [name, triangleLimit, groupLimit] of budgets) {
    test(`exported ${name} stays within its geometry budget`, async () => {
        const bytes = await readFile(new URL(`../public/assets/models/battlecity-${name}.glb`, import.meta.url));
        const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
        let triangles = 0;
        let groups = 0;
        scene.traverse((part) => {
            if (!(part instanceof Mesh)) return;
            const geometry = part.geometry;
            triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
            groups += Array.isArray(part.material) ? geometry.groups.length : 1;
        });
        assert.ok(triangles > 0 && triangles <= triangleLimit, `${triangles} triangles, limit ${triangleLimit}`);
        assert.ok(groups > 0 && groups <= groupLimit, `${groups} draw groups, limit ${groupLimit}`);
    });
}
