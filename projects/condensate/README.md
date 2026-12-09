# Condensate

A curtain of rain falls through a concrete hall and part of it gathers into a shape: a knot, a set of orbits, a stack of plates, a landscape, or anything you give it (a word, an SVG, a picture, a GLB model). Up to 160,000 particles are simulated on the GPU (52,000 on the low tier, 104,000 on medium). Move the pointer through the rain and the air pushes it; a fast stroke tears grains off the shape and they fall back into place.

The page is also a small kit of reusable effects, all driven from one call:

- **Hold to enter**: the room draws itself as wire while you hold, then a wave fills in the real surfaces from the centre outward.
- **Curtain**: rain that condenses into a shape and pours from one shape into the next.
- **Air**: a small fluid solver that the pointer stirs, with mist that rises from the floor.
- **Wipe**: a pointer trail that uncovers the room's wire frame and point cloud.
- **Change pulse**: a band of wire that crosses the room each time the shape changes.
- **Scan**: the solid room dissolves into a point cloud and back.
- **Finish**: glow only where materials ask for it, lens fringing, grade, vignette and grain.

It runs on WebGPU and falls back to WebGL 2. Everything is generated in code; there are no model, texture or point-cloud files.

## Run

Requires Node 22.18 or newer.

```sh
npm ci
npm run dev
```

`npm run build` creates a portable production build in `dist/` (use `npm run build -- --base=./` for a relative base). No backend or remote services are needed.

## Use

- **Hold** the button (or hold Space) to enter.
- **Move** the pointer or drag a finger to push the rain.
- **Prev / Next**, the arrow keys or a sideways swipe change the shape.
- **Scan** (S) switches between the solid room and its point cloud.
- **Your shape** takes a word or an SVG, PNG, JPG, WebP or GLB file. Files are read in the browser and never uploaded.
- Add `?q=low`, `?q=medium` or `?q=high` to pick the detail level, `?webgl` to force the WebGL 2 path, and `?capture` to hide the interface (add `?enter` to skip the hold gate). The demo page exposes the lab as `window.condensate` for console experiments.

## In your own page

```js
import { createLab } from './src/lab.js';

const lab = await createLab(document.querySelector('canvas'), {
  forms: [
    { name: 'Logo', source: { kind: 'svg', url: '/logo.svg' } },
    { name: 'Hello', source: { kind: 'text', text: 'HELLO' } },
  ],
});
await lab.enter();          // or lab.hold(0..1) while a button is held, then lab.enter()
lab.next();                 // pour into the next shape
lab.setScan(true);          // point-cloud mode
```

See [INTEGRATE.md](INTEGRATE.md) for the source map, every option, how each effect works, limitations and an agent brief.
