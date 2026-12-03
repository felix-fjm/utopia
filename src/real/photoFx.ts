/**
 * "Photoreal" edition for the Google Photorealistic 3D Tiles (City-Tour XL · MacBook Pro Extended).
 *
 * Same principle as an image-to-image edit, but in real time: the Google data stays the base, and a
 * shader recognises surface types in the photo textures (colour + height above the water + surface
 * slope, calibrated on real Sydney captures) and re-renders just those surfaces:
 *  - water: animated wave normals, reflection of the actual sky, Fresnel, sun glitter – keeps the
 *    captured colour (turquoise shallows, dark deep water) as the body colour
 *  - vegetation: leaf-scale micro detail, canopy depth, slight wind shimmer
 *  - glass facades: sky reflection and sun highlights
 *  - everything: texture sharpening (unsharp mask) and gentle relighting from the geometry
 * plus a post chain: bloom on highlights, filmic highlight roll-off, contrast/vibrance, contrast-
 * adaptive sharpening and a light vignette.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export const fxUniforms = {
  uFxOn: { value: 1 },
  uFxTime: { value: 0 },
  /** local y of the sea surface */
  uFxWater: { value: 0 },
  uFxZen: { value: new THREE.Color('#3a6fb8') },
  uFxHor: { value: new THREE.Color('#c8d8e8') },
};

const VERT_DECL = 'varying vec3 vFxPos;\n';
const VERT_MAIN = '\n  vFxPos = (modelMatrix * vec4(transformed, 1.0)).xyz;';

const FRAG_DECL = /* glsl */ `
uniform float uFxOn, uFxTime, uFxWater;
uniform vec3 uFxZen, uFxHor;
varying vec3 vFxPos;
float fxH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float fxN(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fxH(i), fxH(i + vec3(1, 0, 0)), f.x), mix(fxH(i + vec3(0, 1, 0)), fxH(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(fxH(i + vec3(0, 0, 1)), fxH(i + vec3(1, 0, 1)), f.x), mix(fxH(i + vec3(0, 1, 1)), fxH(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;

const FRAG_MAIN = /* glsl */ `
#ifdef USE_MAP
if (uFxOn > 0.5) {
  vec3 c = diffuseColor.rgb;
  // unsharp mask in texture space (one texel ring at the current footprint)
  vec2 du = dFdx(vMapUv), dv = dFdy(vMapUv);
  vec3 bl = (texture2D(map, vMapUv + du).rgb + texture2D(map, vMapUv - du).rgb + texture2D(map, vMapUv + dv).rgb + texture2D(map, vMapUv - dv).rgb) * 0.25;
  c = max(c + (c - bl * diffuse) * 0.5, 0.0);
  vec3 V = normalize(cameraPosition - vFxPos);
  vec3 N = normalize(cross(dFdx(vFxPos), dFdy(vFxPos)));
  if (dot(N, V) < 0.0) N = -N;
  float flatS = smoothstep(0.8, 0.95, abs(N.y));
  float vert = 1.0 - smoothstep(0.3, 0.55, abs(N.y));
  float mx = max(c.r, max(c.g, c.b)), lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // classification (calibrated on Google captures; colours are linear here)
  float waterC = max(smoothstep(0.0, 0.05, (c.g + c.b) * 0.5 - c.r) * smoothstep(0.35, 0.2, mx),
                     smoothstep(0.1, 0.05, lum) * smoothstep(-0.005, 0.01, c.b - c.r) * smoothstep(0.015, 0.0, c.g - c.b))
               * smoothstep(0.03, 0.0, c.g - c.b - 0.1);
  float low = smoothstep(uFxWater + 3.5, uFxWater + 1.2, vFxPos.y);
  float water = waterC * low * flatS;
  float veg = smoothstep(0.0, 0.03, c.g - c.r) * smoothstep(0.0, 0.03, c.g - c.b) * (1.0 - water);
  float glass = smoothstep(0.07, 0.03, lum) * smoothstep(0.0, 0.015, c.b - c.g) * smoothstep(0.0, 0.01, c.b - c.r) * vert * (1.0 - low);
  // gentle relighting from the real geometry (the photos already carry their own light)
  float ndl = max(dot(N, uSunDir), 0.0);
  c *= mix(1.0, 0.86 + 0.32 * ndl, 0.5 * (1.0 - water));
  // vegetation: leaf-scale detail, canopy depth, a little wind
  if (veg > 0.01) {
    vec3 vc;
    if (flatS > 0.5) {
      // lawn / fields: fine grass grain and mowing stripes, no leaves
      float gr = fxN(vFxPos * vec3(7.0, 1.0, 7.0)) * 0.6 + fxN(vFxPos * vec3(23.0, 1.0, 23.0)) * 0.4;
      vc = c * (0.9 + 0.2 * gr);
    } else {
      // tree canopies: leaf clusters on three scales, sun side warmer, undersides and gaps darker, a little wind
      vec3 w = vec3(sin(uFxTime * 1.3 + vFxPos.x * 0.2) * 0.04, 0.0, cos(uFxTime * 1.1 + vFxPos.z * 0.2) * 0.04);
      float n1 = fxN(vFxPos * 1.4 + w * 10.0), n2 = fxN(vFxPos * 4.2 + w * 25.0), n3 = fxN(vFxPos * 11.0);
      float leaf = n1 * 0.45 + n2 * 0.35 + n3 * 0.2;
      float gaps = smoothstep(0.42, 0.18, leaf);
      float sun = max(dot(N, uSunDir), 0.0);
      float under = smoothstep(0.1, -0.5, N.y);
      vc = c * (0.62 + 0.75 * leaf) * mix(1.0, 0.45, gaps) * mix(1.0, 0.6, under);
      vc *= 0.82 + 0.45 * sun;
      vc = mix(vc, vc * vec3(1.08, 1.06, 0.86), sun * leaf * 0.6);
    }
    vc = mix(vec3(dot(vc, vec3(0.333))), vc, 1.12);
    c = mix(c, vc, veg * 0.9);
  }
  // water: moving surface reflecting the sky, captured colour stays the body colour
  if (water > 0.01) {
    vec2 p = vFxPos.xz; float t = uFxTime;
    vec3 wn = normalize(vec3(
      sin(p.x * 0.21 + t * 1.1) * 0.45 + sin(p.x * 0.53 + p.y * 0.31 + t * 1.7) * 0.3 + (fxN(vec3(p * 0.9, t * 0.6)) - 0.5) * 0.9 + (fxN(vec3(p * 3.1, t * 1.3)) - 0.5) * 0.35,
      6.0,
      sin(p.y * 0.19 - t * 0.9) * 0.45 + sin(p.y * 0.61 - p.x * 0.27 + t * 1.3) * 0.3 + (fxN(vec3(p * 0.9 + 7.0, t * 0.6)) - 0.5) * 0.9 + (fxN(vec3(p * 3.1 + 3.0, t * 1.3)) - 0.5) * 0.35));
    float fres = 0.02 + 0.55 * pow(1.0 - max(dot(wn, V), 0.0), 5.0);
    vec3 R = reflect(-V, wn);
    vec3 sky = mix(uFxHor, uFxZen, pow(clamp(R.y, 0.0, 1.0), 0.6));
    float sd = max(dot(R, uSunDir), 0.0);
    // glitter: tight highlights only on the wavelet facets that happen to face the sun
    float spark = smoothstep(0.62, 0.9, fxN(vec3(p * 2.7, t * 2.2)));
    float spec = (pow(sd, 1400.0) * 7.0 * (0.3 + 1.7 * spark) + pow(sd, 90.0) * 0.18) * step(0.0, uSunDir.y);
    vec3 body = c * 0.95 + vec3(0.0, 0.006, 0.008);
    vec3 wc = mix(body, sky, fres) + spec * vec3(1.0, 0.96, 0.88);
    c = mix(c, wc, water);
  }
  // glass: sky reflection + sun highlights
  if (glass > 0.01) {
    vec3 R = reflect(-V, N);
    vec3 sky = mix(uFxHor, uFxZen, pow(clamp(R.y, 0.0, 1.0), 0.6));
    float fr = 0.15 + 0.6 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
    c = mix(c, mix(c, sky * 0.85, fr) + pow(max(dot(R, uSunDir), 0.0), 220.0) * 5.0, glass * 0.8);
  }
  diffuseColor.rgb = c;
}
#endif
`;

/** add the photoreal surface treatment to a Google tile material (call after patchMaterial) */
export function patchPhotoFx(mat: THREE.Material) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    Object.assign(shader.uniforms, fxUniforms);
    shader.vertexShader = VERT_DECL + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>' + VERT_MAIN);
    shader.fragmentShader = FRAG_DECL + shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>' + FRAG_MAIN);
  };
  mat.customProgramCacheKey = () => 'photofx1';
  mat.needsUpdate = true;
}

/** final grade: filmic highlight roll-off, contrast + vibrance, contrast-adaptive sharpening, vignette */
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2(1 / 1920, 1 / 1080) }, uSharp: { value: 0.35 }, uOn: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse; uniform vec2 uTexel; uniform float uSharp, uOn; varying vec2 vUv;
vec3 shoulder(vec3 x) { vec3 k = max(x - 0.78, 0.0); return min(x, 0.78) + k / (1.0 + k / 0.42); }
void main(){
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  if (uOn > 0.5) {
    // contrast-adaptive sharpening (AMD CAS idea): sharpen less where local contrast is already high
    vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb, s = texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb;
    vec3 e = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb, w = texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb;
    vec3 mn = min(c, min(min(n, s), min(e, w))), mx = max(c, max(max(n, s), max(e, w)));
    vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, 1e-4), 0.0, 1.0));
    vec3 wgt = -amp * uSharp * 0.2;
    c = clamp((c + (n + s + e + w) * wgt) / (1.0 + 4.0 * wgt), 0.0, 64.0);
    c = shoulder(c);
    // gentle S-curve + vibrance
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, 1.08 + 0.12 * (1.0 - clamp((max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b))) * 3.0, 0.0, 1.0)));
    c = pow(max(c, 0.0), vec3(1.04)) * 1.03;
    vec2 q = vUv - 0.5;
    c *= 1.0 - dot(q, q) * 0.28;
  }
  gl_FragColor = vec4(c, 1.0);
}`,
};

export class PhotoPost {
  readonly composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  private size = new THREE.Vector2();
  private pr = 0;
  on = true;

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.32, 0.45, 0.92);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
  }

  render(dt: number) {
    fxUniforms.uFxTime.value += dt;
    fxUniforms.uFxOn.value = this.on ? 1 : 0;
    this.grade.uniforms.uOn.value = this.on ? 1 : 0;
    this.bloom.enabled = this.on;
    const pr = this.renderer.getPixelRatio();
    this.renderer.getSize(this.size);
    if (pr !== this.pr || this.size.x * pr !== (this.composer as unknown as { _width: number })._width * (this.composer as unknown as { _pixelRatio: number })._pixelRatio || this.size.y !== (this.composer as unknown as { _height: number })._height) {
      this.pr = pr;
      this.composer.setPixelRatio(pr);
      this.composer.setSize(this.size.x, this.size.y);
      this.grade.uniforms.uTexel.value.set(1 / (this.size.x * pr), 1 / (this.size.y * pr));
    }
    this.composer.render(dt);
  }
}
