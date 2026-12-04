# 🌸 Flower for Maria: a procedural 3D blooming flower

A short real-time 3D scene that plays in the browser. A seed breaks through the soil, a stem grows and its leaves unroll, a bud lifts and opens into a flower, and then hearts and pollen drift up around it. I made it as a gift. I also used it to practice procedural modeling, custom shaders and animation choreography in Three.js.

**There are no 3D model files in this project.** Every petal, leaf, stem and blade of grass is generated in code at runtime.

<!-- Add a demo GIF/screenshot here once recorded, e.g.:
![Flower blooming demo](docs/demo.gif)
**Live demo:** https://your-deployment-url.vercel.app
-->

---

## ✨ Highlights

- **Procedural geometry.** Petals, sepals and leaves are parametric surfaces built straight into `BufferGeometry` from math functions (cupping, curling, edge waves, midrib folds). No Blender, no GLTF.
- **Morph-target blooming.** Each organic part is generated twice, once closed and once open, and stored as a morph target. The GPU interpolates between the two shapes, so a bud can unfurl smoothly without rebuilding any geometry.
- **Custom shader injection.** Built-in Three.js materials are extended with `onBeforeCompile`:
  - a **grow-from-base vertex shader** that "draws" the stem along a Catmull-Rom curve, tapering it and rounding off the growing tip;
  - a **wind shader** that sways 2,600 instanced grass blades on the GPU.
- **Hand-written GLSL particles.** Pollen and floating hearts are `Points` rendered with custom `ShaderMaterial`s. The heart shape comes from the implicit curve `(x² + y² − 1)³ − x²y³ ≤ 0`, evaluated per fragment.
- **A cinematic GSAP timeline.** One timeline coordinates soil burst → growth → camera move → bloom → glow → particles → idle spin. GSAP tweens a small plain `state` object, and an `apply()` function maps that state onto the scene every frame. Keeping animation state separate from rendering keeps the choreography easy to read and change.
- **Performance-minded rendering.** Instanced meshes for grass, pebbles, soil clods and stamens; a capped device pixel ratio; ACES tone mapping; soft PCF shadows; and full GPU resource cleanup on unmount (geometries, materials, renderer, observers, tweens).
- **Responsive and interactive.** The camera pulls back on portrait/mobile screens. Once the sequence ends, orbit controls unlock so you can explore the flower, and a replay button restarts the show.

---

## 🛠 Tech stack

| Layer | Tools |
|---|---|
| Framework | **Next.js 16** (App Router), **React 19** |
| 3D / WebGL | **Three.js** (r187): BufferGeometry, morph targets, InstancedMesh, custom GLSL |
| Animation | **GSAP 3**: timelines and caption transitions |
| Styling | **Tailwind CSS 4**, `next/font` (Geist + Cormorant Garamond) |
| Tooling | ESLint, Turbopack |

---

## 🧠 How it works

```
src/
├── app/
│   ├── layout.js              # fonts, metadata
│   └── page.js                # renders <FlowerExperience />
├── components/
│   └── FlowerExperience.jsx   # React shell: mounts the scene, animated captions, replay button
└── lib/flower/
    ├── geometry.js            # procedural petal / sepal / leaf surfaces + vertex painting
    └── scene.js               # renderer, lights, environment, shaders, GSAP timeline
```

### 1. Procedural surfaces (`geometry.js`)
A small `buildSurface(uSeg, vSeg, fn)` helper samples a function `f(u, v) → (x, y, z)` over a grid, where `u` runs along the length and `v` runs across the width. It produces positions, UVs, indices and normals. Each part's shape is described by a few parameters:

```js
// petal: width profile × cup × curl × wavy edge
let z = -cup * v * v * w;          // edges wrap toward the centre
z += curl * u * u * length;        // tip curls in (bud) or rolls out (bloom)
z += wave * Math.sin(v * 9 + u * 4) * u * w;
```

Calling the same function with "closed" and "open" parameters gives the base mesh and its morph target. Vertex colors are painted along a gradient, with a lighter central vein.

### 2. The flower head
Built from nested groups (`anchor → nod → body`), so the head can follow the growing stem tip, droop as a bud, lift, and swell, each on its own transform. It is made of 3 layers of petals (7 / 6 / 5) on a `MeshPhysicalMaterial` with sheen and a subtle emissive warmth, plus sepals that fold back and 38 instanced stamens with a pistil.

### 3. The stem grows in a shader
The stem is a `TubeGeometry` along a Catmull-Rom curve. Each vertex stores its position along the curve (`aT`) and the centre of its ring (`aCenter`). A uniform `uGrow` collapses every vertex beyond the growth front onto the tip, so the stem looks like it is being extruded in real time and the mesh never has to be rebuilt.

### 4. Choreography
```
0.5s  soil clods burst outward
0.6s  stem grows (8s), leaves unroll as the tip passes them
7.9s  bud lifts its head, camera glides in
9.6s  petals open layer by layer with staggered delays
12.6s hearts + pollen rise, warm glow fades in
13.6s plant begins a slow spin
15.6s orbit controls unlock, "Watch it bloom again" appears
```
Captions in React are synced to the 3D timeline through an `onStage` callback, and GSAP animates each caption in with a blur-to-sharp stagger.

---

## 🚀 Getting started

```bash
git clone https://github.com/goosecooding/flower-model-3d.git
cd flower-model-3d
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

**Dev tip:** add `?t=<seconds>` to the URL (e.g. `http://localhost:3000/?t=10`) to jump straight to any point in the timeline while tweaking a stage. This works in development only.

```bash
npm run build && npm start   # production build
```

---

## 📚 What I learned

- Modeling organic shapes with math instead of a 3D modeling tool, and how much character a few parameters (cup, curl, wave) can give a shape.
- Extending Three.js's built-in PBR materials with `onBeforeCompile`, so they keep lighting, shadows and fog while gaining custom vertex behaviour. This includes giving the shadow depth material the same deformation so the shadows match.
- Structuring a long animation as **state → apply()**, so one GSAP timeline drives dozens of scene properties without the code turning into a mess.
- Managing WebGL resources correctly inside React's lifecycle (mount once, dispose everything on unmount).

---

## 💌 Why

It was made for someone special. Projects like this are a fun way to push my skills, because "it has to look beautiful" is a demanding requirement.

---

Built by **Hamadou**, [GitHub @goosecooding](https://github.com/goosecooding)
