# Integrate Condensate

Run the original first with Node 22.18+ and `npm ci`, then `npm run dev`. This is a standalone Vite page built with three.js r186 (`three/webgpu` and the TSL shading language). No runtime network assets are required.

## Quick start

```js
import { createLab } from './src/lab.js';

const lab = await createLab(canvas, {
  forms: [{ name: 'Knot', source: { kind: 'knot' } }, { name: 'Logo', source: { kind: 'svg', url: '/logo.svg' } }],
  quality: 'auto',                 // 'auto' | 'low' | 'medium' | 'high'
  onProgress: (fraction, label) => {},
});
lab.hold(0.5);                     // 0..1 while your enter button is held: draws the wire room
await lab.enter();                 // the reveal wave, lights, rain, then the first shape
await lab.go(1, +1);               // or lab.next() / lab.prev(); direction decides which way the shape pours
lab.setScan(true);                 // solid room -> point cloud; false brings it back
await lab.addForm({ name: 'Hi', source: { kind: 'text', text: 'HI' } });
lab.on('change', ({ index, form }) => {});   // also: 'enter', 'live', 'settle', 'scan', 'forms', 'quality', 'error'
lab.destroy();
```

The canvas is sized by CSS; the lab follows it with a `ResizeObserver`. One canvas per lab, and one lab per page: the reveal field's uniforms are shared module state. `go()` rejects (and emits `error`) if a form cannot be sampled, and navigation stays usable.

### Shape sources

| `kind` | Fields | Notes |
| --- | --- | --- |
| `knot`, `orbits`, `stack`, `relief` | `knot`: `p`, `q`, `tube`; `orbits`: `rings`; `stack`: `plates`; `relief`: none | Built in, made from maths |
| `text` | `text`, optional `font`, `depth` | Drawn to a canvas and sampled as a slab |
| `svg` | `markup` or `url`, optional `depth` | Filled paths are extruded and sampled |
| `image` | `url`, optional `depth`, `relief` | A cut-out uses its alpha; a full photo uses brightness and gets a relief |
| `model` | `url` (GLB or glTF) | Mesh surfaces are sampled by area |
| `points` | `positions` (xyz array), optional `normals` | Your own point data |

Any source accepts `rotation: [x, y, z]`. A form may set `scale` and `flat` (flat shapes turn to face the viewer; text, SVG and images are flat by default).

### Other options

`forceWebGL`, `reducedMotion`, `curtain` (overrides for `CURTAIN_DEFAULTS` in `src/engine/curtain.js`), `colors` (`CURTAIN_COLORS`) and `post` (`POST_DEFAULTS` in `src/engine/post.js`). Live values are uniforms you can set at any time: `lab.curtain.U`, `lab.fluid.U`, `lab.post.U`, `lab.field` and `lab.room.U`.

## Source map

- `src/lab.js`: the public API. Builds the renderer, camera, room, curtain, fluid, trail and post chain; owns the timeline (hold, enter, change, scan), the pointer mapping, the quality tiers and the frame-rate ladder.
- `src/engine/curtain.js`: the particles. One compute pass per frame updates every particle. A rain particle falls from a nozzle disc, is sprung sideways to its strand, splashes on the plinth and respawns. A form particle is sprung to its place in the current shape. `amount` (0 to 1) decides how many form particles have left the rain, top of the shape first. `progress` (0 to 1) moves them from the previous shape to the current one along an arc, staggered so the shape pours. Both kinds are pushed by the fluid and by a divergence-free noise field. Grains are opaque lit sphere sprites; rain is velocity-stretched streaks.
- `src/engine/shapes.js`: turns a source into `count` points and normals in a unit box, measures how deep each point sits under the shape's top (for shading), and orders points so neighbours in one shape travel to neighbours in the next.
- `src/engine/fluid.js`: a 96 x 128 stable-fluids solver on a vertical plane that faces the camera (advect, vorticity, stir, project) plus a mist field. The pointer and a slow wandering source stir it.
- `src/engine/field.js`: the reveal field. For a world position `p`, `d = horizontal distance from the centre + height * descent + noise`. Wire lines, real surfaces, the change pulse and the scan are all thresholds on `d`, which keeps them in step.
- `src/engine/room.js`: the hall, built from primitives in code. The same geometry gives the solid meshes, the wire edges (`EdgesGeometry` at 30 degrees, each segment tagged with its midpoint and a random number) and the surface-sampled point cloud. The hall is layered: a ring of columns round the plinth, an arcade of piers, an aisle and the outer wall. Also the water mirror, lights, light shaft and drifting dust. Replace this file to stage the curtain somewhere else.
- `src/engine/trail.js`: a 128 x 128 screen-space texture that the pointer paints into and that fades; the wire and point materials read it.
- `src/engine/post.js`: scene pass with a second "glow" target, bloom on the glow only, lens fringing, grade, vignette, grain, and FXAA anti-aliasing.
- `src/engine/glow.js`: lets a material write its glow colour, and switches that off in passes that have no glow target (the water mirror).
- `src/main.js`, `index.html`, `src/style.css`: the demo page. Other `src` files are standalone copies of the OpenCartel interface primitives (buttons, cursor, dialogs, Markdown panel).

## Behaviour and limits

Units are metres. The hall is 45 m across and 12.5 m high (the open centre inside the arcade is 30 m); the curtain falls from 10.4 m onto a plinth at 0.36 m. Particle counts are fixed when the lab is created: 12k rain + 40k form (low), 24k + 80k (medium), 40k + 120k (high). When frames stay under about 42 per second, the lab first lowers the pixel ratio in steps and then thins the rain. After five smooth two-second windows it gives one step back, at most twice.

WebGPU is used when available; otherwise the same code runs on WebGL 2 through three.js, where compute passes become transform feedback. WebGL 2 needs float colour buffers. If neither starts, the demo shows a message.

Shapes are point samples, not meshes: thin features need enough particles to read, and very large or detailed models are reduced to the particle count. The fluid is a 2D slice facing the camera, not a volume. The room lighting is direct lights and fog, with no baked global illumination. Uploaded files are read locally; nothing leaves the page.

Accessibility: every control is a button or input with a keyboard path (hold Enter or Space to enter, arrows to change, S to scan, Escape to close the shape panel). Under reduced motion, timelines are shortened to a quarter second, the camera stops following the pointer and the grain is off.

## Customize

- **Look**: `CURTAIN_COLORS`, `CURTAIN_DEFAULTS` (sizes, glow, rain width and stretch), `POST_DEFAULTS`, and the colours in `field.js` (`bandColor`, `lineColor`, `scanColor`).
- **Feel**: `stiffness`, `formStiffness`, `formDamping`, `gustPush`, `release` (how easily a gust tears grains off), `stagger` and `sweep` (how a shape fills in), `morphStagger`, `morphLead`, `arcLift`, `arcSide`, `arcBurst` (how one shape pours into the next).
- **Timing**: the `enter`, `go` and `setScan` functions in `lab.js`.
- **Place**: `ROOM` and `build()` in `room.js`. Keep the emitter above the plinth and pass matching `top` and `bottom` to the curtain.

Compare against the unchanged original at these moments: the wire room while holding, the reveal wave half-way, a settled shape, a fast pointer stroke through it, mid-morph, the change pulse, the scan half-way and complete, a narrow portrait screen, `?webgl`, and reduced motion.

`npm run build -- --base=./` builds a portable version; `npm run source` creates the standalone source archive. In an extracted archive, `node scripts/source-archive.mjs --verify` checks its manifest.

## Agent brief

Integrate Condensate into [destination] with [scope]. First run the unmodified reference. Keep `src/engine` independent of the page; drive it only through `createLab` and the returned controls, and call `destroy()` on unmount. Use `three/webgpu` r186 or newer and keep one renderer per canvas. Preserve the WebGL 2 fallback, the quality tiers and frame-rate ladder, keyboard operation and reduced-motion behaviour. Supply the destination's own shapes through `forms`; do not ship third-party logos or models without permission. Compare the eleven moments listed above against the original and document intentional differences.
