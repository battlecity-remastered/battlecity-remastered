import * as THREE from "three";
import { registerBuildingDepth } from "./building-depth.js";

type Group = {
  key: string;
  cells: THREE.InstancedMesh[];
  registered: number;
  proxy?: THREE.InstancedMesh;
};

// Spatial cells already store world-space matrices. Retain the same shader,
// material and local coordinates for every pass, including the depth prepass.
function allocate(first: THREE.InstancedMesh, capacity: number) {
  const proxy = new THREE.InstancedMesh(
    first.geometry,
    first.material,
    2 ** Math.ceil(Math.log2(capacity)),
  );
  proxy.name = "Visible building instances";
  proxy.layers.mask = first.layers.mask;
  proxy.castShadow = first.castShadow;
  if (first.customDepthMaterial)
    proxy.customDepthMaterial = first.customDepthMaterial;
  proxy.receiveShadow = first.receiveShadow;
  proxy.renderOrder = first.renderOrder;
  proxy.matrixAutoUpdate = false;
  proxy.frustumCulled = false;
  proxy.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  registerBuildingDepth(proxy);
  return proxy;
}

function compact(group: Group, view: THREE.Frustum, shadow: THREE.Frustum) {
  const { cells } = group;
  let capacity = 0;
  for (const cell of cells) capacity += cell.count;
  if (!group.proxy || group.proxy.instanceMatrix.count < capacity) {
    group.proxy?.dispose();
    group.proxy = allocate(cells[0]!, capacity);
  }
  const proxy = group.proxy;
  const geometry = proxy.geometry;
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  let count = 0;
  for (const cell of cells) {
    for (let i = 0; i < cell.count; i++) {
      cell.getMatrixAt(i, instance);
      extent.copy(geometry.boundingSphere!).applyMatrix4(instance);
      if (
        view.intersectsSphere(extent) ||
        (cell.castShadow && shadow.intersectsSphere(extent))
      )
        proxy.setMatrixAt(count++, instance);
    }
    cell.visible = false;
  }
  proxy.count = count;
  proxy.instanceMatrix.clearUpdateRanges();
  if (count) {
    proxy.instanceMatrix.addUpdateRange(0, count * 16);
    proxy.instanceMatrix.needsUpdate = true;
  }
  return proxy;
}

const instance = new THREE.Matrix4();
const extent = new THREE.Sphere();

export function createStructureInstances(scene: THREE.Scene) {
  const groups = new Map<string, Group>();
  const members = new WeakMap<THREE.InstancedMesh, Group>();
  const active: Group[] = [];
  function register(cell: THREE.InstancedMesh) {
    if (members.has(cell) || Array.isArray(cell.material)) return;
    const key = [
      cell.geometry.id,
      cell.material.uuid,
      cell.castShadow,
      cell.receiveShadow,
      cell.layers.mask,
      cell.renderOrder,
    ].join("/");
    let group = groups.get(key);
    if (!group) {
      group = { key, registered: 0, cells: [] };
      groups.set(key, group);
    }
    group.registered++;
    members.set(cell, group);
  }
  function unregister(cell: THREE.InstancedMesh) {
    const group = members.get(cell);
    if (!group) return;
    members.delete(cell);
    if (--group.registered === 0) {
      group.proxy?.dispose();
      groups.delete(group.key);
    }
  }

  // Only join cells already drawn by the same passes. Leave shadow-only
  // and camera-only casters to Three's ordinary per-pass frustum tests.
  function collect(view: THREE.Frustum, shadow: THREE.Frustum) {
    for (const cell of scene.children) {
      if (!(cell instanceof THREE.InstancedMesh)) continue;
      const group = members.get(cell);
      if (
        !group ||
        group.registered < 2 ||
        !cell.visible ||
        !cell.frustumCulled ||
        cell.children.length
      )
        continue;
      if (
        !view.intersectsObject(cell) ||
        (cell.castShadow && !shadow.intersectsObject(cell))
      )
        continue;
      if (!group.cells.length) active.push(group);
      group.cells.push(cell);
    }
  }

  function render(
    view: THREE.Frustum,
    shadow: THREE.Frustum,
    draw: () => void,
  ) {
    const roots = scene.children;
    const length = roots.length;
    try {
      collect(view, shadow);
      for (const group of active) {
        if (group.cells.length < 2) continue;
        const proxy = compact(group, view, shadow);
        if (proxy.count) roots.push(proxy);
      }
      draw();
    } finally {
      roots.length = length;
      for (const group of active) {
        for (const cell of group.cells) cell.visible = true;
        group.cells.length = 0;
      }
      active.length = 0;
    }
  }
  return {
    register,
    unregister,
    render,
    dispose() {
      for (const group of groups.values()) group.proxy?.dispose();
      groups.clear();
    },
  };
}
