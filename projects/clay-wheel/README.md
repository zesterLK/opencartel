# Clay Wheel

Throw a pot on a spinning potter's wheel in the browser. Press against a wobbling lump of wet clay to centre it, press down to open it, pull the walls up and shape a neck or belly, then download the pot as a GLB model or an STL file for 3D printing (in millimetres). Switch between a realistic look (physically based wet clay, studio lighting, ambient occlusion) and a simple graphic look (flat toon shading with an outline). Both looks use the same geometry.

The clay is a surface of revolution described by two radius profiles: the outer wall and the inner wall. Every tool step conserves the clay's volume, so pulling a wall up thins it, pressing the top down spreads the lump, and a wall pulled too thin collapses. It is a playful simulation of throwing, not a ceramics trainer.

## Run

Requires Node 22.18 or newer.

```sh
npm ci
npm run dev
```

`npm run build` creates a portable production build in `dist/` (use `npm run build -- --base=./` for a relative base). No backend or remote services are needed.

## Use

- **Primary drag / one finger**: your hand on the clay. **Right-drag / two fingers**: look around. **Wheel**: zoom.
- **1 Centre · 2 Open · 3 Pull · 4 Shape** choose the tool. The wheel must be turning for clay to move.
- **Water** re-wets the clay (it dries as you work). **Undo** (Z) steps back. **G** switches the look.
- **Keyboard**: focus the stage, move your hand with the arrow keys and hold Space to press.

See [INTEGRATE.md](INTEGRATE.md) for the source map, customization points, limitations and an agent brief.
