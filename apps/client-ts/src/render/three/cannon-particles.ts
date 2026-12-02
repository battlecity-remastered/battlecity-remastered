import * as THREE from "three";
import type { CombatPoint } from "./demo-combat.js";
import { fragmentShader1, vertexShader1 } from "./cannon-effects-shaders.js";

const CAPACITY = 512;

const particleAttribute = (size: number): THREE.BufferAttribute =>
    new THREE.BufferAttribute(new Float32Array(CAPACITY * size), size).setUsage(THREE.DynamicDrawUsage);

// Keep earlier writes pending until Three consumes them, including when several
// bursts reuse the ring before the next draw.
const dirtySlots = (attribute: THREE.BufferAttribute, first: number, last: number): void => {
    const start = first * attribute.itemSize,
        end = (last + 1) * attribute.itemSize;
    const pending = attribute.updateRanges[0];
    if (pending) {
        const limit = Math.max(end, pending.start + pending.count);
        pending.start = Math.min(start, pending.start);
        pending.count = limit - pending.start;
    } else {
        attribute.addUpdateRange(start, end - start);
    }
    attribute.needsUpdate = true;
};

export const createCannonParticles = (scene: THREE.Scene, groundHeight: (x: number, z: number) => number) => {
    const geometry = new THREE.BufferGeometry();
    const positions = particleAttribute(3),
        colors = particleAttribute(3),
        sizes = particleAttribute(1);
    const opacities = particleAttribute(1),
        kinds = particleAttribute(1);
    geometry.setAttribute("position", positions);
    geometry.setAttribute("particleColor", colors);
    geometry.setAttribute("particleSize", sizes);
    geometry.setAttribute("particleOpacity", opacities);
    geometry.setAttribute("particleKind", kinds);
    geometry.setDrawRange(0, 0);
    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { particleRatio: { value: Math.min(window.devicePixelRatio, 1.75) } },
        vertexShader: vertexShader1,
        fragmentShader: fragmentShader1
    });
    const cloud = new THREE.Points(geometry, material);
    cloud.frustumCulled = false;
    scene.add(cloud);

    const particles = Array.from({ length: CAPACITY }, () => ({
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        color: new THREE.Color(),
        age: 0,
        life: 0,
        size: 0,
        kind: 0,
        newColor: false
    }));
    const live = new Set<number>();
    let cursor = 0;
    const emit = (
        origin: CombatPoint,
        velocity: THREE.Vector3,
        kind: number,
        size: number,
        life: number,
        color: THREE.Color
    ): void => {
        const index = cursor;
        cursor = (cursor + 1) % CAPACITY;
        const p = particles[index]!;
        p.position.set(origin.x, origin.y, origin.z);
        p.velocity.copy(velocity);
        p.age = 0;
        p.life = life;
        p.size = size;
        p.kind = kind;
        p.color.copy(color);
        p.newColor = true;
        live.add(index);
        if (kinds.getX(index) !== kind) {
            kinds.setX(index, kind);
            dirtySlots(kinds, index, index);
        }
    };

    const update = (dt: number): void => {
        if (!live.size) return;
        let first = CAPACITY,
            last = -1;
        for (const index of live) {
            first = Math.min(first, index);
            last = Math.max(last, index);
            const p = particles[index]!;
            p.age += dt;
            const life = p.age / p.life;
            if (life >= 1) {
                live.delete(index);
                opacities.setX(index, 0);
                continue;
            }
            const spark = p.kind === 1;
            p.velocity.multiplyScalar(Math.exp(-dt * (spark ? 0.8 : 2.0)));
            p.velocity.y += dt * (p.kind === 0 ? 0.35 : spark ? -4.2 : -0.65);
            p.position.addScaledVector(p.velocity, dt);
            if (spark) {
                const floor = groundHeight(p.position.x, p.position.z) + 0.015;
                if (p.position.y < floor) {
                    p.position.y = floor;
                    p.velocity.y = Math.abs(p.velocity.y) * 0.2;
                }
            }
            positions.setXYZ(index, p.position.x, p.position.y, p.position.z);
            sizes.setX(index, p.size * (spark ? 1 : 1 + life * 3));
            opacities.setX(index, (spark ? 0.85 : p.kind === 2 ? 0.3 : 0.23) * Math.pow(1 - life, 1.5));
            if (p.newColor) {
                colors.setXYZ(index, p.color.r, p.color.g, p.color.b);
                dirtySlots(colors, index, index);
                p.newColor = false;
            }
        }
        // Keep the original slot order for transparent blending across ring wrap.
        geometry.setDrawRange(first, live.size ? last - first + 1 : 0);
        dirtySlots(opacities, first, last);
        if (live.size) {
            dirtySlots(positions, first, last);
            dirtySlots(sizes, first, last);
        }
    };
    return { emit, update };
};
