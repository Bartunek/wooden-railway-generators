# Train Generator

Design your own trains for wooden railways, see whether they suit bought track, and export them for 3D printing, CNC or Blender. It runs on this computer, in the browser. SolidCraft builds the geometry; the [design document](docs/superpowers/specs/2026-12-29-train-generator-design.md) explains how.

![The realistic view](docs/screenshots/realistic.png)

The shapes are original. This project is not connected with BRIO or any other brand.

## Start

You need Windows with SolidCraft installed (tested with 0.76.0) and Node 26 or newer.

```powershell
npm install
npm start
```

Then open http://127.0.0.1:5174.

If SolidCraft is not found, set `SOLIDCRAFT_CLI` to the full path of `solidcraft-cli.exe`. Your open SolidCraft window is never touched.

## Before you print a whole train

1. **Measure the magnet height on a wagon you own.** Published sources disagree, and the app starts from a best estimate of 13 mm above the groove floor. The Fit tab shows how to measure, and applies your number.
2. **Print one coupler and one wheel first.** No part has been printed yet: every fit comes from measured digital models, not from a real printer.
3. **Take magnets seriously.** Swallowed magnets can cause severe injuries. Use the holder as described in the exported notes, glue what the notes say to glue, and check it regularly. These designs are not certified toys. The notes list the small parts for each vehicle.

## What you can do

- Start from 30 designs of 14 types: steam, shunter, diesel, electric, streamliner, tram, tender, flat, gondola, boxcar, tanker, hopper, coach and log wagon.
- Change sizes, angles, options and colours. Marks on the sliders show values that bought trains and track use. Each hint says how well it is sourced.
- Couple up to 20 vehicles and see them on straight track, small curves or large curves.
- Switch between a realistic view and a technical one with dimensions, sections, hidden lines and an exploded view.

There is no evidence that trains follow multiples of the track lengths, so the app shows those multiples as information, not as a rule. The sources are in [docs/research/brio-dimensions.md](docs/research/brio-dimensions.md).

## Export

| For | Formats |
|---|---|
| 3D printing | 3MF with colours, plates and notes; STL |
| CNC, laser and lathe | STEP for 3D milling; DXF and SVG profiles; stacked sheets; lathe profiles |
| Blender | GLB with an import script that sets up scale, names, materials and wheel axes |
| CAD | STEP; SolidCraft design with named parameters; GLB |

Each package has a README or notes with fits, hardware and assembly. A train exports one file or folder per different vehicle, with quantities.

## Public web site

The same app runs at https://wooden-train-generator.netlify.app without an installation. Netlify builds it from the `main` branch: `netlify.toml` and `netlify/` hold the settings, a server entry, and a script that fetches one fixed release of SolidCraft for Linux. The server sleeps after a few quiet minutes, so the first model can take some seconds.

## Folders

| Folder | Contents |
|---|---|
| `shared/` | Vehicle catalogue, limits, dimensions with sources, and fit hints |
| `model/` | The parametric models, as SolidCraft commands |
| `library/` | All 30 designs as SolidCraft files with pictures |
| `server/` | Local server and exporters |
| `web/` | Browser app |
| `docs/` | Design, plan, API and research |

To add a vehicle type, see [model/archetypes/README.md](model/archetypes/README.md).

## Development

| Command | What it does |
|---|---|
| `npm run dev` | App with live reload, on http://127.0.0.1:5173 |
| `npm test` | Rules and models |
| `npm run test:model` | Full model sweep with SolidCraft, slow |
| `npm run test:server` | Server and exporters |
| `npm run test:web` | Web units |
| `npm run test:e2e` | Whole app in a browser |
| `npm run typecheck`, `npm run typecheck:web` | Types |
| `npm run library`, `npm run thumbs` | Rebuild the design files and the catalogue pictures after changing shapes |

Two test suites need a one-time setup:

- `npx playwright install chromium` downloads the browser for `npm run test:e2e`.
- `npm run setup:python` downloads Blender's Python packages and a strict 3MF reader for `npm run test:server` (about 1 GB, needs [uv](https://docs.astral.sh/uv/)). Without it, those tests are skipped, and the run says so.

`PORT` changes the server port and `TRAIN_CACHE` the cache folder. The cache (`.cache`) can be deleted at any time while the server is stopped.
