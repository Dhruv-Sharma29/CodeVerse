import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { AlienKind } from "./sim.ts";

type Point = [number, number, number];
const ink = new THREE.Color("#161924"), bone = "#abacb2";
const sides = [-1, 1];

/** Build in collision radii, head towards +X and dorsal plates facing +Y.
 * Vertex attributes keep each species in one draw call, including its limbs. */
export function alienBody(kind: AlienKind, accent: string) {
  const queen = kind === "mothership", spore = kind === "swarmer";
  const parts: THREE.BufferGeometry[] = [];
  const pigment = new THREE.Color(accent);
  const carapace = new THREE.Color("#454957").lerp(pigment, .085);
  const ridge = new THREE.Color("#848896").lerp(pigment, .16);
  const scale = carapace.clone().lerp(pigment, .31);
  const segments = queen ? 22 : spore ? 8 : 12;
  function add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, glow = 0, flex = 0) {
    const n = g.attributes.position.count;
    const rgb = new THREE.Color(color), colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) rgb.toArray(colors, i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.setAttribute("radiance", new THREE.BufferAttribute(new Float32Array(n).fill(glow), 1));
    g.setAttribute("flex", new THREE.BufferAttribute(new Float32Array(n).fill(flex), 1));
    parts.push(g);
  }
  function sac(color: THREE.ColorRepresentation, at: Point, scale: Point, angle = 0, glow = 0) {
    const n = scale[0] < .14 ? 8 : segments;
    add(new THREE.SphereGeometry(1, n, n / 2 + 2).scale(...scale).rotateY(angle).translate(...at), color, glow);
  }
  // Sweep a tapered cross-section around a curved spine. A thick root
  // and needle tip distinguish claws from the flat wings of pilot ships.
  function spine(color: THREE.ColorRepresentation, width: number, bend: number, ...points: Point[]) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    const count = queen ? 12 : 7;
    const g = new THREE.TubeGeometry(curve, count, width, 6, false);
    const v = g.attributes.position, center = new THREE.Vector3(), delta = new THREE.Vector3();
    for (let row = 0; row <= count; row++) {
      const t = row / count;
      curve.getPointAt(t, center);
      const radius = .025 + Math.pow(1 - t, .78) * (.84 + .34 * Math.sin(t * 5));
      for (let i = row * 7; i < row * 7 + 7; i++) {
        delta.fromBufferAttribute(v, i).sub(center).multiplyScalar(radius).add(center);
        v.setXYZ(i, delta.x, delta.y, delta.z);
      }
    }
    g.computeVertexNormals();
    add(g, color, 0, bend);
  }

  // Curved segments overlap like a crustacean shell. The swept edge,
  // raised keel and recessed grooves catch light as the creature banks.
  function plate(x: number, y: number, z: number, length: number, width: number, angle = 0) {
    const cols = queen ? 20 : 10;
    const rows = queen ? 12 : 6;
    const g = new THREE.PlaneGeometry(1, 1, cols, rows);
    const v = g.attributes.position;
    for (let i = 0; i < v.count; i++) {
      const t = v.getX(i) + .5, u = v.getY(i) * 2;
      const edge = Math.abs(u);
      const lift = (1 - u*u) * Math.sin(Math.PI * Math.pow(t, .74));
      v.setXYZ(i, (t - .5 - .38 * u*u) * length,
        width * (.54 * lift + .13 * Math.exp(-edge * 13) - .29 * u*u),
        -width * u * (.45 + .55 * Math.sin(1.25 + 1.8*t)));
    }
    g.computeVertexNormals();
    g.rotateY(angle).translate(x,y,z);
    add(g, carapace);
    const colors = g.attributes.color;
    for (let i = 0; i < v.count; i++) {
      const t = (i % (cols+1)) / cols, u = Math.floor(i / (cols+1)) / rows;
      const color = t === 0 || u === .5 ? ridge : t > .8 ? ink : u === 0 || u === 1 ? scale : carapace;
      colors.setXYZ(i,color.r,color.g,color.b);
    }
  }

  if (queen || kind === "hunter") {
    const w = queen ? .72 : .47;
    sac(ink,[-.03,0,0],[.88,.34,w]);
    const ribs = queen ? 7 : 4;
    for (let j=0;j<ribs;j++) {
      const t = j / (ribs-1), x = -.74 + 1.18*t;
      const span = w * (.36 + .64 * Math.sin(t*2.52));
      plate(x, .13 + .07*t, 0, queen ? .47 : .64, span);
      for (const d of sides) {
        const z = span * .83 * d;
        spine(j%2 ? ridge : scale,queen ? .105 : .14,.55,
          [x,0,z*.7],[x-.12,.21,z*1.3],[x-.35,.28,z*1.55],[x-.61,.15,z*1.61]);
        sac(accent,[x-.12,.23,z],[.043,.037,.12],d*.8,1.35);
      }
    }
    // Hooked mandibles with serrations and a second pair of feeding limbs.
    for (const d of sides) {
      spine(scale,.23,1,[.18,.02,d*w*.66],[.56,.1,d*.85],[.98,.21,d*.72],[1.28,.35,d*.24]);
      spine(bone,.086,1,[.59,.32,d*.85],[.98,.34,d*.72],[1.28,.35,d*.24]);
      spine(ridge,.12,.75,[.46,0,d*.22],[.8,.04,d*.35],[1.06,.14,d*.08]);
      if (queen) {
        for (let j=0;j<5;j++) {
          const x=.7+j*.085, z=.72-j*.055;
          spine(ridge,.05,1,[x,.19,d*z],[x-.024,.2,d*(z-.07)],[x-.085,.24,d*(z-.14)]);
        }
        spine(ridge,.117,.7,[-.53,.05,d*.24],[-.95,.16,d*.42],[-1.32,.44,d*.23]);
        spine(scale,.104,.6,[-.45,.12,d*.25],[-.99,.2,d*.21],[-1.42,.28,d*.08]);
        for (let j=0;j<3;j++)
          plate(.42-j*.24,.32,d*(.29-j*.03),.66,.22,-d*.55);
      }
      sac(accent,[.62,.235,d*.135],[.146,.043,.04],d*.42,1.5);
    }
    plate(.51,.27,0,.78,.295);
  } else if (kind === "saucer") {
    // Hollow, radially ribbed bell with trailing sensory filaments.
    sac(ink,[0,0,0],[.78,.32,.79]);
    for (let j=-2;j<=2;j++) {
      const z = j * .22;
      spine(ridge,.052,1,[-.36,.03,z],[-.69,.08,z*1.3],[-1.05,.16,z*.89],[-1.38+.12*Math.abs(j),.05,z*1.46]);
    }
    for (let j=0;j<13;j++) {
      const a = j*2*Math.PI/13, x = Math.cos(a), z = Math.sin(a);
      plate(x*.55,.2,z*.55,.92,.23,-a+.21);
      sac(accent,[x*.55,.26,z*.55],[.22,.047,.042],-a+.45,1.1);
    }
    sac(scale,[0,.25,0],[.34,.19,.34]);
    plate(0,.39,0,.62,.31);
  } else if (spore) {
    sac(scale,[0,0,0],[.47,.32,.43]);
    for (let j=0;j<9;j++) {
      const a = j*Math.PI*2/9, x = Math.cos(a), z = Math.sin(a);
      const r = j%2 ? 1.16 : .84;
      spine(j%2 ? ridge : scale,.15,.7,[x*.29,0,z*.29],[x*.57,.11,z*.57],[x*r-z*.17,.2,z*r+x*.17]);
      sac(accent,[x*.32,.22,z*.32],[.15,.07,.073],-a,1.25);
    }
    plate(0,.24,0,.75,.26);
  } else {
    sac(ink,[-.1,0,0],[.81,.31,.43]);
    for (const d of sides) {
      for (let j=0;j<3;j++) {
        const x = .38 - j*.38;
        spine(ridge,.103,.8,[x,0,d*.32],[x*1.65,.21,d*.83],[x*1.9,-.06,d*1.06]);
      }
      sac(accent,[-.28,.21,d*.39],[.45,.13,.13],d*.27,1.15);
      plate(-.32,.26,d*.52,.96,.2,d*.4);
      spine(scale,.1,.45,[.32,.1,d*.19],[.79,.28,d*.38],[1.02,.25,d*.21]);
    }
    for (let j=0;j<4;j++) plate(.49-j*.31,.26,0,.62,.36-j*.04);
  }
  return mergeGeometries(parts)!;
}

export const alienVertex = `
attribute float flex, radiance;
attribute vec2 state;
uniform float time, movement;
varying vec3 tint, shellNormal, surface;
void main() {
  vec3 p = position;
  float t = time * 3. + state.x;
  float limb = flex * smoothstep(.45,1.2,length(p.xz));
  p.z += limb * (movement * sin(t - p.x * 3.) * .09 + sign(p.z) * state.y * .1);
  p.y += limb * movement * cos(t + abs(p.z)*4.) * .12;
  shellNormal = normalMatrix * mat3(instanceMatrix) * normal;
  surface = position;
  tint = color * (.85 + state.y * .6 + radiance * (1.2 + state.y));
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.);
}`;
export const alienFragment = `
varying vec3 tint, shellNormal, surface;
void main() {
  vec3 n = normalize(shellNormal);
  float key = max(0.,dot(n, normalize(vec3(-.5,.72,.6))));
  float rim = pow(1. - max(0., n.z), 3.);
  float spec = pow(max(0., dot(n, normalize(vec3(-.38,.45,.84)))), 32.);
  float grain = fract(sin(dot(floor(surface*175.),vec3(12.9898,78.233,23.12))) * 43758.54);
  vec3 lit = tint * (.32 + .94*key) * (.81 + .35*grain)
    + rim * vec3(.18,.23,.32) + spec * vec3(.46,.52,.61);
  gl_FragColor = vec4(lit, 1.);
  #include <colorspace_fragment>
}`;
