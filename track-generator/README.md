# Track Generator

Design your own track for wooden railways, see whether it joins bought track and lets trains pass, lay it out, and export it for 3D printing, CNC or Blender. It runs on this computer, in the browser. SolidCraft builds the geometry; the [design document](docs/superpowers/specs/2026-12-30-track-generator-design.md) explains how. It is the sister of the train generator and can run beside it.

![A layout in the realistic view](docs/screenshots/layout.png)

The shapes are original. This project is not connected with BRIO or any other brand.

## Start

You need Windows with SolidCraft installed (tested with 0.77.0) and Node 26 or newer.

```powershell
npm install
npm start
```

Then open http://127.0.0.1:5184.

If SolidCraft is not found, set `SOLIDCRAFT_CLI` to the full path of `solidcraft-cli.exe`. Your open SolidCraft window is never touched.

## Before you print a whole layout

1. **Print the test piece first.** It is under Extras, takes little material, and has a peg, a socket and both grooves. Published sizes of bought joints disagree by up to 4 mm, and nothing from this app has been printed yet.
2. **Or measure a bought piece.** The Fit tab shows the six sizes. They then count instead of the published ones, and every new piece gets a joint that suits them.
3. **Check pegs before a child plays with them.** They are the weakest place. These designs are not certified toys.

## What you can do

- Start from 36 pieces of 14 kinds: straights and adapters, curves, S-bends, switches, Y and three-way switches, crossings, splitters, double track, ramps, bridge supports, end stops, level crossings, a joining plug and the test piece.
- Change sizes, angles, ends and colours. Marks on the sliders show the sizes of bought pieces. Each hint says how well it is sourced.
- Lay up to 40 pieces: click a ring in the picture, then a piece. The app finds closed loops, says how far a loop misses, and warns about tracks that lie on each other, low bridges, pegs that meet pegs, and raised joints without a support.
- Switch between a realistic view, with a toy train for scale, and a technical one with dimensions and sections.

## Export

| For | Formats |
|---|---|
| 3D printing | 3MF with colours, plates and notes; STL |
| CNC and laser | Router job for flat track with a layer for each depth; STEP for 3D milling; 2D profiles; stacked sheets |
| Blender | GLB with an import script; a layout comes in with every piece in its place |
| CAD | STEP; SolidCraft design with named parameters; GLB |

A layout exports each different piece once, with quantities. Left and right curves and switches with grooves on both sides are one part: turn it over.

## What is not certain

- **Joints.** Sources conflict, and none is from BRIO. By calculation the default joint suits all published ones.
- **Ramps.** The shape of the bought ramp is not published. On a ramp of its size, ordinary wagons may brush the track at the foot, by calculation. The gentle ramp avoids that.
- **Tight curves.** The strict calculation says that some bought trains do not fit bought small curves, although they run there.

The sources are in [docs/research/track-dimensions.md](docs/research/track-dimensions.md) and [docs/research/brio-dimensions.md](docs/research/brio-dimensions.md).

## Public web site

The same app runs at https://wooden-track-generator.netlify.app without an installation. Netlify builds it from the `main` branch: `netlify.toml` and `netlify/` hold the settings, a server entry, and a script that fetches one fixed release of SolidCraft for Linux. The server sleeps after a few quiet minutes, so the first model can take some seconds.

## Folders

| Folder | Contents |
|---|---|
| `shared/` | Catalogue, limits, sourced dimensions, joint and layout maths, hints |
| `model/` | The parametric models, as SolidCraft commands |
| `library/` | All 36 pieces as SolidCraft files with pictures |
| `server/` | Local server and exporters |
| `web/` | Browser app |
| `docs/` | Design, API and research |

## Development

| Command | What it does |
|---|---|
| `npm run dev` | App with live reload, on http://127.0.0.1:5183 |
| `npm test` | Rules and all ready-made pieces |
| `npm run test:model` | Both ends of every slider and random pieces, checked against an independent calculation; takes minutes |
| `npm run test:server` | Server and exporters |
| `npm run test:web` | Web units |
| `npm run test:e2e` | Whole app in a browser |
| `npm run typecheck`, `npm run typecheck:web` | Types |
| `npm run library`, `npm run thumbs` | Rebuild the design files and the catalogue pictures after changing shapes |

Two test suites need a one-time setup:

- `npx playwright install chromium` downloads the browser for `npm run test:e2e`.
- `npm run setup:python` downloads Blender's Python packages and a strict 3MF reader for `npm run test:server` (about 1 GB, needs [uv](https://docs.astral.sh/uv/)). `TRACK_VENV` can point to the `.venv` folder of the train generator instead. Without either, those tests are skipped, and the run says so.

`PORT` changes the server port and `TRACK_CACHE` the cache folder. The cache (`.cache`) can be deleted at any time while the server is stopped.
