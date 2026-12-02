import * as THREE from "three";

const clamp01 = (x) => Math.min(1, Math.max(0, x));

/**
 * Build a grid surface. `fn(u, v)` returns a THREE.Vector3 where
 * u ∈ [0,1] runs along the length and v ∈ [-1,1] runs across the width.
 */
function buildSurface(uSeg, vSeg, fn) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const p = new THREE.Vector3();

  for (let i = 0; i <= uSeg; i++) {
    const u = i / uSeg;
    for (let j = 0; j <= vSeg; j++) {
      const v = (j / vSeg) * 2 - 1;
      fn(u, v, p);
      positions.push(p.x, p.y, p.z);
      uvs.push(v * 0.5 + 0.5, u);
    }
  }

  const row = vSeg + 1;
  for (let i = 0; i < uSeg; i++) {
    for (let j = 0; j < vSeg; j++) {
      const a = i * row + j;
      const b = a + row;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/** Closed geometry as base, open geometry as morph target 0. */
function withMorph(closed, open) {
  closed.morphAttributes.position = [open.getAttribute("position")];
  closed.morphAttributes.normal = [open.getAttribute("normal")];
  return closed;
}

/** Vertex colors from a gradient along u, with a lighter central vein. */
function paint(geo, stops, veinLighten = 0.12) {
  const uv = geo.getAttribute("uv");
  const colors = new Float32Array(uv.count * 3);
  const c = new THREE.Color();
  const tmp = new THREE.Color();
  for (let i = 0; i < uv.count; i++) {
    const across = uv.getX(i) * 2 - 1;
    const u = uv.getY(i);
    // find gradient segment
    let k = 0;
    while (k < stops.length - 2 && u > stops[k + 1][0]) k++;
    const [u0, c0] = stops[k];
    const [u1, c1] = stops[k + 1];
    const t = clamp01((u - u0) / (u1 - u0));
    c.set(c0).lerp(tmp.set(c1), t * t * (3 - 2 * t));
    const vein = Math.exp(-across * across * 60) * veinLighten;
    c.offsetHSL(0, -vein * 0.5, vein);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Petal: base at origin, grows along +Y, outward is +Z.
 * closed → cupped hard and tip curled inward (bud)
 * open   → shallow cup, tip gently rolled outward, wavy edge
 */
export function createPetalGeometry({ length, width, colors }) {
  const widthAt = (u) =>
    0.16 * (1 - u) + 0.92 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.93 + 0.04)), 0.65);

  const shape = (cup, curl, wave) => (u, v, out) => {
    const w = width * widthAt(u);
    const x = v * w;
    const y = u * length;
    let z = -cup * v * v * w; // edges wrap toward the flower centre
    z += curl * u * u * length; // + rolls outward, - curls inward
    z += wave * Math.sin(v * 9 + u * 4) * u * w;
    out.set(x, y, z);
  };

  const closed = buildSurface(28, 14, shape(0.85, -0.22, 0));
  const open = buildSurface(28, 14, shape(0.4, 0.09, 0.04));
  paint(closed, colors, 0.1);
  return withMorph(closed, open);
}

/** Sepal: small pointed green bract that wraps the bud then folds back. */
export function createSepalGeometry({ length, width }) {
  const shape = (cup, curl) => (u, v, out) => {
    const w = width * Math.pow(Math.sin(Math.PI * (0.08 + u * 0.92)), 0.8) * (1 - u * 0.6);
    out.set(v * w, u * length, -cup * v * v * w + curl * u * u * length);
  };
  const closed = buildSurface(16, 8, shape(0.9, -0.15));
  const open = buildSurface(16, 8, shape(0.3, 0.35));
  paint(closed, [
    [0, "#2d5a1f"],
    [1, "#5f9a3a"],
  ]);
  return withMorph(closed, open);
}

/**
 * Leaf: base at origin, length along +X, up is +Y.
 * closed → rolled tight along the midrib
 * open   → spread, arched, tip drooping
 */
export function createLeafGeometry({ length, width }) {
  const shape = (spread, fold, arch) => (u, v, out) => {
    const w = width * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.85)), 0.9) * spread;
    const x = u * length;
    const z = v * w;
    let y = arch * length * (0.55 * u - 0.75 * u * u);
    y += fold * Math.abs(v) * w;
    y += 0.03 * length * Math.sin(u * 14) * Math.abs(v); // slight ripple
    out.set(x, y, z);
  };
  const closed = buildSurface(30, 10, shape(0.25, 2.2, 0.2));
  const open = buildSurface(30, 10, shape(1, 0.35, 1));
  paint(
    closed,
    [
      [0, "#1f4416"],
      [0.5, "#3f7a28"],
      [1, "#6aa53c"],
    ],
    0.15
  );
  return withMorph(closed, open);
}

export const smooth = (x) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
export { clamp01 };
