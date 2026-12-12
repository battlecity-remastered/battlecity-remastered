import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { groundNoise } from "./terrain-shaders.js";

// One 2048² RG16F target (16 MiB) for all ground meshes. A tile
// boundary crossing updates 1/32 of it per axis. Keep the high-frequency
// grain procedural so it still resolves at close zoom.
const tiles = 32;
const density = 64;
const size = tiles * density;

// Consecutive tile coordinates share the same physical slots across moves.
// Split only where the newly exposed strip wraps around the texture.
export function exposedStrips(
  previous: number,
  next: number,
): [number, number][] {
  if (previous === next) return [];
  const width = Math.abs(next - previous);
  if (width >= tiles) return [[0, tiles]];
  const start = THREE.MathUtils.euclideanModulo(
    Math.min(previous, next),
    tiles,
  );
  return start + width <= tiles
    ? [[start, width]]
    : [
        [start, tiles - start],
        [0, start + width - tiles],
      ];
}

export function createGroundCache() {
  const target = new THREE.WebGLRenderTarget(size, size, {
    format: THREE.RGFormat,
    type: THREE.HalfFloatType,
    depthBuffer: false,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
  });
  target.scissorTest = true;
  const origin = new THREE.Vector2();
  const span = { value: 0 };
  const invalidate = () => {
    span.value = 0;
  };
  const material = new THREE.ShaderMaterial({
    uniforms: { origin: { value: origin } },
    vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader:
      groundNoise +
      `
      uniform vec2 origin;
      void main(){
        vec2 p=origin+mod(gl_FragCoord.xy / ${density}.0-origin, ${tiles}.0);
        gl_FragColor=vec4(terrainDetail(p),0.,1.);
      }`,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new FullScreenQuad(material);
  const uniforms = {
    groundDetail: { value: target.texture },
    groundOrigin: { value: origin },
    groundSpan: span,
  };
  const draw = (
    renderer: THREE.WebGLRenderer,
    x: number,
    y: number,
    w: number,
    h: number,
  ) => {
    target.scissor.set(x * density, y * density, w * density, h * density);
    renderer.setRenderTarget(target);
    quad.render(renderer);
  };
  return {
    uniforms,
    invalidate,
    update(renderer: THREE.WebGLRenderer, x: number, z: number) {
      if (!renderer.extensions.has("EXT_color_buffer_float")) return;
      const left = Math.floor(x) - tiles / 2,
        top = Math.floor(z) - tiles / 2;
      if (span.value && origin.x === left && origin.y === top) return;
      const columns = exposedStrips(origin.x, left),
        rows = exposedStrips(origin.y, top);
      const previous = renderer.getRenderTarget();
      origin.set(left, top);
      try {
        if (!span.value || columns[0]?.[1] === tiles || rows[0]?.[1] === tiles)
          draw(renderer, 0, 0, tiles, tiles);
        else {
          for (const [start, width] of columns)
            draw(renderer, start, 0, width, tiles);
          for (const [start, height] of rows)
            draw(renderer, 0, start, tiles, height);
        }
        span.value = tiles;
      } catch (error) {
        invalidate();
        throw error;
      } finally {
        renderer.setRenderTarget(previous);
      }
    },
    dispose() {
      quad.dispose();
      material.dispose();
      target.dispose();
    },
  };
}
