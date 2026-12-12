import * as THREE from "three";
import type { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";

// Reproject alternating eight-pixel bands. Store raw AO, view depth
// relative to the camera's working range (for half-float precision), and
// the two screen-space normal components. A reused pixel writes an invalid
// depth so it cannot feed a second generation of history.
const sampleHistory = `
  vec3 viewNormal = getViewNormal(vUv);
  float surfaceZ = viewPos.z + 40.;
  vec2 previousUv = vUv + historyShift.xy;
  if (mod(floor(gl_FragCoord.x / 8.), 2.) == historyPhase &&
      all(greaterThan(previousUv, vec2(.005))) &&
      all(lessThan(previousUv, vec2(.995)))) {
    vec4 prior = textureLod(previousAO, previousUv, 0.);
    vec2 difference = prior.ba - viewNormal.xy;
    if (abs(prior.g - surfaceZ - historyShift.z) < .012 && dot(difference,difference) < .001) {
      gl_FragColor = vec4(prior.r, 1024., 0., 0.);
      return;
    }
  }
`;

export function enableAOHistory(
  ao: GTAOPass,
  camera: THREE.OrthographicCamera,
) {
  const material = ao.gtaoMaterial;
  const normal = "vec3 viewNormal = getViewNormal(vUv);";
  const output = "gl_FragColor = FRAGMENT_OUTPUT;";
  // Only use the scalar AO path, where the denoiser reads red exclusively.
  if (
    ao.gtaoRenderTarget.texture.format !== THREE.RedFormat ||
    !material.fragmentShader.includes(normal) ||
    !material.fragmentShader.includes(output)
  )
    return;
  const shift = new THREE.Vector3();
  const position = new THREE.Vector3(),
    rotation = new THREE.Quaternion(),
    projection = new THREE.Matrix4();
  const inverse = new THREE.Quaternion();
  ao.gtaoRenderTarget.texture.format = THREE.RGBAFormat;
  let history = ao.gtaoRenderTarget.clone();
  const previousAO = { value: history.texture },
    phase = { value: -1 };
  Object.assign(material.uniforms, {
    previousAO,
    historyShift: { value: shift },
    historyPhase: phase,
  });
  material.fragmentShader =
    `
 uniform highp sampler2D previousAO;
 uniform vec3 historyShift;
 uniform float historyPhase;
 ` +
    material.fragmentShader
      .replace(normal, sampleHistory)
      .replace(output, "gl_FragColor = vec4(ao, surfaceZ, viewNormal.xy);");
  let valid = false,
    band = 0,
    lastTime = 0;
  const render = ao.render.bind(ao),
    dispose = ao.dispose.bind(ao);
  ao.render = (...args) => {
    const now = performance.now();
    const current = ao.gtaoRenderTarget;
    const resized =
      current.width !== history.width || current.height !== history.height;
    if (resized) history.setSize(current.width, current.height);
    const reuse =
      valid &&
      !resized &&
      now - lastTime < 100 &&
      camera.projectionMatrix.equals(projection) &&
      Math.abs(camera.quaternion.dot(rotation)) > 1 - 1e-12 &&
      position.distanceToSquared(camera.position) < 1;
    shift
      .subVectors(camera.position, position)
      .applyQuaternion(inverse.copy(camera.quaternion).invert());
    shift.x *= camera.projectionMatrix.elements[0] * 0.5;
    shift.y *= camera.projectionMatrix.elements[5] * 0.5;
    band = 1 - band;
    phase.value = reuse ? band : -1;
    previousAO.value = history.texture;
    ao.pdMaterial.uniforms.tDiffuse!.value = current.texture;
    valid = false;
    render(...args);
    projection.copy(camera.projectionMatrix);
    rotation.copy(camera.quaternion);
    position.copy(camera.position);
    lastTime = now;
    valid = true;
    ao.gtaoRenderTarget = history;
    history = current;
  };
  ao.dispose = () => {
    history.dispose();
    dispose();
  };
  return () => {
    valid = false;
  };
}
