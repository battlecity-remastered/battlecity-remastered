import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";

// GTAO normally copies the full HDR scene and then multiplies it by the
// denoised occlusion. Its Diffuse mode already supplies the scene texture
// and destination, so apply the same RGB and alpha factors during that draw.
export function combineAOOutput(ao: GTAOPass) {
  const copy = ao.copyMaterial;
  const output = "gl_FragColor = opacity * texel;";
  if (!copy.fragmentShader.includes(output)) return;

  const combined = copy.clone();
  const occlusion = { value: ao.pdRenderTarget.texture };
  const intensity = { value: ao.blendIntensity };
  Object.assign(combined.uniforms, { occlusion, intensity });
  combined.fragmentShader =
    "uniform sampler2D occlusion; uniform float intensity;\n" +
    copy.fragmentShader.replace(
      output,
      `
      vec4 ao = texture2D(occlusion, vUv);
      gl_FragColor = texel * vec4(mix(vec3(1.), ao.rgb, intensity), ao.a);
    `,
    );

  const render = ao.render.bind(ao);
  ao.render = (...args) => {
    if (ao.output !== GTAOPass.OUTPUT.Default || ao.renderToScreen)
      return render(...args);
    occlusion.value = ao.pdRenderTarget.texture;
    intensity.value = ao.blendIntensity;
    ao.copyMaterial = combined;
    ao.output = GTAOPass.OUTPUT.Diffuse;
    try {
      render(...args);
    } finally {
      ao.output = GTAOPass.OUTPUT.Default;
      ao.copyMaterial = copy;
    }
  };
  const dispose = ao.dispose.bind(ao);
  ao.dispose = () => {
    combined.dispose();
    dispose();
  };
}
