import * as THREE from "three";
import type { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { createShadowCache } from "./shadow-cache.js";

type Sample = {
  frame: number;
  mode: string;
  status: string;
  calls: number;
  triangles: number;
  cpu: number;
  gpu?: number;
};
const captures = new Set([1, 18, 39, 48, 59, 60, 61, 72, 100, 119]);
const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function pixels(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
) {
  const data = new Uint16Array(target.width * target.height * 4);
  renderer.readRenderTargetPixels(
    target,
    0,
    0,
    target.width,
    target.height,
    data,
  );
  if (!data.some((v, i) => i % 4 !== 3 && v !== 0))
    throw Error("Empty HDR readback");
  return data;
}

export async function shadowReplay(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  composer: EffectComposer,
  cropped: boolean,
  now: () => number,
  step: (frame: number) => void,
) {
  const sun = scene.children.find(
    (o): o is THREE.DirectionalLight =>
      o instanceof THREE.DirectionalLight && o.castShadow,
  );
  if (!sun) throw Error("Missing sun");
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  if (!ext) throw Error("Hardware GPU timer required");
  const cache = createShadowCache(renderer, sun, cropped);
  const samples: Sample[] = [],
    pending: { query: WebGLQuery; sample: Sample }[] = [];
  const comparisons: { frame: number; different: number }[] = [];
  const pass = composer.passes[0]!,
    render = pass.render,
    native = renderer.shadowMap.render;
  let frame = 0,
    mode = "control";
  function poll() {
    if (gl.getParameter(ext!.GPU_DISJOINT_EXT))
      throw Error("Disjoint GPU timer");
    while (
      pending.length &&
      gl.getQueryParameter(pending[0]!.query, gl.QUERY_RESULT_AVAILABLE)
    ) {
      const { query, sample } = pending.shift()!;
      sample.gpu = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(query);
    }
  }
  renderer.shadowMap.render = function (lights, world, camera) {
    const draw = () => native.call(this, lights, world, camera);
    if (world !== scene || !this.needsUpdate) return draw();
    const query = gl.createQuery()!;
    const { calls, triangles } = renderer.info.render;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    const start = now();
    try {
      if (mode === "control") draw();
      else cache.render(world, camera, draw);
    } finally {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
    }
    const sample = {
      frame,
      mode,
      fraction:
        mode === "control" || cache.status === "moving" ? 0 : cache.fraction,
      status: mode === "control" ? "native" : cache.status,
      cpu: now() - start,
      calls: renderer.info.render.calls - calls,
      triangles: renderer.info.render.triangles - triangles,
    };
    samples.push(sample);
    pending.push({ query, sample });
  };
  pass.render = function (...args) {
    let reference: Uint16Array | undefined;
    for (mode of frame % 2
      ? ["candidate", "control"]
      : ["control", "candidate"]) {
      renderer.shadowMap.needsUpdate = true;
      render.apply(this, args);
      if (!captures.has(frame)) continue;
      const image = pixels(renderer, args[2]);
      if (reference) {
        let different = 0;
        for (let i = 0; i < image.length; i++)
          if (image[i] !== reference[i]) different++;
        comparisons.push({ frame, different });
      }
      reference = image;
    }
  };
  try {
    for (frame = 0; frame < 120; frame++) {
      await nextFrame();
      poll();
      step(frame);
      if (gl.getError() !== gl.NO_ERROR)
        throw Error("WebGL error at frame " + frame);
    }
    for (let i = 0; i < 120 && pending.length; i++) {
      await nextFrame();
      poll();
    }
    if (pending.length || samples.length !== 240)
      throw Error("Incomplete shadow timers");
    return {
      cropped,
      framebuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      mapSize: sun.shadow.mapSize.toArray(),
      samples,
      comparisons,
      gpu: renderer.domElement.dataset.gpuRenderer,
      seed: 1729,
    };
  } finally {
    renderer.shadowMap.render = native;
    pass.render = render;
    for (const item of pending) gl.deleteQuery(item.query);
    cache.dispose();
  }
}
