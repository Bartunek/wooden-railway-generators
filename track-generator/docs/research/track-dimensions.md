# Track dimensions: joints, junctions, ramps, supports

Researched 2026-12-30. This adds what track needs to `brio-dimensions.md`, which was copied unchanged from the train generator and stays the
source for the track section, the curves, the wheels and the couplers. All values in mm.

BRIO publishes no drawing of its track. Nothing here was measured by us on a real piece, and nothing has been printed.

## 1. The peg and socket joint

`reach` is the distance from the end face of the track to the middle of the round head or hole.

| Source | Peg head | Peg neck | Peg reach | Socket | Slot | Socket reach | Kind |
|---|---|---|---|---|---|---|---|
| [woodenrailway.info](https://woodenrailway.info/track/brio-track-guide), BRIO | 11.5 | - | - ("neck length 7") | 15 to 17 | - | - ("throat length 5") | specialist fan site |
| [deine-holzeisenbahn.de](https://www.deine-holzeisenbahn.de/brio/schienen-weichen/), BRIO | - | - | total peg length 18 | - | - | - | specialist fan site |
| [torwanbukaj](https://github.com/torwanbukaj/ikea-brio-others-compatible-train-tracks-generator), BRIO | 12.5 | 6.1 | 12 | 12.8 | 6.3 | 12 | CAD |
| same, IKEA Lillabo | 12.5 | 6.1 | 11 | 12.8 | 6.3 | 11 | CAD, "original tracks measured" |
| [dotscad tracklib](https://github.com/dotscad/trains/blob/HEAD/tracklib.scad) | 12 | - | 12 | advises 0.6 to 1.6 more than the peg | 7.5 | 12 | CAD |
| [OpenSCAD-Brio](https://github.com/cj0ne5/OpenSCAD-Brio/blob/HEAD/parametric_tracks.scad) | 11.5 | 6.5 | 11.25 | 13 | 7.3 | 11 | CAD |
| [brio-track-geometry](https://github.com/pavelsvitek/brio-track-geometry) | 12.7 | 7.144 | - | - | - | - | unsourced |

**Conflicts.** The socket is 12.8 in one design and 15 to 17 on the fan site. The two can both be right: a socket of 15 whose middle is 12 from
the end leaves a throat of 4.5, close to the published 5, and a peg of 11.5 that is 12 from the end has a neck of 6.3, close to the published 7.
Real wooden joints are therefore probably much looser than the printed ones.

**Play.** woodenrailway.info: a joint can stretch 2 to 3 and bend a few degrees. deine-holzeisenbahn.de: 1 to 2 per peg. brio-track-geometry
gives 3.0 along, 2.5 sideways and 2.5 degrees as the normal case; its basis is not stated.

**Calculation used by the app (derived).** Peg `d, n, r` in socket `D, S, R`:

- the neck passes the slot with `(S - n) / 2` on each side;
- the faces close when `|r - R| <= (D - d) / 2`, otherwise a gap remains;
- the pieces can be pulled apart by `r - R + sqrt(D^2 - S^2) / 2 - sqrt(d^2 - S^2) / 2` before the head catches; below 0 the head does not go in;
- the joint holds at all only if `d > S`.

With d 11.5, D 15, S 7.6 and equal reach this gives 2.2, inside the published 2 to 3. That supports the formula, not the sizes.

**Defaults chosen (this app's decision).** Peg 11.5 / 6.0 / 11.6: by the formula it goes into every documented socket. Socket 14 / 7.6 / 11.6: it
takes every documented peg. Together they can be pulled 1.6 apart, which is inside the published play. The one measurement that matters most is on the owner's own track, and the test piece exists for that.

## 2. Pieces that exist

From woodenrailway.info unless noted. Radii are inner edges there; centreline = inner + 20.

| Piece | Size |
|---|---|
| Straights A2, A3, A1, A, D | 54, 72 (rare), 108, 144, 216 |
| B and C variants | same lengths with two pegs or two sockets |
| Curves E, E1 | centreline 202 and 110, 45 degrees |
| Curved switch L, M | straight 144, branch on E |
| Short curved switch O1, P1 | straight 108, branch on E1 |
| Parallel switch F1, G1 | 144 long, tracks 46 apart |
| Double straight K1 | 216, tracks 46 apart |
| Crossing H, H2 | 108 at 90 degrees; 144 at 45 degrees |
| Five-point switch Q | 144, outer 45 degrees |
| Ascending track N | 216 long, rises 64 (deine-holzeisenbahn.de: 214 and 65). **Shape not published.** |
| End stops R, S | 40 long, height not published |

The short switch is a known tight spot: with 108, radius 110 and 45 degrees the corner of the next piece on the branch reaches 1.9 into the
straight leg (derived). OpenSCAD-Brio turns its branch a little further for the same reason. This app cuts the corner free instead.

## 3. Ramps

Two equal arcs that rise `h` over a length `L` have the radius `(L^2 + h^2) / (4 h)`: 198 for 216 and 64, 426 for 324 and 64 (derived). The train
generator calculated that ordinary wagons touch the track at the foot of a ramp of 198.

## 4. Supports

- Level to level: 64 (woodenrailway.info, OpenSCAD-Brio), 63 (Brio-Pylon, 3d-track60), 62 (other brands, 3d-track60).
- Honza's own sketch of a bought pylon: track seat 62 above the floor, seat 40 wide, cheeks 5 high, base 55 x 29, top 22 deep. The 55 is drawn
  across the outside of the foot. The outer width at the top is not dimensioned; it scales to about 51 in the sketch.

## 5. Not found

Any official drawing; a caliper measurement of a BRIO peg neck, slot or socket reach; the ramp profile; road crossing and end stop sizes.
