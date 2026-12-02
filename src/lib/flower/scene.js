import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import gsap from "gsap";
import {
  createPetalGeometry,
  createSepalGeometry,
  createLeafGeometry,
  smooth,
  clamp01,
} from "./geometry";

/* ------------------------------------------------------------------ */
/* Config                                                              */
/* ------------------------------------------------------------------ */

const PALETTE = {
  skyTop: "#1c0e2a",
  skyMid: "#5e2747",
  horizon: "#b8605a",
  soilDark: "#2b1b11",
  soilLight: "#4e3220",
  moss: "#34481f",
  stem: "#4c7d2b",
};

const STEM_POINTS = [
  [0, -0.25, 0],
  [0.04, 0.35, 0.02],
  [-0.05, 1.05, 0.04],
  [-0.07, 1.75, -0.02],
  [0.02, 2.35, -0.05],
  [0.1, 2.85, 0.02],
  [0.12, 3.15, 0.06],
];

const LEAVES = [
  { t: 0.2, angle: 0.4, length: 0.95, width: 0.2, tilt: 0.32 },
  { t: 0.34, angle: Math.PI + 0.6, length: 1.05, width: 0.22, tilt: 0.28 },
  { t: 0.55, angle: 2.1, length: 0.72, width: 0.16, tilt: 0.42 },
];

const PETAL_LAYERS = [
  { count: 7, length: 0.82, width: 0.36, radius: 0.075, y: 0.02, closed: 0.1, open: 1.2, delay: 0 },
  { count: 6, length: 0.7, width: 0.32, radius: 0.055, y: 0.035, closed: 0.06, open: 0.95, delay: 0.13 },
  { count: 5, length: 0.55, width: 0.27, radius: 0.035, y: 0.05, closed: 0.03, open: 0.66, delay: 0.26 },
];

const PETAL_COLORS = [
  [0, "#fff0c8"],
  [0.16, "#ffbfd0"],
  [0.55, "#e6336e"],
  [1, "#b0123f"],
];

// Camera keyframes: target + offset from target
const CAM = {
  start: { target: [0, 0.12, 0], offset: [0.35, 0.22, 2.2] },
  grown: { target: [0.05, 2.15, 0], offset: [1.4, 0.5, 5.6] },
  bloom: { target: [0.1, 3.0, 0.05], offset: [0.0, 1.55, 3.0] },
};

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const rand = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;

function groundHeight(x, z) {
  const r = Math.hypot(x, z);
  let h =
    0.07 * Math.sin(x * 1.3 + Math.cos(z * 0.7)) +
    0.05 * Math.sin(z * 2.1 + x * 0.4) +
    0.015 * Math.sin(x * 7.3) * Math.sin(z * 6.1);
  h *= smooth(r / 1.4);
  h += 0.05 * Math.exp(-r * r * 9); // small mound where the seed is
  return h;
}

/** Distance (xz) to the corridor the camera travels through, kept clear of clutter. */
const CAM_A = new THREE.Vector2(0.2, 1.6);
const CAM_B = new THREE.Vector2(1.6, 6.5);
function distToCamPath(x, z) {
  const seg = new THREE.Vector2().subVectors(CAM_B, CAM_A);
  const pt = new THREE.Vector2(x, z);
  const t = clamp01(pt.clone().sub(CAM_A).dot(seg) / seg.lengthSq());
  return pt.distanceTo(seg.multiplyScalar(t).add(CAM_A));
}

/** Inject a "grow from base" deformation into a built-in material. */
function applyGrowShader(material, uniforms) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGrow = uniforms.uGrow;
    shader.uniforms.uTip = uniforms.uTip;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
         attribute float aT;
         attribute vec3 aCenter;
         uniform float uGrow;
         uniform vec3 uTip;`
      )
      .replace(
        "#include <begin_vertex>",
        `float taper = mix(1.0, 0.55, aT);
         float tipRound = sqrt(clamp((uGrow - aT) / 0.035, 0.0, 1.0));
         vec3 transformed = aCenter + (position - aCenter) * taper * tipRound;
         if (aT > uGrow) transformed = uTip;`
      );
  };
}

/** Wind sway for instanced grass. */
function applyWindShader(material, uTime) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = vec3(position);
         vec3 ip = vec3(instanceMatrix[3].x, 0.0, instanceMatrix[3].z);
         float gust = sin(uTime * 1.4 + ip.x * 0.8 + ip.z * 0.6) * 0.6
                    + sin(uTime * 2.9 + ip.x * 2.7) * 0.25;
         float bend = position.y * position.y;
         transformed.x += gust * bend * 0.22;
         transformed.z += gust * bend * 0.12;`
      );
  };
}

/* ------------------------------------------------------------------ */
/* Scene builders                                                      */
/* ------------------------------------------------------------------ */

function buildSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      top: { value: new THREE.Color(PALETTE.skyTop) },
      mid: { value: new THREE.Color(PALETTE.skyMid) },
      horizon: { value: new THREE.Color(PALETTE.horizon) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 mid; uniform vec3 horizon;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 c = mix(horizon, mid, smoothstep(0.0, 0.22, h));
        c = mix(c, top, smoothstep(0.22, 0.75, h));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), mat);
  sky.renderOrder = -1;
  return sky;
}

function buildGround() {
  const geo = new THREE.PlaneGeometry(50, 50, 240, 240);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute("position");
  const colors = new Float32Array(pos.count * 3);
  const dark = new THREE.Color(PALETTE.soilDark);
  const light = new THREE.Color(PALETTE.soilLight);
  const moss = new THREE.Color(PALETTE.moss);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, groundHeight(x, z));
    const r = Math.hypot(x, z);
    const grain = Math.random();
    c.copy(dark).lerp(light, grain * 0.6);
    const patch = 0.5 + 0.5 * Math.sin(x * 0.9 + Math.cos(z * 1.3)) * Math.cos(z * 1.1);
    c.lerp(moss, smooth((r - 0.5) / 1.6) * patch * 0.85);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const ground = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })
  );
  ground.receiveShadow = true;
  return ground;
}

function buildGrass(uTime) {
  const blade = new THREE.PlaneGeometry(0.035, 1, 1, 5);
  blade.translate(0, 0.5, 0);
  const p = blade.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * Math.pow(1 - y, 0.8));
    p.setZ(i, y * y * 0.12);
  }
  blade.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 });
  applyWindShader(mat, uTime);

  const COUNT = 2600;
  const grass = new THREE.InstancedMesh(blade, mat, COUNT);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const v = new THREE.Vector3();
  const c = new THREE.Color();
  const cA = new THREE.Color("#22381a");
  const cB = new THREE.Color("#6c8b38");

  let placed = 0;
  while (placed < COUNT) {
    const r = 0.7 + Math.pow(Math.random(), 0.75) * 8;
    const a = Math.random() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (distToCamPath(x, z) < 0.9) continue;
    const i = placed++;
    v.set(x, groundHeight(x, z) - 0.01, z);
    e.set(rand(-0.15, 0.15), Math.random() * Math.PI * 2, rand(-0.15, 0.15));
    q.setFromEuler(e);
    const h = rand(0.1, 0.34) * lerp(0.45, 1.25, smooth((r - 0.7) / 3));
    s.set(rand(0.8, 1.4), h, 1);
    m.compose(v, q, s);
    grass.setMatrixAt(i, m);
    grass.setColorAt(i, c.copy(cA).lerp(cB, Math.random()));
  }
  grass.receiveShadow = true;
  return grass;
}

function buildPebbles() {
  const COUNT = 70;
  const mesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }),
    COUNT
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const c = new THREE.Color();
  let placed = 0;
  while (placed < COUNT) {
    const r = rand(0.35, 5);
    const a = Math.random() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (distToCamPath(x, z) < 0.7) continue;
    const i = placed++;
    const sc = rand(0.012, 0.045);
    q.setFromEuler(new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6)));
    m.compose(
      new THREE.Vector3(x, groundHeight(x, z) + sc * 0.2, z),
      q,
      new THREE.Vector3(sc * rand(1, 1.6), sc * 0.6, sc)
    );
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.setHSL(0.07, rand(0.08, 0.2), rand(0.06, 0.16)));
  }
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}

/** Clods of soil that get pushed aside as the sprout breaks through. */
function buildSoilBurst() {
  const COUNT = 30;
  const mesh = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ color: "#4a2f1c", roughness: 1, flatShading: true }),
    COUNT
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const chunks = Array.from({ length: COUNT }, () => {
    const a = Math.random() * Math.PI * 2;
    return {
      a,
      r0: Math.random() * 0.07,
      dist: rand(0.1, 0.38),
      height: rand(0.04, 0.16),
      size: rand(0.014, 0.038),
      axis: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(),
      spin: rand(2, 7),
    };
  });

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();

  const update = (b) => {
    const out = 1 - Math.pow(1 - b, 3);
    chunks.forEach((ch, i) => {
      const r = ch.r0 + ch.dist * out;
      const x = Math.cos(ch.a) * r;
      const z = Math.sin(ch.a) * r;
      const arc = Math.sin(Math.PI * Math.min(1, b * 1.15)) * ch.height;
      p.set(x, groundHeight(x, z) + ch.size * 0.4 + arc - (1 - b) * ch.size * 0.6, z);
      q.setFromAxisAngle(ch.axis, ch.spin * out);
      s.set(ch.size, ch.size * 0.75, ch.size);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0);
  return { mesh, update };
}

function buildStem(curve, uniforms) {
  const TUB = 360;
  const RAD = 14;
  const geo = new THREE.TubeGeometry(curve, TUB, 0.042, RAD, false);
  const count = (TUB + 1) * (RAD + 1);
  const aT = new Float32Array(count);
  const aCenter = new Float32Array(count * 3);
  const c = new THREE.Vector3();
  for (let i = 0; i <= TUB; i++) {
    const t = i / TUB;
    curve.getPointAt(t, c);
    for (let j = 0; j <= RAD; j++) {
      const k = i * (RAD + 1) + j;
      aT[k] = t;
      aCenter[k * 3] = c.x;
      aCenter[k * 3 + 1] = c.y;
      aCenter[k * 3 + 2] = c.z;
    }
  }
  geo.setAttribute("aT", new THREE.BufferAttribute(aT, 1));
  geo.setAttribute("aCenter", new THREE.BufferAttribute(aCenter, 3));

  const mat = new THREE.MeshStandardMaterial({ color: PALETTE.stem, roughness: 0.5 });
  applyGrowShader(mat, uniforms);
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  applyGrowShader(depth, uniforms);

  const stem = new THREE.Mesh(geo, mat);
  stem.customDepthMaterial = depth;
  stem.castShadow = true;
  stem.frustumCulled = false; // geometry bounds don't reflect the shader deformation
  return stem;
}

function buildLeaves(curve) {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.8,
    emissive: "#0f2208",
  });
  return LEAVES.map((cfg) => {
    const pivot = new THREE.Group();
    pivot.position.copy(curve.getPointAt(cfg.t));
    pivot.rotation.y = cfg.angle;
    const holder = new THREE.Group();
    holder.rotation.z = cfg.tilt;
    pivot.add(holder);
    const mesh = new THREE.Mesh(createLeafGeometry(cfg), mat);
    mesh.castShadow = true;
    holder.add(mesh);
    pivot.visible = false;
    return { cfg, pivot, holder, mesh };
  });
}

function buildHead() {
  const anchor = new THREE.Group(); // sits on stem tip, aligned with tangent
  const nod = new THREE.Group(); // bud droops then lifts
  const body = new THREE.Group(); // scales as the bud swells
  anchor.add(nod);
  nod.add(body);

  // Calyx / receptacle
  const green = new THREE.MeshStandardMaterial({ color: "#4f8a2d", roughness: 0.5 });
  const calyx = new THREE.Mesh(new THREE.SphereGeometry(0.07, 24, 16), green);
  calyx.scale.set(1, 0.9, 1);
  calyx.castShadow = true;
  body.add(calyx);

  // Sepals
  const sepalGeo = createSepalGeometry({ length: 0.34, width: 0.13 });
  const sepalMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.6,
  });
  const sepals = [];
  for (let i = 0; i < 5; i++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = (i / 5) * Math.PI * 2 + 0.3;
    const holder = new THREE.Group();
    holder.position.set(0, 0, 0.065);
    const mesh = new THREE.Mesh(sepalGeo, sepalMat);
    mesh.castShadow = true;
    holder.add(mesh);
    pivot.add(holder);
    body.add(pivot);
    sepals.push({ holder, mesh });
  }

  // Petals
  const petalMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.45,
    sheen: 1,
    sheenRoughness: 0.35,
    sheenColor: new THREE.Color("#ffd8d2"),
    emissive: new THREE.Color("#5a0f2c"),
    emissiveIntensity: 0.5,
  });
  const petals = [];
  PETAL_LAYERS.forEach((layer, li) => {
    const geo = createPetalGeometry({ length: layer.length, width: layer.width, colors: PETAL_COLORS });
    for (let i = 0; i < layer.count; i++) {
      const pivot = new THREE.Group();
      pivot.rotation.y = ((i + (li % 2) * 0.5) / layer.count) * Math.PI * 2 + rand(-0.06, 0.06);
      const holder = new THREE.Group();
      holder.position.set(0, layer.y, layer.radius);
      const mesh = new THREE.Mesh(geo, petalMat);
      mesh.rotation.z = rand(-0.06, 0.06);
      mesh.scale.setScalar(rand(0.93, 1.05));
      mesh.castShadow = true;
      holder.add(mesh);
      pivot.add(holder);
      body.add(pivot);
      petals.push({
        holder,
        mesh,
        closed: layer.closed + rand(-0.02, 0.02),
        open: layer.open + rand(-0.08, 0.06),
        delay: layer.delay + rand(0, 0.06),
      });
    }
  });

  // Stamens + pistil
  const stamens = new THREE.Group();
  stamens.position.y = 0.04;
  body.add(stamens);
  const pistil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.024, 0.13, 12).translate(0, 0.065, 0),
    new THREE.MeshStandardMaterial({ color: "#c7d65a", roughness: 0.5 })
  );
  const stigma = new THREE.Mesh(
    new THREE.SphereGeometry(0.026, 16, 12),
    new THREE.MeshStandardMaterial({ color: "#efe48a", roughness: 0.4 })
  );
  stigma.position.y = 0.135;
  stigma.scale.set(1, 0.7, 1);
  stamens.add(pistil, stigma);

  const N = 38;
  const filaments = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.0035, 0.0045, 1, 5).translate(0, 0.5, 0),
    new THREE.MeshStandardMaterial({ color: "#f6ecc0", roughness: 0.6 }),
    N
  );
  const anthers = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.012, 10, 8),
    new THREE.MeshStandardMaterial({
      color: "#ffb21c",
      roughness: 0.6,
      emissive: "#5a3300",
      emissiveIntensity: 0.6,
    }),
    N
  );
  const up = new THREE.Vector3(0, 1, 0);
  const d = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const m = new THREE.Matrix4();
  const base = new THREE.Vector3();
  for (let k = 0; k < N; k++) {
    const a = k * 2.39996;
    const rr = 0.028 + (k / N) * 0.035;
    const len = rand(0.09, 0.13);
    const tilt = 0.2 + rr * 7;
    d.set(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt)).normalize();
    q.setFromUnitVectors(up, d);
    base.set(Math.cos(a) * rr, 0, Math.sin(a) * rr);
    m.compose(base, q, new THREE.Vector3(1, len, 1));
    filaments.setMatrixAt(k, m);
    m.compose(base.clone().addScaledVector(d, len), q, new THREE.Vector3(1, 1.6, 1));
    anthers.setMatrixAt(k, m);
  }
  stamens.add(filaments, anthers);

  return { anchor, nod, body, sepals, petals, stamens };
}

function buildPollen(uTime, pixelRatio) {
  const N = 260;
  const pos = new Float32Array(N * 3);
  const seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const r = rand(0.3, 4);
    const a = Math.random() * Math.PI * 2;
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = rand(0.2, 4.8);
    pos[i * 3 + 2] = Math.sin(a) * r;
    seed[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  const uniforms = { uTime, uOpacity: { value: 0 }, uPR: { value: pixelRatio } };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms,
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime; uniform float uPR;
      varying float vTw;
      void main() {
        vec3 p = position;
        float t = uTime * 0.22 + aSeed * 6.2831;
        p.x += sin(t * 1.3) * 0.3;
        p.y += sin(t * 0.9 + aSeed * 3.0) * 0.35;
        p.z += cos(t * 1.1) * 0.3;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (14.0 + aSeed * 18.0) * uPR / -mv.z;
        vTw = 0.55 + 0.45 * sin(uTime * 2.0 + aSeed * 40.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying float vTw;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(vec3(1.0, 0.8, 0.58), a * a * vTw * uOpacity);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, uniforms };
}

/** Little hearts that spiral up around the bloom. */
function buildHearts(uTime, pixelRatio, center) {
  const N = 46;
  const seed = new Float32Array(N * 4); // radius, phase, speed, size/colour seed
  const pos = new Float32Array(N * 3); // unused by the shader, needed for draw count
  for (let i = 0; i < N; i++) {
    seed[i * 4] = rand(0.4, 1.1);
    seed[i * 4 + 1] = Math.random();
    seed[i * 4 + 2] = rand(0.6, 1.2) * (Math.random() < 0.5 ? -1 : 1);
    seed[i * 4 + 3] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
  const uniforms = {
    uTime,
    uOpacity: { value: 0 },
    uPR: { value: pixelRatio },
    uCenter: { value: center },
  };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime; uniform float uPR; uniform vec3 uCenter;
      varying float vFade; varying float vTint; varying float vSpin;
      void main() {
        float radius = aSeed.x;
        float life = fract(uTime * 0.06 * abs(aSeed.z) + aSeed.y);   // 0→1 loop
        float ang = aSeed.y * 6.2831 + uTime * 0.35 * aSeed.z;
        vec3 p = uCenter;
        p.x += cos(ang) * radius * (0.8 + 0.3 * life);
        p.z += sin(ang) * radius * (0.8 + 0.3 * life);
        p.y += -0.25 + life * 1.9 + sin(uTime * 1.5 + aSeed.w * 20.0) * 0.06;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (38.0 + aSeed.w * 34.0) * uPR / -mv.z;
        vFade = smoothstep(0.0, 0.15, life) * (1.0 - smoothstep(0.7, 1.0, life));
        vTint = aSeed.w;
        vSpin = sin(uTime * 1.8 + aSeed.y * 30.0) * 0.35;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying float vFade; varying float vTint; varying float vSpin;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        q.y = -q.y;
        float c = cos(vSpin), s = sin(vSpin);
        q = mat2(c, -s, s, c) * q;
        q *= 2.7;
        q.y += 0.25;
        // classic implicit heart: (x²+y²-1)³ - x²y³ ≤ 0
        float a = q.x * q.x + q.y * q.y - 1.0;
        float f = a * a * a - q.x * q.x * q.y * q.y * q.y;
        float fw = fwidth(f) * 1.5;
        float heart = 1.0 - smoothstep(-fw, fw, f);
        float edge = smoothstep(0.5, 0.32, length(gl_PointCoord - 0.5));
        float halo = exp(-dot(q, q) * 1.6) * 0.3 * edge;
        vec3 col = mix(vec3(1.0, 0.16, 0.3), vec3(1.0, 0.55, 0.68), vTint);
        col = mix(col, vec3(1.0, 0.85, 0.88), heart * smoothstep(0.4, -0.6, q.x - q.y) * 0.35); // glossy highlight
        float alpha = max(heart, halo) * vFade * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 2;
  return { points, uniforms };
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

export function createFlowerScene(container, { onStage, startAt = 0 } = {}) {
  const width = () => container.clientWidth || 1;
  const height = () => container.clientHeight || 1;

  // Renderer
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  const pixelRatio = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width(), height());
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.display = "block";
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(PALETTE.horizon, 7, 26);
  const camera = new THREE.PerspectiveCamera(35, width() / height(), 0.05, 120);

  // Lights
  scene.add(new THREE.HemisphereLight("#ffc9b4", "#4a2a1e", 0.85));
  const key = new THREE.DirectionalLight("#ffd0a4", 2.8);
  key.position.set(3.5, 7, 3);
  key.target.position.set(0, 1.5, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -3.5, right: 3.5, top: 4.5, bottom: -2.5, near: 1, far: 20 });
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight("#ff7d96", 2.1);
  rim.position.set(-4, 3, -5);
  scene.add(rim);
  const fill = new THREE.DirectionalLight("#ffb39c", 0.4);
  fill.position.set(-3, 2, 4);
  scene.add(fill);
  const front = new THREE.DirectionalLight("#ffe2d4", 0.9); // soft fill into the petal cup
  front.position.set(0.5, 7, 4);
  scene.add(front);
  const glow = new THREE.PointLight("#ff8a8f", 0, 4, 2);
  glow.position.set(0.4, 4.3, 1.3);
  scene.add(glow);

  // Environment
  const uTime = { value: 0 };
  scene.add(buildSky(), buildGround(), buildGrass(uTime), buildPebbles());
  const soil = buildSoilBurst();
  scene.add(soil.mesh);
  const pollen = buildPollen(uTime, pixelRatio);
  scene.add(pollen.points);
  const hearts = buildHearts(uTime, pixelRatio, new THREE.Vector3(0.1, 3.0, 0.05));
  scene.add(hearts.points);

  // Plant: spin (GSAP rotation) → plant (sway) → parts
  const spin = new THREE.Group();
  const plant = new THREE.Group();
  spin.add(plant);
  scene.add(spin);

  const curve = new THREE.CatmullRomCurve3(
    STEM_POINTS.map((p) => new THREE.Vector3(...p)),
    false,
    "centripetal"
  );
  const growUniforms = { uGrow: { value: 0 }, uTip: { value: curve.getPointAt(0) } };
  plant.add(buildStem(curve, growUniforms));
  const leaves = buildLeaves(curve);
  leaves.forEach((l) => plant.add(l.pivot));
  const head = buildHead();
  plant.add(head.anchor);

  // Animated state — GSAP tweens these numbers, apply() maps them to the scene
  const state = { burst: 0, grow: 0, nod: 1, bloom: 0, sway: 0, pollen: 0.25, glow: 0, hearts: 0 };
  const lookTarget = new THREE.Vector3(...CAM.start.target);
  const camOffset = new THREE.Vector3(...CAM.start.offset);

  const UP = new THREE.Vector3(0, 1, 0);
  const tangent = new THREE.Vector3();
  let lastBurst = -1;

  function apply(time) {
    // soil
    if (state.burst !== lastBurst) {
      soil.update(state.burst);
      lastBurst = state.burst;
    }

    // stem
    const g = state.grow;
    growUniforms.uGrow.value = g;
    curve.getPointAt(Math.max(g, 0.0001), growUniforms.uTip.value);

    // leaves unroll as the stem passes them
    leaves.forEach((l, i) => {
      const p = smooth((g - l.cfg.t) / 0.22);
      l.pivot.visible = g > l.cfg.t + 0.004;
      l.holder.scale.setScalar(0.04 + 0.96 * p);
      l.mesh.morphTargetInfluences[0] = smooth((g - l.cfg.t - 0.04) / 0.3);
      l.holder.rotation.x = Math.sin(time * 1.6 + i * 2) * 0.05 * state.sway;
    });

    // head follows the growing tip
    const budP = smooth((g - 0.72) / 0.28);
    head.anchor.visible = budP > 0.001;
    head.anchor.position.copy(growUniforms.uTip.value);
    curve.getTangentAt(Math.max(g, 0.0001), tangent);
    head.anchor.quaternion.setFromUnitVectors(UP, tangent);
    head.nod.rotation.x = state.nod * 1.2;
    head.body.scale.setScalar(Math.max(0.001, budP * (0.88 + 0.12 * smooth(state.bloom * 3))));

    // bloom
    const b = state.bloom;
    head.sepals.forEach((s) => {
      const p = smooth(b / 0.35);
      s.holder.rotation.x = lerp(0.12, 2.05, p);
      s.mesh.morphTargetInfluences[0] = p;
    });
    head.petals.forEach((pt) => {
      const p = clamp01((b - pt.delay) / 0.68);
      const e = 1 - Math.pow(1 - smooth(p), 1.6);
      pt.holder.rotation.x = lerp(pt.closed, pt.open, e) + Math.sin(time * 1.3 + pt.delay * 30) * 0.015 * state.sway;
      pt.mesh.morphTargetInfluences[0] = smooth(p * 1.1);
    });
    const sp = smooth((b - 0.45) / 0.5);
    head.stamens.scale.set(0.5 + 0.5 * sp, Math.max(0.001, sp), 0.5 + 0.5 * sp);

    // sway + atmosphere
    plant.rotation.z = Math.sin(time * 0.8) * 0.018 * state.sway;
    plant.rotation.x = Math.sin(time * 0.6 + 1.3) * 0.012 * state.sway;
    pollen.uniforms.uOpacity.value = state.pollen;
    hearts.uniforms.uOpacity.value = state.hearts;
    hearts.points.visible = state.hearts > 0.001;
    glow.intensity = state.glow * 1.6;
  }

  const fit = () => {
    const aspect = width() / height();
    return aspect < 1.1 ? Math.min(2.8, 1.25 / aspect) : 1; // pull back on portrait screens
  };

  // Controls (enabled once the show is over)
  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, {
    enabled: false,
    enableDamping: true,
    dampingFactor: 0.06,
    enablePan: false,
    minDistance: 1.8,
    maxDistance: 10,
    maxPolarAngle: Math.PI * 0.49,
  });

  // Spin after bloom
  let spinTween = null;
  function startSpin() {
    spinTween?.kill();
    spinTween = gsap.to(spin.rotation, {
      y: `+=${Math.PI * 2}`,
      duration: 24,
      ease: "none",
      repeat: -1,
    });
    spinTween.timeScale(0);
    gsap.to(spinTween, { timeScale: 1, duration: 4, ease: "power1.inOut" });
  }

  function placeCamera() {
    camera.position.copy(lookTarget).addScaledVector(camOffset, fit());
    camera.lookAt(lookTarget);
  }

  function enableControls() {
    placeCamera();
    controls.target.copy(lookTarget);
    controls.enabled = true;
    controls.update();
  }

  // Timeline
  const stage = (name) => () => onStage?.(name);
  const tl = gsap.timeline({ paused: true, defaults: { ease: "sine.inOut" } });
  tl.call(stage("seed"), null, 0)
    .to(state, { burst: 1, duration: 1.8, ease: "power2.out" }, 0.5)
    .to(state, { grow: 1, duration: 8, ease: "power1.inOut" }, 0.6)
    .to(state, { sway: 0.35, duration: 3 }, 1.5)
    .to(lookTarget, { x: CAM.grown.target[0], y: CAM.grown.target[1], z: CAM.grown.target[2], duration: 8.2 }, 0.4)
    .to(camOffset, { x: CAM.grown.offset[0], y: CAM.grown.offset[1], z: CAM.grown.offset[2], duration: 8.2 }, 0.4)
    .call(stage("grow"), null, 2.2)
    .to(state, { nod: 0, duration: 2.4, ease: "power2.inOut" }, 7.9)
    .to(lookTarget, { x: CAM.bloom.target[0], y: CAM.bloom.target[1], z: CAM.bloom.target[2], duration: 5.8, ease: "power2.inOut" }, 7.6)
    .to(camOffset, { x: CAM.bloom.offset[0], y: CAM.bloom.offset[1], z: CAM.bloom.offset[2], duration: 5.8, ease: "power2.inOut" }, 7.6)
    .call(stage("bloom"), null, 9.4)
    .to(state, { bloom: 1, duration: 5.8, ease: "power1.inOut" }, 9.6)
    .to(state, { glow: 1, duration: 4 }, 10)
    .to(state, { pollen: 1, sway: 1, duration: 3.5 }, 13)
    .to(state, { hearts: 1, duration: 4, ease: "power1.out" }, 12.6)
    .call(startSpin, null, 13.6)
    .call(() => {
      enableControls();
      onStage?.("done");
    }, null, 15.6);

  // Render loop
  const timer = new THREE.Timer();
  timer.connect(document);

  renderer.setAnimationLoop((ts) => {
    timer.update(ts);
    const t = timer.getElapsed();
    uTime.value = t;
    apply(t);
    if (controls.enabled) {
      controls.update();
    } else {
      placeCamera();
    }
    renderer.render(scene, camera);
  });

  const ro = new ResizeObserver(() => {
    camera.aspect = width() / height();
    camera.updateProjectionMatrix();
    renderer.setSize(width(), height());
  });
  ro.observe(container);

  tl.play(startAt, false); // false → fire stage callbacks we jump past

  return {
    replay() {
      spinTween?.kill();
      gsap.killTweensOf(spinTween);
      spinTween = null;
      controls.enabled = false;
      spin.rotation.y = 0;
      tl.restart();
    },
    dispose() {
      renderer.setAnimationLoop(null);
      ro.disconnect();
      tl.kill();
      spinTween?.kill();
      controls.dispose();
      timer.dispose?.();
      scene.traverse((obj) => {
        obj.geometry?.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m?.dispose());
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
