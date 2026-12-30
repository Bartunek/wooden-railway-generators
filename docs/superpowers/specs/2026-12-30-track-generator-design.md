# Track generator: design

## Intent
Honza asked for "a similar app, but for track generation" after the train generator. Reading: design your own wooden-railway track pieces, see
whether they join bought track and let trains pass, put them together into a layout, and make them on a 3D printer or CNC machine, or take them
into Blender. Local web app, SolidCraft as the geometry engine, as before.

Non-goals: deployment, accounts, trains, slicing or G-code, automatic layout solving.
Anti-goals: pieces that look right but do not join; guesses shown as standards; copies of BRIO artwork or logos.

## Approaches
- **A. A sister app built from the train generator's engine (chosen).** SolidCraft sessions, server, exporters, viewer and look are proven there;
  catalogue, geometry, hints, dimensions and the layout builder are new. Costs some duplicated code in two folders.
- B. One shared library for both apps. Cleaner, but it means changing the finished train app, which must stay as it is.
- C. Add track to the train app. One app less, but its document is a train, not a branching layout.

## Coordinates
mm, degrees. X along the track, Y left, **Z = 0 on the table**. A piece starts at end A in the origin, heading +X. Track top = trackHeight.

## Structure
- `shared/`: `compat.ts` (sourced sizes), `catalog.ts` (14 kinds, limits, presets), `spec.ts` (documents, strict validation), `routes.ts` (centre
  lines and ends of a piece, in plain maths), `joint.ts` (peg and socket maths), `layout.ts` (where pieces go, loops, crossings), `hints.ts`.
- `model/`: `builder.ts`, `kit/` (section, ends), `kinds/`; every size is a named SolidCraft parameter.
- `server/`, `web/`, `library/`, `tests/` as in the train generator. Ports 5184 and 5183, so both apps run side by side.

## Kinds (14)
Track: straight, curve, S-bend. Junctions: switch, Y switch (optional middle track), crossing, track splitter, double straight.
Extras: ramp, bridge support, end stop, level crossing, joining plug, test piece.
Every end is a socket, a peg or plain. Grooves on the top or on both sides. A curve or switch with grooves on both sides can be turned over, so
its left and right versions are one part, and exports count them so.

## Layout
A tree of at most 40 pieces: each is joined to an open end of an earlier one, or lies loose. Click an open end, then a piece. The app finds
closed loops, says how far a loop misses and what each joint has to give, warns about pieces lying on each other, low bridges, two pegs or two
sockets meeting, different heights, and counts the supports that raised joints need.

## Hints
Same five levels and the same honesty rules as the train generator. New: joint against every documented joint; wheels in the groove; real
wheelbases in the curve; ramps against ordinary wagons; lengths, radii and angles against bought pieces; lane spacing; level height.
The owner can enter the joint of their own track; it then beats every source.

## Export
3MF, STL, STEP, router job (DXF by depth: outline, groove pockets, groove centre lines, sockets), 2D profiles, stacked sheets, Blender package,
SolidCraft design, GLB. A layout exports each different piece once, with quantities.

## Known limits
Nothing is printed or tested on real track. Joint sizes conflict between sources: print the test piece first.
