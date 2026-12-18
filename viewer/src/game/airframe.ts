import * as THREE from "three";
import type { HullId } from "./sim";

export const PAINTS = {
  Ice: "#74e2ff", Violet: "#b18cff", Rose: "#ff6fae", Ember: "#ff8a5c", Amber: "#ffb547", Mint: "#7dffb4",
};

// Sections run from tail to nose along X. Store each complete hull in two
// shared buffers so a room of pilots doesn't draw individual panels.
type Section = [x: number, y: number, z: number, halfHeight: number, halfWidth: number];
const corners = [[1,.48], [.46,1], [-.52,1], [-1,.46], [-1,-.46], [-.52,-1], [.46,-1], [1,-.48]];
const ice = "#e5edff", alloy = "#8593af", carbon = "#1c2335", steel = "#3c4a67", canopy = "#10305a";
const paint = "paint";

function makeHull(hull: HullId) {
  const body: number[] = [], colors: number[] = [], stripes: number[] = [];
  function panel(tint: string, ...sections: Section[]) {
    const points = tint === paint ? stripes : body;
    const color = tint === paint ? null : new THREE.Color(tint);
    if (sections[0][0] > sections[sections.length-1][0]) sections.reverse();
    const rings = sections.map(([x,y,z,h,w]) => corners.map(([dy,dz]) => [x,y+dy*h,z+dz*w]));
    function face(a: number[], b: number[], c: number[]) {
      points.push(...a,...b,...c);
      if (color) for (let j=0;j<3;j++) colors.push(color.r, color.g, color.b);
    }
    const last = rings[rings.length - 1];
    for (let i=0; i<8; i++) {
      const j = (i+1)%8;
      for (let k=1; k<rings.length; k++) {
        const a = rings[k-1], b = rings[k];
        face(a[i],a[j],b[i]); face(a[j],b[j],b[i]);
      }
      if (i>0 && i<7) {
        face(rings[0][0],rings[0][j],rings[0][i]);
        face(last[0],last[i],last[j]);
      }
    }
  }

  const echo = hull === "echo", kestrel = hull === "kestrel";
  const heavy = hull === "titan" || echo, fast = hull === "wasp" || kestrel;
  const nose = echo ? 2.4 : heavy ? 1.55 : fast ? 3.18 : 2.85;
  const width = heavy ? .87 : fast ? .45 : .62;
  // Keel, dorsal armour, racing stripe and recessed glass canopy.
  panel(carbon, [-2,0,0,.26,width], [0,0,0,.42,width], [nose,-.14,0,.075,heavy ? .43 : .08]);
  panel(ice, [-1.82,.16,0,.19,width*.8], [-.45,.27,0,.34,width], [.5,.23,0,.28,width*.92], [nose,-.055,0,.063,heavy ? .45 : .085]);
  panel(paint, [-1.85,.36,0,.022,.15], [-.46,.615,0,.022,.14], [.5,.515,0,.015,.11], [nose,-.004,0,.02,.036]);
  panel(carbon, [-.64,.53,0,.08,.34], [-.12,.59,0,.32,.43], [.53,.52,0,.25,.38], [1.44,.24,0,.05,.18]);
  panel(canopy, [-.48,.58,0,.1,.325], [-.11,.64,0,.29,.41], [.51,.56,0,.23,.355], [1.36,.28,0,.054,.165]);
  panel("#4088bd", [-.16,.935,0,.01,.17], [.44,.808,0,.01,.148], [.97,.536,0,.005,.07]);
  if (heavy) panel(steel, [1.3,-.1,0,.16,.18], [2.65,-.1,0,.13,.16]);

  const engine = heavy ? 1.18 : kestrel ? .86 : fast ? .55 : .83;
  for (const side of [-1,1]) {
    const z = side * engine, tip = side * (heavy ? 2.35 : fast ? 1.86 : 2.65);
    const wing = fast ? 1.1 : -1.86;
    if (kestrel) {
      panel(steel, [-2.52,.17,2.42*side,.08,.14], [-1.55,.12,1.62*side,.16,.71], [.4,.1,z,.08,.25]);
      panel(paint, [-2.58,.24,2.44*side,.03,.1], [-1.42,.28,1.61*side,.04,.18], [.28,.2,z,.025,.11]);
    }
    if (echo) {
      panel(carbon, [-1.38,.26,tip,.13,.34], [.24,.24,tip,.22,.46], [1.75,.06,tip,.05,.12]);
      panel(paint, [-1.22,.395,tip,.06,.14], [.24,.49,tip,.05,.14], [1.74,.12,tip,.03,.07]);
    }
    // Swept wing with a dark trailing edge and a bright outboard cap.
    panel(carbon, [-1.65,0,z,.14,.45], [wing,.09,tip,.07,.14]);
    if (heavy) {
      const mid = (tip + z) / 2, span = Math.abs(tip - z) / 2;
      panel(ice, [wing,.06,mid,.14,span], [.85,.09,mid,.15,span], [1.55,.06,mid,.08,span*.74]);
    } else if (fast) {
      panel(ice, [-1.3,.06,z,.105,.23], [-.28,.08,(z+tip)/2,.09,.63], [wing,.14,tip,.06,.13]);
    } else {
      panel(ice, [wing,.06,tip,.05,.12], [-1.25,.06,(z+tip)/2,.105,.87], [1.13,.06,z,.105,.14]);
    }
    panel(paint, [wing-.04,.13,tip,.045,.085], [fast ? -.7 : .52,.17,z,.032,.13]);
    panel(steel, [wing-.44,.1,tip,.115,.085], [wing+.37,.1,tip,.08,.075]);
    panel(paint, [wing-.35,.19,tip,.04,.065], [wing+.25,.17,tip,.03,.04]);
    // Intakes, thruster collars and stepped panels.
    const r = heavy ? .53 : fast ? .26 : .38;
    panel(carbon, [-2.19,0,z,r*.8,r*.88], [-.95,0,z,r,r], [.82,0,z,r*.75,r*.8]);
    panel(alloy, [-1.95,.08,z,r*.93,r], [-1.41,.08,z,r,r*1.05]);
    panel(ice, [-1.35,.09,z,r,r*1.05], [.12,.1,z,r*.94,r], [1.11,.04,z,r*.5,r*.66]);
    panel(paint, [-1.36,.1+r,z,.028,r*.38], [.12,.12+r*.94,z,.028,r*.38], [1.12,.06+r*.5,z,.022,r*.24]);
    for (let i=0;i<4;i++) {
      const x = -.44-i*.17;
      panel(carbon,[x,.115+r,z,.035,r*.52],[x+.105,.115+r,z,.028,r*.52]);
    }
    // Canted vertical fins and cannon barrels.
    const fin = z + side*r*.65;
    panel(steel, [-2.02,1.06,fin,.045,.04], [-1.54,.68,fin,.59,.07], [-.46,.31,fin,.08,.06]);
    panel(paint, [-1.99,1.11,fin,.06,.045], [-1.54,1.21,fin,.07,.073], [-1.27,.99,fin,.06,.065]);
    const gun = heavy ? z*1.42 : z;
    panel(steel, [.51,-.04,gun,.155,.155], [heavy ? 2.51 : 1.79,-.06,gun,.099,.1]);
    panel(carbon, [1.56,-.06,gun,.11,.11], [heavy ? 2.75 : 2,-.06,gun,.09,.09]);
    panel(paint, [1.56,-.06,gun,.115,.115], [1.68,-.06,gun,.115,.115]);
  }
  function mesh(vertices: number[]) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    geo.computeVertexNormals();
    return geo;
  }
  const shell = mesh(body);
  shell.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return { shell, stripes: mesh(stripes), engine };
}

const models = new Map<HullId, ReturnType<typeof makeHull>>();
export function airframe(hull: HullId) {
  let model = models.get(hull);
  if (!model) { model = makeHull(hull); models.set(hull, model); }
  return model;
}
