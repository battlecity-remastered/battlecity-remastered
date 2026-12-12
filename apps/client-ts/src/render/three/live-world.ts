import type { KnownTypedEventEnvelope } from "@battlecity/protocol";
import * as THREE from "three";
import type { ClientState } from "../../app/state.js";
import { isHiddenEnemyProximityHazard } from "../items/hazard-visibility.js";
import { isDefenseVisibleToLocalPlayer } from "../parity/defense-visibility.js";
import { createBombFuse } from "./bomb-fuse.js";
import { createDeployedDefense, DEPLOYED_DEFENSE_RADIUS } from "./deployed-defense.js";
import type { IndustrialBuilding } from "./industrial-demo.js";
import { createSupportBuilding } from "./support-buildings.js";
import { createTankCloak } from "./tank-cloak.js";
import { isMayorTank, updateTankRole, updateTankTeam } from "./tank-role.js";
import { wrapSignedAngle } from "./turret-tracking.js";
import { configureGroundPickupLayer } from "./ground-pickup-layer.js";

type DefenseView = { camera: THREE.Frustum; shadow: THREE.Frustum };

// World models follow authoritative collections. Geometry/materials are shared
// with loaded templates; deleting an entity never disposes another one's assets.
export const createLiveWorld = (scene: THREE.Scene, tankTemplate: THREE.Object3D, items: ReadonlyMap<number, THREE.Object3D>, turret: THREE.Object3D, industrial: (building: IndustrialBuilding) => THREE.Object3D, animateItem: (type: number, model: THREE.Object3D) => void, release: (model: THREE.Object3D) => void, destroy?: (model: THREE.Object3D) => boolean, register?: (model: THREE.Object3D) => void) => {
    const players = new Map<string, THREE.Object3D>(), buildings = new Map<string, THREE.Object3D>(), hazards = new Map<string, THREE.Object3D>(), defenses = new Map<string, THREE.Object3D>(), outputs = new Map<string, THREE.Object3D>();
    const deployments = new Map<string, ReturnType<typeof createDeployedDefense>>();
    const destroyedIds = new Set<string>();
    const firingHeadings = new Map<string, number>();
    let hydrated = false;
    const fuses = new Map<string, ReturnType<typeof createBombFuse>>();
    const cloaks = new Map<string, ReturnType<typeof createTankCloak>>();
    const removeMissing = (models: Map<string, THREE.Object3D>, ids: { has: (id: string) => boolean }): void => {
        models.forEach((model, id) => {
            if (ids.has(id)) return;
            const destroyed = destroyedIds.delete(id), deployment = deployments.get(id);
            if (destroyed) deployment?.prepareForDestruction();
            deployment?.dispose(); deployments.delete(id);
            cloaks.get(id)?.dispose(); cloaks.delete(id);
            fuses.get(id)?.dispose(); fuses.delete(id);
            release(model);
            if (!destroyed || !destroy?.(model)) {
                if (model.userData.commandCenter) model.visible = false;
                else model.removeFromParent();
            }
            models.delete(id);
        });
    };
    const itemModel = (type: number): THREE.Object3D => { const model = items.get(type)?.clone(true) ?? new THREE.Group(); configureGroundPickupLayer(model); model.position.y = type === 5 ? 0.1 : 0.048; animateItem(type, model); scene.add(model); return model; };
    const createBuilding = (building: ClientState["buildings"] extends Map<string, infer B> ? B : never): THREE.Object3D => {
        if (building.type === 0) { const existing = scene.children.find(root => root.userData.renderTileX === building.tileX && root.userData.renderTileY === building.tileY); if (existing) { existing.visible = true; return existing; } return new THREE.Group(); }
        if (building.type >= 400 || (building.type >= 100 && building.type <= 112)) return industrial({ ...building, kind: building.type >= 400 ? "research" : building.type === 105 ? "orb-factory" : "factory" });
        const model = createSupportBuilding(building.type); model.position.set(building.tileX - 256 + 1.5, 0, building.tileY - 256 + (building.type === 200 ? 1 : 1.5)); scene.add(model); return model;
    };
    const updatePlayers = (state: ClientState, dt: number) => {
        removeMissing(players, state.remotePlayers);
        const alpha = state.remotePlayers.size ? 1 - Math.exp(-dt * 14) : 0;
        for (const [id, player] of state.remotePlayers) {
            let model = players.get(id); if (!model) { model = tankTemplate.clone(true); scene.add(model); players.set(id, model); cloaks.set(id, createTankCloak(model)); model.position.set((player.x + 24) / 48 - 256, 0, (player.y + 24) / 48 - 256); model.rotation.y = -player.direction * Math.PI / 16; }
            updateTankRole(model, isMayorTank(state, id)); updateTankTeam(model, player.city !== state.local.city, player.isScoreLeader);
            const cloaked = (player.cloakedUntil ?? 0) > Date.now(); model.visible = !cloaked || player.city === state.local.city; cloaks.get(id)?.update(cloaked);
            model.position.x += ((player.x + 24) / 48 - 256 - model.position.x) * alpha; model.position.z += ((player.y + 24) / 48 - 256 - model.position.z) * alpha; const target = -player.direction * Math.PI / 16; model.rotation.y += wrapSignedAngle(target - model.rotation.y) * alpha;
        }
    };
    const updateHazards = (state: ClientState) => {
        removeMissing(hazards, state.hazards);
        for (const [id, hazard] of state.hazards) { let model = hazards.get(id); if (!model) { model = itemModel(hazard.type); hazards.set(id, model); if (hazard.type === 3) fuses.set(id, createBombFuse(model)); } fuses.get(id)?.update(Date.now(), hazard.armed && hazard.active !== false ? hazard.fuseEndsAt : undefined); model.visible = !isHiddenEnemyProximityHazard(state.local.city, hazard); model.position.set((hazard.x + 24) / 48 - 256, hazard.type === 5 ? 0.1 : 0.048, (hazard.y + 24) / 48 - 256); }
    };
    const defenseBounds = new THREE.Sphere(new THREE.Vector3(), DEPLOYED_DEFENSE_RADIUS);
    const inDefenseView = (position: THREE.Vector3, view?: DefenseView): boolean => {
        if (!view) return true; // Hydrate all models during loading.
        defenseBounds.center.copy(position);
        return view.camera.intersectsSphere(defenseBounds) || view.shadow.intersectsSphere(defenseBounds);
    };
    const updateDefenses = (state: ClientState, dt: number, view?: DefenseView): void => {
        removeMissing(defenses, state.defenses);
        state.defenses.forEach((defense, id) => {
            let deployment = deployments.get(id);
            if (!deployment) {
                deployment = createDeployedDefense(defense.type, turret, items.get(defense.type), hydrated);
                scene.add(deployment.root);
                defenses.set(id, deployment.root);
                deployments.set(id, deployment);
            }
            const position = deployment.root.position;
            position.set(defense.tileX - 256 + .5, 0, defense.tileY - 256 + .5);
            const allowed = isDefenseVisibleToLocalPlayer(state, defense);
            deployment.setVisibility(allowed, inDefenseView(position, view));
            const shotHeading = firingHeadings.get(id);
            if (allowed) deployment.update(dt, shotHeading ?? defense.orientation, shotHeading !== undefined);
        });
        firingHeadings.clear();
        hydrated = true;
    };
    return {
        playerModels: players as ReadonlyMap<string, THREE.Object3D>,
        observe(event: KnownTypedEventEnvelope): void {
            if (event.type === "bullet.fired") {
                // Projectile heading zero points east. Model heading zero points north.
                firingHeadings.set(event.payload.ownerId, (event.payload.direction + 8) % 32);
            }
            if (event.type === "building.demolished" || (event.type === "defense.remove" && (event.payload.reason === "destroyed" || event.payload.reason === "city_orbed"))) { destroyedIds.add(event.payload.id); if (destroyedIds.size > 256) destroyedIds.delete(destroyedIds.values().next().value!); }
        }, update(state: ClientState, dt: number, view?: DefenseView): void {
            updatePlayers(state, dt);
            removeMissing(buildings, state.buildings);
            // Map.forEach avoids allocating an [id, value] pair for every building.
            state.buildings.forEach((building, id) => {
                if (buildings.has(id)) return;
                const model = createBuilding(building);
                model.userData.renderTileX = building.tileX;
                model.userData.renderTileY = building.tileY;
                register?.(model);
                buildings.set(id, model);
            });
            updateHazards(state);
            updateDefenses(state, dt, view);
            // The 3D arrow pad is centred on the middle tile of the dispatch row,
            // matching demo cargo; legacy sprite offsets sit off-centre on this model.
            const outputIds = new Set<string>();
            state.buildings.forEach((building, id) => {
                if (building.type < 100 || building.type > 112) return;
                const type = building.type - 100;
                if ((state.factoryStock.get(building.cityId)?.get(type) ?? 0) <= 0) return;
                outputIds.add(id);
                let model = outputs.get(id);
                if (!model) { model = itemModel(type); outputs.set(id, model); }
                model.position.set(building.tileX - 256 + 1.5, type === 5 ? 0.1 : 0.048, building.tileY - 256 + 2.5);
            });
            removeMissing(outputs, outputIds);
        }
    };
};
