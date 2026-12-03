// Final image: scene → (colour, glow) → bloom on the glow → lens fringing → grade → vignette → grain.
// Materials decide what glows by writing to the "emissive" target, so bloom never smears the whole frame.
import * as THREE from 'three/webgpu';
import { pass, mrt, renderOutput, convertToTexture, output, emissive, uniform, screenUV, screenCoordinate, vec2, vec3, vec4, length, smoothstep, pow, mix, float, time, luminance, max, floor, hash, uint, uvec2 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';

export const POST_DEFAULTS = { exposure: 1, contrast: 1.08, saturation: 1.02, bloomStrength: 0.75, bloomRadius: 0.55, haloStrength: 0.22, haloThreshold: 1.1, fringe: 0.012, vignette: 0.55, vignetteStart: 0.35, grain: 0.045, grainFps: 24, dim: 1 };

export function createPost(renderer, scene, camera, { bloomOn = true, bloomScale = 0.5, antialias = true, params = {} } = {}) {
  const U = {}; const P = { ...POST_DEFAULTS, ...params }; for (const k in P) U[k] = uniform(P[k]);
  const scenePass = pass(scene, camera);
  scenePass.setMRT(mrt({ output, emissive }));
  const color = scenePass.getTextureNode('output'), glow = scenePass.getTextureNode('emissive');

  const c = screenUV.sub(0.5), off = c.mul(length(c)).mul(U.fringe);
  let img = vec3(color.sample(screenUV.add(off)).r, color.sample(screenUV).g, color.sample(screenUV.sub(off)).b);
  let bloomNode = null;
  if (bloomOn) {
    const base = color.sample(screenUV).rgb;
    const halo = base.mul(smoothstep(U.haloThreshold, U.haloThreshold.add(0.6), luminance(base))).mul(U.haloStrength);
    // max() drops a stray NaN before the blur can spread it over the whole frame
    bloomNode = bloom(vec4(max(glow.rgb.add(halo), 0), 1), U.bloomStrength, U.bloomRadius, 0);
    bloomNode.setResolutionScale(bloomScale);
    img = img.add(bloomNode.rgb);
  } else img = img.add(glow.rgb.mul(0.6));

  img = img.mul(U.exposure).mul(U.dim);
  img = max(mix(vec3(luminance(img)), img, U.saturation).div(0.18), 0).pow(vec3(U.contrast)).mul(0.18);
  img = img.mul(pow(smoothstep(float(1), U.vignetteStart, length(c).mul(1.25)), U.vignette));
  // animated grain, stronger in the shadows
  const fr = uint(floor(time.mul(U.grainFps))), px = uvec2(screenCoordinate.xy);
  const n = hash(px.x.add(px.y.mul(uint(1973))).add(fr.mul(uint(9277)))).sub(0.5);
  img = img.add(n.mul(U.grain).mul(mix(1, 0.35, smoothstep(0, 0.6, luminance(img)))));

  const pipeline = new THREE.RenderPipeline(renderer);
  if (antialias) { // smooth the thin wire and column edges: tone-map first, then FXAA on the finished picture
    pipeline.outputColorTransform = false;
    pipeline.outputNode = fxaa(convertToTexture(renderOutput(vec4(max(img, 0), 1))));
  } else pipeline.outputNode = vec4(max(img, 0), 1);
  return { pipeline, U, scenePass, render: () => pipeline.render(), bloom: bloomNode };
}
