import * as THREE from "three";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { drawBuildingDepth } from "./building-depth.js";

// Resolve straight into the composer's scene buffer. The AO pass consumes its
// resolved HDR texture and writes the other, non-multisampled composer buffer.
// This retains 4x scene antialiasing without copying another full-size HDR image.
export class MultisampleScenePass extends RenderPass {
    private readonly depth = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    private readonly instancedDepth = this.depth.clone();

    // Both variants may first appear well beyond the loading camera.
    async prepareDepth(renderer: THREE.WebGLRenderer): Promise<void> {
        // Position and normal attributes both affect Three’s program cache key.
        const geometry = new THREE.BoxGeometry();
        const instances = new THREE.InstancedMesh(geometry, this.instancedDepth, 1);
        const samples = new THREE.Group().add(new THREE.Mesh(geometry, this.depth), instances);
        try {
            await renderer.compileAsync(samples, this.camera, this.scene);
        } finally {
            instances.dispose();
            geometry.dispose();
        }
    }

    override dispose(): void {
        this.depth.dispose();
        this.instancedDepth.dispose();
        super.dispose();
    }

    override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget, deltaTime: number, maskActive: boolean): void {
        if (!this.renderToScreen && readBuffer.samples !== 4) throw new Error("The scene composer buffer must use 4x MSAA");
        // Insert depth once the world render list is ready, at
        // the first world draw, after the clear and any shadow-camera draws.
        const submit = renderer.renderBufferDirect;
        renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
            if (scene === this.scene && camera === this.camera && !scene.overrideMaterial) {
                renderer.renderBufferDirect = submit;
                drawBuildingDepth(renderer, scene, camera, this.depth, this.instancedDepth);
            }
            submit.call(renderer, camera, scene, geometry, material, object, group);
        };
        try {
            super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
        } finally {
            renderer.renderBufferDirect = submit;
        }
    }
}
