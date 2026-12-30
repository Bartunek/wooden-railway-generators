# Adding an archetype

One file per archetype exports `function name(b: Builder, spec: TrainSpec): void`. Register it in `MODELS` in `../index.ts`;
the tests then pick it up by themselves. The kit has already made the parameters (every catalog key, by its own name),
the chassis with couplers, the wheels and the axles. The archetype makes everything above `deckHeight`.

`boxcar.ts` is the simplest complete example. The usual order:

1. `b.derive("wallEnd", "bodyLength / 2 - 1 mm", "what it is")` names each size you use more than once. Every size and
   position is an expression of parameters, so the .sc file can be edited by hand. `b.v(expr)` gives today's number, for
   deciding whether a feature exists at all. Such a decision changes `structureKey`, which is what it is for.
2. Make bodies with `box`, `cylinder`, `cone`, `revolve`. A `Target` is `{ body }` for a new body, or `{ join }`, `{ cut }`,
   `{ intersect }` with body names. Use `roof`, `roofRibs`, `roundedBox`, `seat`, `dome` from `../kit/bodywork.ts`.
   Outlines: `prism` (any outline, pushed along an axis), `loft` (a smooth skin over cross-sections), `roundRect` from bodywork.
   Shared assemblies: `../kit/cabin.ts` (closed cabs: walls around a dark block that shows as windows, raked windscreens,
   lamps, stripes), `../kit/walls.ts` (rims, rib frames), `../kit/cargo.ts` (heaps, stacks).
3. Round with `b.round(name, body, radius, points)`. One point per smooth chain of edges, on the edge, not at a corner.
4. `dowelJoint(b, name, CHASSIS, body, [x, y, "deckHeight"])` for each part that stands on the deck. Keep dowels at
   |y| <= chassisWidth / 2 - 3.2, over the solid undercarriage. Floors above a dowel need 3.6 mm.
5. `b.part(body, {...})` once per distinct part, after its last feature: slot, role, flat print face, note. Identical copies go in `copies`.
6. `declareChassis(b, spec)` last.

One body per colour slot, because a printed part has one colour. Bodies may touch but never overlap; leave `printClearance`
per side where one part goes into another. Stay within `bodyLength` and `bodyWidth`, and agree with the archetype's `tops()`.

Avoid:
- a cylinder that only touches a flat face, or a cut that ends exactly on one: meshes come out with open edges. Overshoot by 1 mm.
- fillets that use up a whole face. Cap radii with `min(...)`.
- joining many pieces one by one: make them as bodies and join them in one `combine`, which is many times faster.
- `max(0 mm, area)`: units are checked. Write `0 mm * 1 mm` for an area.

If a spec passes validation but cannot be built, fix the model or add a readable rule to the archetype's `problems` in
`shared/catalog.ts`.

Check with `npm test` (presets), then `npm run test:model -- boxcar` (all extremes and random vehicles). Then look at it:
`solidcraft-cli snapshot x.sc --out x.png --camera '{"target":[0,0,24],"yaw":3.9,"pitch":0.25,"distance":130}'` shows the front.
