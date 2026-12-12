import type { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OrthographicCamera, RedFormat } from "three";

function useScalarOcclusion(ao: GTAOPass): void {
    // GTAO writes the same half-float to RGB. Expand it at the denoiser's
    // two reads, keeping the filtered output and blending path unchanged.
    const filter = ao.pdMaterial.fragmentShader;
    const scalarReads = ["vec3 center = texel.rgb;", "vec3 neighborColor = sampleTexel.rgb;", "vec3 denoised = texel.rgb;"];
    if (scalarReads.every(read => filter.includes(read))) {
        ao.gtaoRenderTarget.texture.format = RedFormat;
        ao.pdMaterial.fragmentShader = filter.replaceAll("texel.rgb", "texel.rrr").replace("sampleTexel.rgb", "sampleTexel.rrr");
    }
}

// Under diagonal orthographic projection, unprojecting the two samples
// returns the original positive and negative XY offsets. Keep Three's UVs
// and Z reconstruction, including its reversed-depth convention.
function simplifyViewDeltas(source: string): string {
    const delta = "viewDelta = sampleSceneViewPos - viewPos;";
    if (source.split(delta).length !== 3) return source;
    return source.replace(delta, "viewDelta = vec3(sampleViewOffset.xy, sampleSceneViewPos.z - viewPos.z);")
        .replace(delta, "viewDelta = vec3(-sampleViewOffset.xy, sampleSceneViewPos.z - viewPos.z);");
}

// The gameplay camera has a diagonal orthographic projection. Preserve the
// original perspective path; omit zero matrix products and homogeneous divide
// only for the orthographic path, including all original depth samples.
export const specialiseOrthographicAO = (ao: GTAOPass, supportsR16F: boolean): void => {
    if (!(ao.camera instanceof OrthographicCamera)) return;
    if (supportsR16F) useScalarOcclusion(ao);
    ao.gtaoMaterial.fragmentShader = simplifyViewDeltas(ao.gtaoMaterial.fragmentShader);
    for (const material of [ao.gtaoMaterial, ao.pdMaterial]) {
        material.fragmentShader = material.fragmentShader.replace(
            "vec4 viewSpacePosition = cameraProjectionMatrixInverse * clipSpacePosition;\n\t\t\treturn viewSpacePosition.xyz / viewSpacePosition.w;",
            "return clipSpacePosition.xyz * vec3(cameraProjectionMatrixInverse[0][0], cameraProjectionMatrixInverse[1][1], cameraProjectionMatrixInverse[2][2]) + cameraProjectionMatrixInverse[3].xyz;"
        );
    }
    ao.gtaoMaterial.fragmentShader = ao.gtaoMaterial.fragmentShader.replace(
        /vec4 sampleClipPos = cameraProjectionMatrix \* vec4\(sampleViewPos, 1\.\);\s+vec2 sampleUv = sampleClipPos\.xy \/ sampleClipPos\.w \* 0\.5 \+ 0\.5;/,
        `vec2 projectionScale = vec2(cameraProjectionMatrix[0][0], cameraProjectionMatrix[1][1]);
            vec2 sampleUv = (sampleViewPos.xy * projectionScale + cameraProjectionMatrix[3].xy) * 0.5 + 0.5;`
    ).replace(
        "pow(float(j + 1) / float(STEPS), distanceExponent)",
        "(distanceExponent == 2.0 ? (float(j + 1) / float(STEPS)) * (float(j + 1) / float(STEPS)) : pow(float(j + 1) / float(STEPS), distanceExponent))"
    ).replace("ao = pow(ao, scale);", "if (scale != 1.0) ao = pow(ao, scale);");
};
