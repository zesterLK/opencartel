# Catalog assets

- `public/previews/words-have-weight.webm` and `words-have-weight.png`: original silent recording and poster of the included Words Have Weight application, captured on 19 October 2026. The nine-second loop shows the real heavy-mode pointer lift and release. Only the stage was recorded; application controls were hidden for capture. It is a preview of the actual project, not a generated concept. Original application code is MIT licensed. The lettering uses Archivo Black; the font and its SIL Open Font License are included in the project's `public/fonts/` directory. See that project's attribution for the upstream font source.
- `public/previews/paper-shredder.webm` and `paper-shredder.webp`: original silent runtime recording and ready-state poster of the included Paper Shredder application, captured on 20 October 2026. The approximately 10.5-second WebM shows the actual page feeding, ribbons releasing, and paper settling in the bin. Only the rendered scene is recorded, at 960 × 409; the poster is a scene-only browser capture. These are original MIT-licensed runtime captures, not generated concepts. See the project's `ATTRIBUTION.md` for the scene and runtime asset provenance.

- `public/previews/velvet.webm`: original silent eight-second recording of the included Velvet renderer, captured on 22 October 2026. The light sweeps over its authored directional stroke and returns to the starting angle. Recorded through the renderer’s existing light-control API with no application overlays; encoded at 960 × 600, 25 fps. This is an original MIT-licensed runtime capture, not a generated concept.
- `public/previews/velvet.jpg`: original browser screenshot of the included Velvet application, captured on 22 October 2026, retained as the video’s poster fallback. It shows a real directional stroke on the procedural burgundy surface and the application controls. See the project’s `ATTRIBUTION.md` for runtime and font notices.

- `public/previews/small-worlds.webm`: original silent 16-second recording of the Small Worlds Canvas renderer, captured on 22 October 2026 at 960 × 600 and encoded at 60 fps after its image-sampling optimization. It travels inward through the postcard and window, then reverses to its opening frame. Captured directly from the actual renderer without interface overlays; the PNG source paintings and editable transforms remain in the project.
- `public/previews/small-worlds.webp`: original scene-only browser capture of the included Small Worlds renderer, captured on 22 October 2026 at 1280 × 800. It composites the production studio and city paintings through their actual recursive portals. See the project’s `ATTRIBUTION.md` for AI-assisted artwork provenance and reuse terms.

- `public/previews/wind-meadow.webm` and `wind-meadow.webp`: original clean canvas recordings of the included Three.js meadow, 23 October 2026. The silent approximately 12-second clip captures the live renderer with ambient wind at 70% and a diagonal drag. Recorded at 1280 × 800 using browser MediaRecorder, then encoded at 960 × 600 / 30 fps for the catalog. The poster is extracted from the same capture. Encoding frame rate is not a runtime performance measurement. No interface overlays or concept image are bundled. Original procedural geometry/code is MIT; the renderer includes CC0 photographed blade material and modeled tufts from Poly Haven, with Three.js and Chakra Petch notices in the project.
- `public/previews/slow-drawing-machine.webm` and `slow-drawing-machine.webp`: original clean canvas recordings of the included Canvas 2D machine, 23 October 2026. The silent approximately 12-second clip composites the actual ink and mechanism layers without interface overlays, with drawing speed at 2× for demonstration. Recorded at 1280 × 800 using browser MediaRecorder, then encoded at 960 × 600 / 30 fps; poster extracted from that capture. The application itself starts at 0.25×. Encoding frame rate is not a runtime performance measurement. Original drawing/code is MIT; Chakra Petch retains its OFL notice.

No third-party reference screenshots, concept images or research materials are bundled in the site.

## Typography

The catalog bundles the following unmodified font files from the official Google Fonts repository. Each retains its SIL Open Font License 1.1 in `public/fonts/`:

- **Syne** — Bonjour Monde and Lucas Descroix; `Syne-Variable.ttf`, used for the large site title. Source: https://github.com/google/fonts/tree/main/ofl/syne . License: `Syne-OFL.txt`.
- **Chakra Petch** — Cadson Demak; `ChakraPetch-Regular.ttf`, used for headings and controls. Source: https://github.com/google/fonts/tree/main/ofl/chakrapetch . License: `ChakraPetch-OFL.txt`.
- **Newsreader** — Production Type; `Newsreader-Variable.ttf` and `Newsreader-Italic-Variable.ttf`, used for text and italic connecting words. Source: https://github.com/google/fonts/tree/main/ofl/newsreader . License: `Newsreader-OFL.txt`.

Variable font filenames are simplified for the catalog; font contents are unchanged. No proprietary reference-site fonts are bundled.

## Interaction inspiration

The interactive title takes inspiration from [Jordan Egstad's portfolio](https://egstad.com/): individual letters select staggered typography effects and a page-color cycle. OpenCartel uses its own implementation, typography, palette and accessible controls. No source code or visual assets from that site are bundled.

## Anybody typeface
Anybody by Etcetera Type Company, bundled unmodified under the SIL Open Font License 1.1. Source: https://github.com/Etcetera-Type-Co/Anybody . License: `public/fonts/Anybody-OFL.txt`. Used for interface typography.

## Motion studies previews

`public/previews/chromatic-logo.webm`, `jitter-clock.webm`, `gradient-motion.webm` and their PNG posters are original silent renders of the included project renderers, produced in November 2026. The Jitter Clock preview was updated on 7 November to show both count cycles at one digit per second. Remotion drives the actual Canvas/WebGL code at deterministic timestamps, without interface controls. The 800 × 500 previews run at 30 fps (12, 20 and 30 seconds respectively); this encoding rate is not a runtime performance measurement. No reference footage is redistributed. The Oc mark is user-supplied OpenCartel artwork. Jitter Clock's derived Archivo Black contours retain the project's OFL notices. See each project’s attribution for visual inspiration and implementation details.

## Clay Wheel preview

`public/previews/clay-wheel.webm` and `clay-wheel.png` are original silent renders of the included Clay Wheel application, produced on 2 December 2026. A headless browser stepped the actual three.js renderer and clay simulation frame by frame at 30 fps through a scripted throw: centring, opening, two pulls and shaping, then a switch to the graphic look. The capture used the project's development-only capture mode, so no interface controls are shown. Frames were recorded at 1280 × 800 and encoded at 800 × 500 as a 9.4-second VP9 loop that crossfades back to its start; the poster is frame 205. This encoding rate is not a runtime performance measurement. The wheel, studio environment and clay detail maps are original Blender assets made for the project; see its `ATTRIBUTION.md`.

## Condensate preview

`public/previews/condensate.webm` and `condensate.png` are original silent renders of the included Condensate application, produced on 4 December 2026. A headless browser stepped the actual three.js WebGPU renderer and particle simulation frame by frame at 30 fps on a virtual clock through a scripted run: the pointer pushes through the rain, the knot pours into the orbits, then the scan turns the hall into wire and points. The capture used the project's development-only capture mode, so no interface controls are shown. Frames were recorded at 1280 × 800 and encoded at 800 × 500 as a 9.6-second VP9 loop that crossfades back to its start; the poster is the settled orbits just before the scan. This encoding rate is not a runtime performance measurement. The hall, shapes and shaders are generated in code by the project; see its `ATTRIBUTION.md`.
