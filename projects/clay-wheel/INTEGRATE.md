# Integrate Clay Wheel

Run the original first with Node 22.18+ and `npm ci`, then `npm run dev`. This is a standalone Vite page built with three.js. No runtime network assets are required.

## Source map

- `src/clay.js`: the clay model, with no rendering. Outer and inner radius profiles on a fixed height grid (`ROWS`, `MAX_HEIGHT`), plus throwing-ring amplitude, slip, centring offset, low-order lumps, strain and collapse. `applyTool(clay, tool, hand, dt, spin)` applies `centre`, `open`, `pull` or `shape` and conserves volume. `step()` animates a collapse. `snapshot()`/`restore()` support undo.
- `src/clay-mesh.js`: writes the profiles into one fixed-size indexed `BufferGeometry` (outer wall, rounded rim, inner wall, floor) with analytic normals, helical throwing rings, wobble and cavity shading. `exportGeometry()` returns a clean, centred copy.
- `src/scene.js`: renderer, camera and controls, studio lighting, procedural wheel head and splash pan, clay materials, the realistic and graphic looks, GTAO post-processing, pointer-to-axis-plane mapping, and optional loading of Blender assets.
- `src/main.js`: page controller. A press raycasts the clay to find the contact height and radius; dragging away from or toward the wheel axis on screen moves the hand out or in, and vertical drag moves it up or down. Also handles the keyboard hand, tools, wheel speed, water, undo, export menu, guidance text, dialogs and cleanup.
- `src/export.js`: GLB (metres) and STL (millimetres) download. The exported mesh is closed at the base and the floor, its seam is welded, and degenerate triangles are removed, so it is watertight.
- `src/assets/` (optional): `wheel.glb` (nodes `WheelHead` and `SplashPan`, Y-up metres, origin at the wheel-head top centre) and `studio-env.hdr`. When present they replace the procedural wheel and the default room environment.
- Other `src` files are standalone copies of the OpenCartel interface primitives (buttons, cursor, dialogs, Markdown panel).

## Behaviour and limits

Units are metres. Throwing requires the wheel to turn (`spin` > 0.05). Pulling at or near `MIN_WALL` accumulates strain and triggers a collapse: the wall above the thinnest band slumps, flares and leans as one piece. Pulling stops thinning at the grid's height limit. Volume is conserved by adding height for opened pots, stretching the profile for solid lumps, or scaling the radius when the top is pressed down. Rings are geometry, with matching analytic normals; the graphic look omits ring shading. The model is axisymmetric apart from the wobble and lump harmonics, so it cannot make handles, spouts or cut rims. Collapse is a stylised sag, not a structural simulation.

Accessibility: tools and controls are buttons, a radio group and a range input. The stage is focusable, and arrow keys plus Space drive a keyboard hand. Under reduced motion the wheel's visible speed is capped and it starts slower. WebGL is required; a message appears if it is unavailable or the context is lost.

## Customize

Change clay bodies in `CLAYS` (`scene.js`), tool feel in `applyTool` (rates, spans, `MIN_WALL`), ring scale in `RING_WAVELENGTH`, and the graphic look's ramp and outline width in `scene.js`. Compare against the unchanged original at these moments: an off-centre lump, the first opening, mid-pull, a thin wall collapsing, both looks, a narrow portrait screen, and an export opened in another 3D tool.

`npm run build -- --base=./` builds a portable version; `npm run source` creates the standalone source archive. In an extracted archive, `node scripts/source-archive.mjs --verify` checks its manifest.

## Agent brief

Integrate Clay Wheel into [destination] with [scope]. First run the unmodified reference. Keep `clay.js` independent of rendering; adapt `scene.js` to the host's renderer lifecycle (one canvas per instance; call `destroy()` on unmount). Preserve volume conservation, the need for the wheel to turn, keyboard operation, reduced-motion behaviour and both looks. Compare centring, opening, pulling to collapse, shaping, undo and GLB/STL export against the original, and document intentional differences.
