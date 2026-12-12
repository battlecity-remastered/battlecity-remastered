import type { Object3D, WebGLRenderer } from "three";
import type { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";

type Drawable = Object3D & {
  isPoints?: boolean;
  isLine?: boolean;
  isLine2?: boolean;
};

// The same camera renders colour immediately before AO. AO only removes
// layers, so its points and lines are a subset of the colour render list.
// Keep Three's own restore step and leave unknown GTAOPass versions alone.
export function reuseColourVisibility(
  ao: GTAOPass,
  renderer: WebGLRenderer,
): void {
  const pass = ao as GTAOPass & {
    _overrideVisibility?: () => void;
    _visibilityCache?: Object3D[];
  };
  const cache = pass._visibilityCache;
  if (!Array.isArray(cache) || typeof pass._overrideVisibility !== "function")
    return;

  const hide = (items: ReadonlyArray<{ object: Drawable }>): void => {
    for (const { object } of items) {
      if (
        object.visible &&
        (object.isPoints || object.isLine || object.isLine2)
      ) {
        object.visible = false;
        cache.push(object);
      }
    }
  };

  pass._overrideVisibility = () => {
    const list = renderer.renderLists.get(ao.scene, 0);
    hide(list.opaque);
    hide(list.transmissive);
    hide(list.transparent);
  };
}
