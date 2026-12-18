import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

// A repeatable field of noise. Sampling the same texture at different scales
// gives the clouds detail without downloading a skybox or layering sprites.
function noiseMap() {
  const data = new Uint8Array(256 * 256 * 4);
  let state = 17841;
  for (let i = 0; i < data.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    data[i] = state >>> 24;
  }
  const map = new THREE.DataTexture(data, 256, 256);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

const vertex = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, .99999, 1.);
}`;

const fragment = `
uniform sampler2D field;
uniform float aspect, seed, intensity;
uniform vec2 offset;
varying vec2 vUv;
vec4 noiseAt(vec2 p) {
  vec2 f = fract(p);
  return texture2D(field, (floor(p) + f*f*(3.-2.*f) + .5) / 256.);
}
float dust(vec2 p) {
  return dot(vec4(noiseAt(p).r, noiseAt(p*2.3).g, noiseAt(p*5.7).b, noiseAt(p*14.).a),
             vec4(.5,.26,.16,.08));
}
vec3 stars(vec2 p) {
  vec4 cell = texture2D(field, (floor(p) + .5) / 256.);
  vec2 uv = fract(p) - (.18 + .64 * cell.xy);
  float r = length(uv);
  float point = 1. - smoothstep(.0,.035,r);
  float rays = max(0., 1. - 9.*r) * exp(-200. * min(abs(uv.x), abs(uv.y)));
  float glow = exp(-r*18.);
  return mix(vec3(.53,.74,1.), vec3(1.,.75,.54),cell.b) *
    (point + .28 * glow + rays) * smoothstep(.92,1.,cell.a);
}
void main() {
  vec2 p = (vUv-.5) * vec2(aspect,1.) + offset;
  vec2 q = p + vec2(17. + seed * 91., 11.);
  float twist = dust(q*2.);
  float clump = dust(q*5. + twist * 1.7);
  float fine = dust(q*25. + clump*2.);
  float band = sin(5.*(p.y - .42*p.x + .52*twist + .2*clump));
  float arc = pow(1. - abs(band)*.86, 3.);
  float density = smoothstep(.2,.84,.63*clump+.37*fine);
  vec3 base = vec3(.003,.005,.022);
  vec3 light = mix(vec3(.033,.15,.29), vec3(.19,.046,.31), smoothstep(.23,.73,twist));
  vec3 sky = base + light * (.21 * density + arc * density * .83);
  sky += vec3(.29,.13,.18) * smoothstep(.55,.96,fine) * arc * clump;
  sky += stars(p*16. + seed*21.) + .43*stars(p*32. - 4.);
  gl_FragColor = vec4(sky * intensity,1.);
  #include <colorspace_fragment>
}`;

/** The sky drifts more slowly than foreground stars. It follows position,
 * so respawning and jumping do not accumulate offsets or animate at rest. */
export function StarCloud({ seed, intensity = 1 }: { seed: number; intensity?: number }) {
  const field = useMemo(() => noiseMap(), []);
  const material = useRef<THREE.ShaderMaterial>(null);
  useEffect(() => () => field.dispose(), [field]);
  const uniforms = useMemo(() => ({
    field: { value: field }, intensity: { value: intensity }, seed: { value: seed }, aspect: { value: 1 }, offset: { value: new THREE.Vector2() },
  }), [field, seed, intensity]);
  useFrame(({ camera, size }) => {
    if (!material.current) return;
    const { uniforms } = material.current;
    uniforms.aspect.value = size.width / size.height;
    uniforms.offset.value.set(camera.position.x, -camera.position.z).multiplyScalar(.00092);
  });
  return <mesh frustumCulled={false} renderOrder={-100}>
    <planeGeometry args={[2, 2]} />
    <shaderMaterial ref={material} vertexShader={vertex} fragmentShader={fragment} uniforms={uniforms}
      depthWrite={false} depthTest={false} toneMapped={false} />
  </mesh>;
}
