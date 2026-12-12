import { Frustum, Vector3, type DirectionalLight, type Sphere } from "three";

// The lowest visible receiver is the lava basin (~ -1.06 tiles). Leave
// extra depth below it, plus space for PCF taps and normal bias at the edges.
const receiverFloor = -2;

export function createShadowReceiverCull(sun: DirectionalLight) {
  const receivers = new Frustum();
  const ray = new Vector3();

  // Three's object test already transforms each bounding sphere to world space.
  // Intersect that sphere with both volumes without a second matrix transform.
  const shadow = sun.shadow.getFrustum();
  const intersects = shadow.intersectsSphere;
  const casts = (sphere: Sphere) =>
    intersects.call(shadow, sphere) && receivers.intersectsSphere(sphere);

  return (view: Frustum, render: () => void): void => {
    ray.subVectors(sun.target.position, sun.position);
    if (ray.y >= 0) return render();
    ray.divideScalar(-ray.y);

    // Along a sun ray the distance to each inward-facing camera plane
    // varies linearly. Its maximum is either at the caster or at the floor.
    // Tilt each plane to test that maximum with Three's world-space spheres.
    const { camera, mapSize, normalBias, radius } = sun.shadow;
    const texel = (camera.right - camera.left) / mapSize.x;
    const margin = Math.max(0.35, normalBias + (radius + Math.SQRT2) * texel);
    receivers.copy(view);
    for (const plane of receivers.planes) {
      const slope = Math.max(0, plane.normal.dot(ray));
      plane.normal.y += slope;
      plane.constant += margin - slope * receiverFloor;
      // A horizontal plane can flatten to a constant for a top-down view.
      if (plane.normal.lengthSq() > 0) plane.normalize();
    }

    shadow.intersectsSphere = casts;
    try {
      render();
    } finally {
      shadow.intersectsSphere = intersects;
    }
  };
}
