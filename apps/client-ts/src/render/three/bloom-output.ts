import type { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import type { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

// The composite of all five mips lives in horizontal target zero. Leave
// that texture for the next pass and skip only the additive fullscreen draw.
export function combineBloomOutput(bloom: UnrealBloomPass, output: OutputPass) {
  const texture = { value: bloom.renderTargetsHorizontal[0]!.texture };
  const combine = { value: false };
  Object.assign(output.uniforms, { bloomMap: texture, combineBloom: combine });
  const renderBloom = bloom.render.bind(bloom);
  bloom.render = (...args) => {
    combine.value = false;
    const blend = bloom.blendMaterial;
    if (bloom.renderToScreen || !output.enabled || args[4] || !blend.visible)
      return renderBloom(...args);
    blend.visible = false;
    try {
      renderBloom(...args);
      texture.value = bloom.renderTargetsHorizontal[0]!.texture;
      combine.value = true;
    } finally {
      blend.visible = true;
    }
  };
  const renderOutput = output.render.bind(output);
  output.render = (...args) => {
    try {
      renderOutput(...args);
    } finally {
      combine.value = false;
    }
  };
}
