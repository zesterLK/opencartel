# Attribution

The clay model, geometry, materials, procedural textures, interaction and export code are original project code under the MIT licence. The throwing sequence (centring, opening, pulling, shaping) follows standard wheel-throwing practice; no reference images or third-party code are bundled.

Runtime dependency: [three.js](https://github.com/mrdoob/three.js) (MIT), including its example modules OrbitControls, RoomEnvironment, EffectComposer, GTAOPass, OutputPass, GLTFLoader, HDRLoader, GLTFExporter and STLExporter. Its licence is reproduced in `public/licenses/THIRD-PARTY-NOTICES.txt`.

## Studio assets (`src/assets/`)

All five files are original works made for this project in Blender 5.1.2 (Cycles) on 2 December 2026. They are released under this repository's MIT licence. No downloaded models, textures, HDRIs, scans or AI-generated images were used.

| File | What it is | How it was made |
| --- | --- | --- |
| `wheel.glb` | Wheel head (node `WheelHead`), two-piece splash pan with slurry, upper wheel body, speed lever and switch. glTF 2.0, Y-up metres, 34,310 triangles | Procedural geometry (bpy/bmesh) with procedural textures generated from seeded noise. The pan ambient occlusion is baked in Cycles. Exported with the Khronos glTF exporter and validated with no errors. |
| `studio-env.hdr` | 2048×1024 equirectangular studio environment (window key light, warm room) | A Cycles render of an original modelled workshop scene, rolled to three.js equirectangular orientation |
| `clay-normal.png`, `clay-roughness.png`, `clay-albedo-variation.png` | 1024² seamless wet-clay detail maps (grit, grog, finger-drag streaks; wet/dry roughness; luminance variation) | Procedural seeded noise |

The editable Blender master and the build scripts are kept with the author's production files and are not part of this repository.

OpenCartel collection controls, cursor, dialog motion, source panel and archive script are MIT-licensed project code. Bundled fonts and their OFL notices are in `public/fonts` and `public/licenses`. Vite and fflate are development dependencies with their own package licences.
