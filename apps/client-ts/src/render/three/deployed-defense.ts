import * as THREE from "three";
import { trackAngle } from "./turret-tracking.js";

// Encloses the raised receivers, swept barrel and full recoil, in tile units.
export const DEPLOYED_DEFENSE_RADIUS = 2;

// Three updates descendants even when a whole group is hidden. A returning
// defense refreshes its full rig on the first visible frame.
class DefenseRoot extends THREE.Group {
    override updateMatrixWorld(force = false): void {
        if (this.visible || force) super.updateMatrixWorld(force);
    }
}

// Only the presentation unfolds. The server's one-tile collider is active as
// soon as deployment succeeds, independent of frame rate or animation progress.
export const createDeployedDefense = (type:number, turret:THREE.Object3D, item:THREE.Object3D|undefined, unfold=true) => {
    const root=new DefenseRoot();root.userData.defenseType=type;
    const body=type===8?(item?.clone(true)??new THREE.Group()):turret.clone(true);
    root.add(body);
    let head:THREE.Object3D|undefined,gun:THREE.Object3D|undefined;
    body.traverse(part=>{if(part.userData.role==="defense-head")head=part;if(part.userData.role==="defense-gun")gun=part;});
    // Sleeper and plasma retain their DX product silhouettes on the full-height
    // hydraulic tower, rather than borrowing the standard cannon receiver.
    if(type>=10 && head && item){for(const child of head.children)child.visible=false;const receiver=item.clone(true);receiver.position.y=-.11;head.add(receiver);gun=undefined;}
    const rest=gun?.position.clone(), scale=body.scale.clone();
    const owned:THREE.MeshStandardMaterial[]=[];
    body.traverse(part=>{if(part instanceof THREE.Mesh){const convert=(material:THREE.Material)=>{if(!(material instanceof THREE.MeshStandardMaterial)||material.emissive.getHex()===0)return material;const clone=material.clone();clone.onBeforeCompile=material.onBeforeCompile;clone.customProgramCacheKey=material.customProgramCacheKey;clone.userData.activationIntensity=material.emissiveIntensity;owned.push(clone);return clone;};part.material=Array.isArray(part.material)?part.material.map(convert):convert(part.material);}});
    let elapsed = unfold ? 0 : 2, recoil = 0;
    let yaw: number | undefined;
    let revealed = true;

    const applyPose = (): void => {
        const t = THREE.MathUtils.clamp(elapsed / 1.35, 0, 1), lift = t * t * (3 - 2 * t);
        body.scale.set(scale.x * (.62 + .38 * lift), scale.y * (.075 + .925 * lift), scale.z * (.62 + .38 * lift));
        if (head) {
            if (yaw !== undefined) head.rotation.y = yaw;
            head.scale.setScalar(.18 + .82 * THREE.MathUtils.smoothstep(t, .32, 1));
        }
        if (gun && rest) { gun.position.copy(rest); gun.position.z += recoil; }
        const activation = THREE.MathUtils.smoothstep(t, .55, 1), pulse = 1 + .12 * Math.sin(elapsed * 4);
        for (const material of owned) material.emissiveIntensity = Number(material.userData.activationIntensity) * activation * pulse;
        root.userData.deploymentProgress = t;
    };
    const update = (dt: number, orientation?: number, fired = false): void => {
        elapsed += Math.max(0, dt);
        // The servo is step-limited. Advance the same trajectory through every
        // heading change offscreen so it agrees on the very first frame back.
        if (head && orientation !== undefined) yaw = trackAngle(yaw ?? head.rotation.y, -orientation * Math.PI / 16, dt);
        if (fired) recoil = .07;
        if (recoil) recoil *= Math.exp(-dt * 18);
        if (root.visible) applyPose();
    };
    applyPose();
    return {
        root, update,
        setVisibility(allowed: boolean, inView: boolean): void {
            if (type === 10 && allowed && !revealed) elapsed = 0;
            revealed = allowed;
            root.visible = allowed && inView;
        },
        prepareForDestruction(): void {
            // A collapse can travel into view. Clone the current pose and keep
            // the gameplay concealment of an unrevealed sleeper.
            root.visible = revealed;
            if (revealed) applyPose();
        },
        reveal(): void { elapsed = 0; applyPose(); },
        dispose(): void { for (const material of owned) material.dispose(); }
    };
};
