# Attribution

The simulation, shaders, room, shapes, interface and demo are original project code under the MIT licence. Every surface, shape and texture is generated in code at run time; no model, texture, point-cloud, HDRI or AI-generated files are bundled.

## Reference

The set of effects (a hold-to-enter gate, a reveal wave, a rain curtain that condenses into shapes, pointer-driven air, a wire trail, a change pulse, a point-cloud scan) follows the interactive site [bricelab.dev](https://www.bricelab.dev/), which was studied as a reference for what such a piece can do. Nothing from that site is used here: no code, models, lightmaps, point data, textures, fonts, copy, layout or name. The hall, the built-in shapes, the palette and all implementation were made for this project.

## Methods

- Fluid: Jos Stam, "Stable Fluids" (1999), with vorticity confinement after Fedkiw, Stam and Jensen (2001).
- Rain nozzle layout: the sunflower (Vogel) spiral.
- Shape pairing between morphs: sort along an axis with a fixed shuffle inside buckets, a common point-cloud morph technique.

## Dependencies

Runtime: [three.js](https://github.com/mrdoob/three.js) r186 (MIT), including its WebGPU renderer, TSL, and the example modules BloomNode, MeshSurfaceSampler, BufferGeometryUtils, SVGLoader and GLTFLoader. Its licence is reproduced in `public/licenses/THIRD-PARTY-NOTICES.txt`.

OpenCartel collection controls, cursor, dialog motion, source panel and archive script are MIT-licensed project code. Bundled fonts and their OFL notices are in `public/fonts` and `public/licenses`. Vite and fflate are development dependencies with their own package licences.
