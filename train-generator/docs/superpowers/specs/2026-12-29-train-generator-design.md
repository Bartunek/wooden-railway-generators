# Train generator: design

## Intent
Honza wants to design his own Brio-compatible wooden-railway trains: pick a predefined train, customise it,
see whether it will play well with bought parts, and make it on a 3D printer or another CNC machine, or take it
into Blender for more organic shapes. "Train components" = rolling stock and its parts (not track).

Goals, in the order given: (1) parametric model in SolidCraft, (2) local browser app with predefined shapes,
customising, and compatibility hints, (3) good-looking technical and realistic views, (4) export for 3D printing
first, other CNC second, Blender third, (5) thorough independent testing.
Non-goals: deployment, accounts, track generation, slicing/G-code.
Anti-goals: a pretty app whose parts do not fit; invented "standards" presented as facts; copies of real BRIO
designs or logos (we say "Brio-compatible"; shapes are our own).

## Approaches considered
- **A. SolidCraft is the geometry engine, a small local Node server drives `solidcraft-cli` (chosen).** One source of
  truth, exact STEP, editable `.sc` with real named parameters. Spike: open + change parameter + export GLB = 0.12 s,
  first build from script + STL + STEP + GLB = 1.9 s. Needs SolidCraft installed, fine for a local app.
- B. Re-implement geometry in the browser (OpenCascade/Manifold wasm). No install, but two models that drift.
- C. Embed SolidCraft's web build. No embedding API or package was found in its docs.

## Coordinates and units
mm, degrees. X = travel, front is +X. Y = lateral. Z up. **Z = 0 is the wheel contact plane (bottom of the track
groove).** Track top surface is Z = +grooveDepth. Vehicle is centred on X = 0, Y = 0.

## Structure (single npm package, TypeScript, ESM, Node 26, no monorepo)
- `shared/` pure TS, no Node or DOM APIs. `compat.ts` (sourced dimensions, from docs/research/brio-dimensions.md, each
  with nominal, min, max, confidence, source URLs), `spec.ts` (TrainSpec type, validation), `catalog.ts` (archetypes:
  parameter definitions, options, colour slots, presets), `hints.ts` (compatibility rules and snapping).
- `model/` generators: `buildCommands(spec) -> {commands, parts}`; `solidcraft.ts` (CLI runner);
  `build-library.ts` writes `library/<preset>.sc` plus a snapshot PNG for every preset.
- `server/` HTTP API on 127.0.0.1 only; build cache in `.cache/`; exporters.
- `web/` Vite + React + three.js.
- `tests/` unit (vitest), geometry (real SolidCraft), e2e (Playwright).

## TrainSpec
`{version:1, name, archetype, params:{[key]:number}, options:{[key]:string|boolean|number}, colors:{[slot]:'#rrggbb'}}`.
Validation clamps nothing silently: out-of-range or unknown keys are errors with a readable message. Only validated
numbers ever reach a SolidCraft expression; names are sanitised; no user text goes to a command line.

## Archetypes (14)
Locomotives: steam, tank/shunter, diesel, electric (pantograph), streamliner, tram.
Wagons: tender, flat, gondola, boxcar, tanker, hopper, passenger coach, log car.
All share one chassis/running-gear/coupler kit so compatibility lives in one place: wheels, axles, magnet pockets.
Shared options: wheel style (disc, spoked), assembly (steel pin axle, printed axle, bought wheel sets), coupler
(magnet pocket with screw or glue-in, plain), print clearance. Archetype options as suits (chimney, dome, windows, load).
Every dimension is a named SolidCraft parameter used through expressions, so the `.sc` stays editable by hand.

## Compatibility hints
Per parameter: state `match` (on a standard value), `near` (offer a one-click snap), `ok` (free choice), `warn` (works
poorly), `bad` (will not fit), with the reason, the number, and the source's confidence. Rules: gauge and wheel
width against groove, axle height, magnet size/height/protrusion, overall width/height against bridges and tunnels,
wheelbase against the smallest curve (geometry, not a guess), overhang on curves, vehicle length against track-length multiples,
angles against the 45 degree curve unit and 15 degree steps, min wall thickness, small-part and magnet safety for children.
Sliders show ticks at standard values and snap softly to them; holding Alt disables the snap.

## Views
Technical: orthographic, clean edges, hidden-line option, dimensions, front/side/top/iso, section, compatibility overlay
(track cross-section, tunnel envelope). Realistic: PBR painted wood / raw wood / plastic / metal, soft shadows, studio
and playroom lighting, on a piece of wooden track, optional path-traced still, PNG save.
A train can be composed of several vehicles, coupled, on track; the composition is saved and loaded as JSON.

## Export
- 3D print: 3MF (parts laid out on the bed, print orientation, separate named objects, colours) and STL zip, with print notes and a hardware
  list. Clearance and nozzle are settings. Meshes must be watertight.
- CNC: STEP (exact) for milling; DXF + SVG profiles for laser/router (side, top, front, and a layered "stacked ply" set
  with a chosen sheet thickness); lathe profile DXF for wheels.
- Blender: zip with GLB (named objects, materials, sensible origins) and an import script that sets mm units, makes collections, parents the
  parts, and marks the functional zones (axle bores, magnet pockets) that must not be sculpted.
- SolidCraft: the `.sc`.

## Decisions taken without asking (easy to change)
Local-only git repository in this folder; React; SolidCraft CLI as engine; own shapes, no BRIO branding; English UI.

## Known limits
**Couplers touch at the foot of ramps.** By calculation, on a ramp whose hollow has the 198 mm radius from the research, the
couplers of ordinary presets (wheelbase 34, magnet centre 13) reach into the track top: wagons by 0.62 mm, locomotives by 0.73; BRIO's
loco 33595 clears it by 0.14 by the same formula, because of its wheelbase of 51. Shape alone cannot solve it: even the
magnet's own lower edge has only 0.56 mm of room, and it needs a 1.2 mm wall and its pocket gap below it. The lower front edge
is therefore rounded as far as the wall allows (0.9 mm; wagons were at 0.69, locomotives at 0.81), the defaults stay, and the hint says so.
Decided against, for now:
- magnet centre 14 instead of 13 (would clear by 0.3): trades coupling on an uncertain number that the owner can measure;
- wheelbase 51 (0.3): binds in curves, and curves are on every layout;
- protrusion 6 (0.2): 36 mm wide bodies meet on the small curve.
The touch is far below the 3 mm groove depth, so the wheels stay guided. If a measured wagon gives another magnet height, only
that value changes: `undersideProfile` in shared/spec.ts and the hint follow. `flat-long-pipes` is a display piece for flat
layouts.
