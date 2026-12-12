import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { reuseColourVisibility } from "../src/render/three/ao-visibility.js";

test("AO hides only drawn points and lines without walking the scene", () => {
  const scene = new THREE.Scene();
  const ao = new GTAOPass(scene, new THREE.OrthographicCamera());
  const line = new THREE.LineSegments(),
    points = new THREE.Points(),
    mesh = new THREE.Mesh();
  const hidden = new THREE.Line(),
    offscreen = new THREE.Points();
  hidden.visible = false;
  scene.add(line, points, mesh, hidden, offscreen);
  const list = {
    opaque: [{ object: mesh }, { object: line }],
    transparent: [{ object: points }, { object: line }],
    transmissive: [{ object: hidden }],
  };
  const renderer = {
    renderLists: {
      get: (world: THREE.Scene, depth: number) => {
        assert.equal(world, scene);
        assert.equal(depth, 0);
        return list;
      },
    },
  } as unknown as THREE.WebGLRenderer;
  reuseColourVisibility(ao, renderer);
  const pass = ao as GTAOPass & {
    _overrideVisibility(): void;
    _restoreVisibility(): void;
    _visibilityCache: THREE.Object3D[];
  };
  try {
    pass._overrideVisibility();
    assert.deepEqual(pass._visibilityCache, [line, points]);
    assert.equal(line.visible, false);
    assert.equal(points.visible, false);
    assert.equal(mesh.visible, true);
    assert.equal(offscreen.visible, true);
    pass._restoreVisibility();
    assert.equal(line.visible, true);
    assert.equal(points.visible, true);
    assert.equal(hidden.visible, false);
    list.transparent.length = 0;
    pass._overrideVisibility();
    assert.equal(points.visible, true);
    pass._restoreVisibility();
  } finally {
    ao.dispose();
  }
});
