# BRIO-compatible train dimensions

Researched 2026-12-29. Scope: locomotives, wagons, wheels, axles and couplers that must work with bought trains on bought track. All values in mm unless stated.

BRIO publishes no engineering dimensions that I could find. Everything below comes from hobbyist measurements, CAD, retailers, or my own derivation, and is labelled that way.

## 1. Read this first: height datums

Sources mix three zero levels. Convert before comparing.

| Datum | Meaning | Height relative to track top |
|---|---|---|
| **TT** | track top surface (the wood between the grooves) | 0 |
| **GF** | groove floor, where the wheel tread runs. dshr calls this the "railhead" | -3 |
| **FL** | floor/table under a 12 thick track | -12 |

`height above GF = height above TT + 3`. Retailer product heights are measured from the wheel bottom, so they are GF heights.

Recommended CAD origin: z = 0 at TT, wheel bottom at z = -3.

**Source types:** `MEAS` own measurement stated by the author; `CAD` value in a design file (works for the author, not necessarily measured from BRIO); `RETAIL` product listing; `UNSOURCED` published without a basis; `PHOTO` scaled by me from a photo; `DERIVED` calculated by me; `SNIPPET` seen only in a search result because the page blocked access.

## 2. Recommended values

| Quantity | Nominal | Range | Confidence |
|---|---|---|---|
| Track width / thickness | 40 / 12 | 40-41.2 / 11-12.7 | high |
| Groove width | 6.0 (design wheels for 5.2) | 5.2-6.75 | high for the range |
| Groove depth | 3.0 | 2.9-3.2 | high |
| Groove centre spacing | 25.5 | 24.5-26.2 | medium |
| Large / small curve, centreline radius | 202 / 110 | 200-203 / 107.5-110 | high / medium |
| Straights | 54, 108, 144, 216 (72 rare) | - | high |
| Wheel diameter | 20.4 | 19.4-24 | high |
| Wheel tread width | 3.5 | 3.0-4.0 | medium |
| Wheel thickness including hub | 5.0 | 4-6 | medium |
| Wheel gauge, centre to centre | 25.5 | 25-26 | medium |
| Back-to-back, tread faces | 22.0 (DERIVED) | 21-23 | medium |
| Body width between wheels | 20.0 | 19-20.6 | medium |
| Flange | none | - | high |
| Axle diameter, metal | 3.0 for DIY; BRIO's own is 2.0 | 2.0-3.2 | high |
| Axle diameter, wood | 3.2 (1/8 in) | 3.2-6 | medium |
| Axle centre above TT / GF | 7.2 / 10.2 (DERIVED from diameter) | 6.5-9 / 9.5-12 | high |
| Underbody clearance above TT | 2.5 | at least 2.0 | medium |
| Magnet diameter x thickness | 10 x 3 | 6-12.7 x 2-5 | medium |
| **Magnet centre above TT / GF** | **10 / 13** | 9-13 / 12-16 | **medium-low** |
| Coupler protrusion past the body | 10 | 6-12 | low |
| Body width, wagon / loco | 34 / 36 | 30-40 | high |
| Overall height above GF | 49 | 35-50 | high |
| Hard height limit above TT | 46 | 39 for low tunnels | medium |
| Wagon length, short / long | 70-80 / 124 | 65-151 | high |
| Loco length | 91 | 80-130 | high |
| Wheelbase, two rigid axles | 40 | 30-51 | medium |

## 3. Track interface

### 3.1 Width and thickness

| Source | Width | Thickness | Type |
|---|---|---|---|
| [woodenrailway.info track guide](https://woodenrailway.info/track/brio-track-guide) | 40 | 12 | UNSOURCED, specialist fan site, detailed |
| [Wikipedia](https://en.wikipedia.org/wiki/Wooden_toy_train) | 40 | 12 | UNSOURCED |
| [torwanbukaj generator](https://github.com/torwanbukaj/ikea-brio-others-compatible-train-tracks-generator/blob/HEAD/src/train_tracks_generator.scad) | 40 | 12 | CAD |
| [OpenSCAD-Brio (srepmub/MobyDisk)](https://github.com/cj0ne5/OpenSCAD-Brio/blob/HEAD/parametric_tracks.scad) | 40.7 | 12.4 | CAD |
| [dotscad tracklib](https://github.com/dotscad/trains/blob/HEAD/tracklib.scad) | 40 | 12 | CAD |
| [wTrak](https://wtrak.org/cncDimDetails.htm) | 41.2 (1.624 in) | about 12.7 (half-inch stock) | CAD, US track |
| [deine-holzeisenbahn.de](https://www.deine-holzeisenbahn.de/brio/schienen-weichen/) | 40 | 12; [some discount track 11](https://www.deine-holzeisenbahn.de/kompatibilitaet/) | UNSOURCED |

### 3.2 Grooves

| Source | Width | Depth | Centre spacing | Type |
|---|---|---|---|---|
| [ibash/brio-train README](https://github.com/ibash/brio-train) | 5.2 (5.23 calculated) | 2.92-2.97 | **25.53** (outer edges 30.7-30.8, inner 20.3) | **MEAS**, caliper; track brand not stated |
| [s-light/woodtrain-locomotive](https://github.com/s-light/woodtrain-locomotive), BRIO | 5.5 | - | **24.5** (inner 19, outer 30) | table by brand, probably MEAS, method not stated |
| same, Eichhorn | 6 | - | **26** (20 / 32) | as above |
| woodenrailway.info | 6 | 3 | 26 (20 between grooves) | UNSOURCED |
| Wikipedia | 6 | 3 | 26 | UNSOURCED |
| torwanbukaj | 6.75 top, 4.75 bottom | 2.9 | 25.7 | CAD |
| OpenSCAD-Brio | 6.2 | 3 | 26.2 (20 + 6.2) | CAD |
| dotscad tracklib | 5.7 | 3 (12 - 9) | 24.95 (19.25 + 5.7) | CAD |
| [Teknosofen/BrioTrain](https://github.com/Teknosofen/BrioTrain/blob/HEAD/docs/design-description.md) | 6 | 3 | 26 | stated as an assumption |
| wTrak | - | - | 25.4 | CAD, US track |
| [brio-track-geometry](https://github.com/pavelsvitek/brio-track-geometry) | 6.35 | - | 25.4 | UNSOURCED |
| deine-holzeisenbahn.de | 5.5 | 3.0 | 25 | UNSOURCED |

**Conflicts.** Centre spacing runs from 24.5 to 26.2. The popular "20 + 6 = 26" is not what the one clearly documented caliper measurement gives. Groove walls taper or are bevelled, so "width" depends on where it is measured, which explains part of the spread. deine-holzeisenbahn.de also gives a Hape groove *depth* of 5.5; that equals its own BRIO groove *width* and is almost certainly a mix-up.

**Design consequence (DERIVED).** At a gauge of 25.5 a wheel is off-centre by 0.5 in a 24.5 track and by 0.25 in a 26 track. A 3.5 tread leaves 0.5 per side in a 5.5/24.5 groove on straights and 1.0 per side in a 6/26 groove. A 5.0 tread does not work: ibash found only 0.1 per side in a 5.2 groove and reduced it to 3.9.

### 3.3 Curves

| Piece | Inner radius | Centreline | Outer radius | Angle |
|---|---|---|---|---|
| Large (E) | 182 | **202** | 222 | 45 deg, 8 per circle |
| Small (E1) | 90 | **110** | 130 | 45 deg, 8 per circle |

- woodenrailway.info: E "just over 182" inner and "just over 222" outer; E1 radius 90. It says T-track curves are 2 tighter.
- [cscott/3d-track60](https://github.com/cscott/3d-track60): centreline 202 and 110 (CAD).
- brio-track-geometry: centreline 203 and 110 (UNSOURCED).
- dotscad: 180 and 87.5 (CAD, inner radii).
- OpenSCAD-Brio: 189 and 94.5 (CAD, outlier).

**Trap:** many pages print "radius 182" or "90" without saying it is the inner edge. brianherbert's README calls 182 "the tightest BRIO curve", which is wrong: E1 is tighter.

### 3.4 Straights (useful "nice" multiples for UI hints)

- **54** (A2), **108** (A1), **144** (A), **216** (D): woodenrailway.info, trackplanner.io, deine-holzeisenbahn.de and brio-track-geometry all agree. High confidence.
- **72** (A3): real but rare; appeared in 2000, limited distribution (woodenrailway.info). deine-holzeisenbahn.de calls A3 36, which conflicts; I trust the specialist guide.
- Common divisor is 18: 54 = 3x, 72 = 4x, 108 = 6x, 144 = 8x, 216 = 12x (DERIVED).
- Double track centre spacing **46**. Ascending track N: length 216, rise **64**.

These are *track* multiples. I found no evidence that BRIO trains follow them. Hints for trains should be about fit (gauge, axle height, magnet height, wheelbase, clearance), not about 54/108/144 lengths.

## 4. Wheels and axles

### 4.1 Wheel diameter

| Source | Value | Type |
|---|---|---|
| [dotscad wheel.scad](https://github.com/dotscad/trains/blob/HEAD/parts-wooden/wheel.scad) | **BRIO 20.4**; Thomas 19.4; Imaginarium 20; BigJigs 21.8; Thomas Early Engineers 24 | **MEAS**, listed by brand |
| [dshr Big Boy](https://blog.dshr.org/2022/12/brio-compatible-big-boy-model.html) | 20 ("Brio wheels are all the same size") | MEAS |
| BRIO loco 33595 [photo](https://www.coolshop.co.uk/product/brio-battery-powered-engine-33595/AK457U/) | 20.5 front, 21.2 rear with tyre | PHOTO |
| s-light | about 20 | probably MEAS |
| JanHouwers [wheel STL](https://github.com/JanHouwers/Brio-Train/tree/HEAD/stl) | 20.8 crowned / 20.0 driven | CAD |
| ibash archived wheel | 19 | CAD; its README says "guesses" |
| brianherbert README | "Brio's are 22-24" | UNSOURCED, contradicts the above |
| [Papa's Wooden Toys](https://papaswoodentoys.com/build-your-own-wooden-train-cars/) | 25 | UNSOURCED, low trust |

Larger wheels (24-26) do run on the track; motorised builds use them to lift the motor. s-light prefers 24 or more to cross track joints better.

### 4.2 Width, hub, flange

- **MEAS (dotscad):** BRIO wheel thickness "3 - 5", which I read as 3 at the rim and 5 at the hub. Imaginarium 2.8-5, BigJigs 3.2-6.
- **CAD that is reported to run:** ibash 3.9 tread. Other CAD: JanHouwers 5.0 crowned with a small contact area, Teknosofen 3.0, brianherbert 4.0.
- **Recommended:** 3.5 tread, 0.5-1.0 edge round or chamfer, 5.0 at the hub. Chamfering is as useful as narrowing on curves; JanHouwers advises a 2 chamfer if it binds.
- **No flange.** The groove guides the wheel on both sides. Every CAD wheel read here is a plain disc and so are the wheels in the BRIO photos. Do not model a railway flange.
- dshr: real BRIO wheels have bosses both inboard and outboard. The inboard boss limits side play; his plain discs had more play and coped better with curves.

### 4.3 Gauge and back-to-back

- Gauge should follow groove spacing: **25.5**.
- dotscad (MEAS): "axle width" is 15 on Thomas (which therefore needs collars) and **20 on everyone else**. I read this as the space between the wheels, so the undercarriage is about 20 wide. JanHouwers states 21 between wheels.
- DERIVED: 25.5 - 3.5 = **22.0** between tread faces, leaving about 1 per side for an inboard boss against a 20 wide undercarriage.
- Cross-check (DERIVED): 20 + 2 x 5 hub thickness = 30, plus play, is consistent with BRIO's 32 long axle.
- Conflict: Papa's Wooden Toys says 32-34 "inner" spacing. That is impossible on a track whose grooves end at about 31-32. Ignore it.

### 4.4 Axle diameter

| Source | Value | Type |
|---|---|---|
| [woodenrailway.info, single-axle assembly](https://woodenrailway.info/blog/disassembly/the-single-axle-assembly) | BRIO: **2 diameter x 32 long**, press-on end caps that snap into the wheel hubs | MEAS, from a dismantled part |
| dshr | 3.1 steel rod; 1.5 on small trucks | MEAS of own build |
| JanHouwers | 3 x 32 steel rod | CAD/BOM |
| be1ieve/toytrain | 2 x 30 rod | BOM |
| dotscad | 2.25 (3/32 in tube) | CAD |
| ibash | M3 screw, 3.4 bore | CAD, printed |
| [freedblog wooden cars](https://freedblog.blogspot.com/2012/09/homemade-wooden-train-cars.html) | 3.2 wood dowel (1/8 in) in a 4.0-4.8 hole, 30.2 long | MEAS of own build |
| Papa's | 6 wood dowel | UNSOURCED |

[wTrak](https://wtrak.org/locomotive.htm) child-tested a 1/8 in birch axle: it snapped within a minute and left a sharp point. Prefer steel.

Clearances from printed builds: 3.4 bore for a free-spinning M3 or 3.0 rod (ibash); 0.1-0.2 clearance under the rod (JanHouwers).

### 4.5 Axle height

`axle above TT = wheel_d / 2 - groove_depth` (used by ibash and brianherbert). With 20.4 and 3.0: **7.2 above TT, 10.2 above GF**.

dshr (MEAS on a genuine BRIO model): underside 5.5 above the "railhead" (GF), leaving 4.5 to the axle centre, so the axle is 10.0 above GF. This agrees. Converted, the underside is **2.5 above TT**.

Make axle height a dependent parameter, never a free one.

## 5. Couplers

### 5.1 Magnet centre height: the weakest critical number

| Source | As stated | Above TT | Above GF | Type |
|---|---|---|---|---|
| BRIO loco 33595 photo | - | **9.7-11** | **12.7-14** | PHOTO, method below |
| [brianherbert box-cab](https://github.com/brianherbert/3d-models/tree/HEAD/brio-battery-box-cab-locomotive) `mag_z = 10` | "above track top" | **10** | 13 | CAD, printed; not stated as measured |
| [JanHouwers](https://github.com/JanHouwers/Brio-Train/blob/HEAD/docs/assembly.md) | "design assumes 13 mm above track top" and tells you to measure "above the rail surface" | 13 | 16 | stated as an assumption |
| JanHouwers chassis STL | magnet pocket 8.0 above the apparent axle bores | about 15 | about 18 | DERIVED from CAD; disagrees with its own document |
| Papa's Wooden Toys | "16 mm above the track surface (Brio standard)" | 16 | 19 | UNSOURCED, page is internally inconsistent |
| [Traination](https://github.com/cozyprintedlamps-bit/Traination) | 7 above the chassis underside | about 9.5 if the underside is at 2.5 | about 12.5 | CAD; marked "measure BRIO height" |

**Photo method.** The coolshop side view of 33595 has a published size of 91 x 49. Length gives 2.77 px/mm and height 2.80 px/mm, so the view is close to orthographic. At 2.78 px/mm the front wheel is 20.5, matching the 20.4 caliper value. The coupler swivels and is tilted in the photo: the collar centre is 12.7 above GF and the nail tip 14.0. Expected error about +/-1.

**Possible explanation (hypothesis).** 13 above GF equals 10 above TT. JanHouwers' "13 above track top" and Papa's "16" could be the same coupler with the datum shifted by one or two groove depths. Not proven.

**Recommendation:** 10 above TT (13 above GF), adjustable 9-13. BRIO's domed contact tolerates misalignment: dshr mounted his couplers lower than standard and "they still work just fine". **Measure one real wagon before finalising.** This is the most valuable single measurement the user can make.

### 5.2 Magnet size

| Source | Size | Type |
|---|---|---|
| dshr | 10 x 3 ring + round-head furniture nail | build, works with BRIO |
| JanHouwers | 10 x 3 neodymium disc, 10.4 pocket | CAD/BOM |
| brianherbert | two 6 x 2 stacked, behind 0.8 of plastic | CAD |
| dotscad collar | sized for a Cherry Tree Toys ceramic magnet: collar radius 6.25 before a 5 % shrink allowance (about 12.5 diameter), 5.5 deep | CAD from real parts |
| BRIO 33595 collar outside diameter | about 12.8 | PHOTO |
| Traination | default 8 x 3; offers 6, 8 and 10 x 2 or 3 | CAD, untested |
| MakerWorld, Printables, Cults3D listings | 10 x 3.5; 10 x 4.5; ring 10/4 x 5; 8 x 5 | SNIPPET |

I found **no direct measurement of a bare BRIO magnet**.

### 5.3 Construction, movement, polarity

- **Fixed:** [US 3850310](https://patents.google.com/patent/US3850310A/en) describes a disc magnet with a centre hole, held by a nail with a convex, magnetically conducting head that covers the magnet. The domed heads roll on each other in curves. No dimensions given.
- **Floating:** [US 6352463](https://patents.google.com/patent/US6352463B2/en) describes a magnet moving freely in a sealed cavity so that it turns to attract from either end. It also mentions older transverse-shaft rotating magnets with arms that break. I did not verify which current products use this.
- **Swivelling:** the 33595 photo shows a rear coupler on a short stem, visibly tilted.
- **Polarity convention:** front and rear couplers have *opposite* outward poles (stated as normal practice in US 6352463), so a fixed-magnet vehicle couples in one direction only. I found **no reliable source for which pole faces forward**. Traination uses north at the front, untested.
- **Safe procedure (brianherbert):** let a magnet snap onto the *front* coupler of a real wagon and mark the touching face; that face points outward at your *rear*. Repeat with the wagon's rear coupler for your front.
- **App suggestion:** offer a "free magnet" capsule (a sphere or a loose diametric cylinder) to avoid polarity errors. This is an idea, not a tested design. Check the patent status before any commercial use.
- **Hook and eye:** used in the 1950s-60s; magnetic couplers were optional by 1964 and the fixed type was patented in 1974 ([oldwoodtoys.com](https://oldwoodtoys.com/brio.htm)). **No dimensions found.** Any hook will be the app's own design, not BRIO-compatible.

### 5.4 Protrusion

- BRIO 33595: about 10 from body end to nail tip (PHOTO).
- freedblog: the undercarriage is 1/4 in shorter than the car, so magnets are recessed about 3 per end under the body. The magnet and nail "MUST stick out far enough" to stay connected in turns.
- brianherbert 5.8, Traination 12 (CAD).

## 6. Bodies

| Product | L x W x H | Source type |
|---|---|---|
| Loco 33595 | 91 x 36 x 49 | RETAIL, [coolshop](https://www.coolshop.co.uk/product/brio-battery-powered-engine-33595/AK457U/), page read |
| Lumber wagon 33696 | 123 x 34 x 50 | RETAIL, [Rails of Sheffield](https://railsofsheffield.com/products/brio-33696-brio-world-lumber-loading-wagon), page read |
| Tanker 33472 | 124 x 34 x 49 | RETAIL, [toptoyusa](https://toptoyusa.com/product/brio-33472-safari-world-tanker-wagon/), page read |
| Crane wagon 33698 | 151 x 34 x 50 | RETAIL, SNIPPET |
| Bell wagon 33749 | 80 x 35 x 50 | RETAIL, SNIPPET |
| Cow and wagon 33406 | 86 x 34 x 46 | RETAIL, SNIPPET; one shop calls this the box size |
| Travel Train 33505, 3 vehicles | 289 x 37 x 50 | RETAIL, SNIPPET; about 96 each (DERIVED) |

Retail lengths probably include couplers; no page says so. Listings conflict (33595 also appears as 80 x 30).

**Typical home-made or compatible wagon:** Thomas cars about 76 long with a 15.9 square undercarriage and a 25.4 square top (freedblog, MEAS, approximate).

**Loco 33595 proportions (PHOTO, +/-1):** wheelbase 51, front overhang 18, rear body overhang 11, underside 7.7 above GF, chassis deck top 22.6 above GF.

**Compatible locos (CAD):** ibash wheelbase 32, length 69.9; Teknosofen 38 and 95; brianherbert 45 and 105; JanHouwers 46 (apparent bores) and 130.

## 7. Clearances

| Item | Value | Source |
|---|---|---|
| Level-to-level rise | 64 | woodenrailway.info; `BRIDGE_HEIGHT = 64` in OpenSCAD-Brio; 63 in [Brio-Pylon](https://github.com/bickerdyke/Brio-Pylon) and 3d-track60, which notes other brands use 62 |
| Clear height under a bridge, above TT | **52** = 64 - 12 | DERIVED, assumes nothing hangs below the upper track |
| Bridge pillar clearance | 60, "same as original Brio" | SNIPPET (MakerWorld). If measured from the floor, 48 above TT |
| Passage height of most BRIO buildings | about 50 | UNSOURCED, deine-holzeisenbahn.de, datum not stated |
| IKEA Lillabo tunnel | about 42 | same |
| Compatible 3D-printed tunnel | 51 inside | SNIPPET (Etsy) |
| Tunnel arch in OpenSCAD-Brio | radius 28.5, height 65 | CAD |

BRIO's own locos are 49 high above GF, so 46 above TT. That is the best practical ceiling: **46 above TT is safe wherever BRIO battery locos go; 39 above TT (42 - 3) suits IKEA tunnels.** The IKEA figure assumes the 42 is measured from TT and subtracts a margin of 3. A customer review (SNIPPET) says one BRIO curved bridge is 5-10 too low for a train, so exceptions exist.

**Width.** No BRIO tunnel width found. Parallel track is 46 apart, so two vehicles pass on straights only if each is narrower than 46. Keep bodies at 36 or less, 40 at most.

## 8. Curve geometry (DERIVED)

Symbols: `L` wheelbase, `R` centreline radius, `G` groove width, `w` tread width, `r` wheel radius, `d` groove depth, `g` groove spacing.

**Step 1, wheel length inside the groove.** At track-top level a wheel occupies a chord of half-length

    c = sqrt(r^2 - (r - d)^2) = sqrt(10.2^2 - 7.2^2) = 7.2

**Step 2, yaw.** On a rigid two-axle vehicle each axle is turned from the local track direction by

    theta = asin(L / (2 R'))     with R' = R - g/2 for the tighter inner groove

**Step 3, fit.** The yawed wheel must fit across the groove:

    w cos(theta) + 2 c sin(theta) <= G
    L_max ~ 2 R' (G - w) / (2 c)

**Example:** small curve, R' = 110 - 13 = 97, G = 6, w = 3.5 gives L_max = 2 x 97 x 2.5 / 14.4 = **33.6**. Large curve, R' = 189, gives **65**.

Numerical solution, `rigid` (wheels fixed sideways, gauge 25.5) to `free` (each wheel slides on its axle):

| Track (spacing / width) | Tread | L_max small curve | L_max large curve |
|---|---|---|---|
| 26 / 6.0 | 3.0 | 33-41 | 62-80 |
| 26 / 6.0 | 3.5 | 27-34 | 50-67 |
| 26 / 6.0 | 4.0 | 20-28 | 39-53 |
| 25.53 / 5.23 (ibash) | 3.0 | 29-31 | 55-59 |
| 25.53 / 5.23 (ibash) | 3.5 | 23-24 | 43-46 |
| 24.5 / 5.5 (s-light) | 3.5 | 17-28 | 31-53 |

**The model is stricter than reality.** It assumes sharp vertical walls and square wheel edges. BRIO's own 33595 has a wheelbase of about 51 (PHOTO), which strictly fails on the small curve. Groove bevels, rounded wheels and wheel tilt provide the difference. ibash's loco (wheelbase 32, 3.9 tread, 24.4 wheels) fails strictly by 0.52 but "runs well on curves"; which curve is not stated. dshr's four-axle rigid test piece also got round, thanks to sideways play.

**Suggested hint levels:**

| Wheelbase | Hint |
|---|---|
| up to 34 | fits small curves on nominal 6.0 track, even in the strict model |
| 34-51 | in the range BRIO itself uses; keep tread at 3.5 or less, round the edges, allow 0.5-1 side play |
| 51-65 | large curves only |
| above 65 | use pivoting bogies |

Wagons of 124 with fixed axles near the ends would exceed this. I did not find the wheelbase or bogie layout of long BRIO wagons.

**Overhang.** For half-length `T/2` and half-width `W/2`, with `y = sqrt(R^2 - (L/2)^2)`:

    inner sweep   = R - (y - W/2)
    outer sweep   = sqrt((y + W/2)^2 + (T/2)^2) - R
    coupler shift = sqrt(y^2 + (T/2)^2) - R

| L / T / W | R | Inner | Outer | Coupler shift |
|---|---|---|---|---|
| 40 / 90 / 36 | 110 | 19.8 | 24.0 | 7.2 |
| 51 / 91 / 36 | 110 | 21.0 | 23.0 | 6.2 |
| 60 / 120 / 34 | 110 | 21.2 | 26.7 | 11.7 |
| 60 / 120 / 34 | 202 | 19.2 | 22.9 | 6.6 |

BRIO's 33595 proportions give about 6 of coupler shift on the small curve. Treat **7-8 as a comfortable limit** for coupler shift (DERIVED).

**Ramp crest.** Two equal arcs rising 64 over 216 have a radius of about 198. A wheelbase of 45 then needs 1.3 of underbody clearance, 51 needs 1.7, 80 needs 4.1. The 2.5 nominal is enough up to a wheelbase of about 60.

## 9. Toy safety

Not legal advice. Home-made toys are not certified by following this.

- **Small parts cylinder:** 31.7 diameter, sloped floor 25.4 to 57.1 deep ([EN 71-1:2011+A3](https://law.resource.org/pub/eu/toys/en.71.1.2014.html), 8.2). [16 CFR 1501.4](https://www.law.cornell.edu/cfr/text/16/1501.4) uses the same kind of cylinder.
- **Magnets (EN 71-1, 4.23.2):** a loose magnet, or one released in the abuse tests, must have a flux index below **50 kG^2mm^2** (0.5 T^2mm^2) *or* not fit in the cylinder. **Wooden toys are soaked first**, because glue and holes in wood fail when wet.
- **USA:** [16 CFR 1262.3](https://www.law.cornell.edu/cfr/text/16/1262.3) has the same 50 limit. Children's toys fall under ASTM F963 through 16 CFR 1250 instead. I did not read ASTM F963 itself; it is paywalled.
- **Flux index** = (maximum surface flux density in kG)^2 x pole area in mm^2 (EN 71-1, 8.35.4).
- A blog mentions a 2026 revision of EN 71-1. Not verified; check the current edition.

Estimated flux index (DERIVED from the on-axis field of a disc, B = Br/2 x t / sqrt(t^2 + r^2); Br 12 kG for N35 and 3.9 kG for good ferrite are my assumptions; edge fields are higher, so real results are worse):

| Magnet | Index | Over the limit by |
|---|---|---|
| 3 x 3 N35 | 204 | 4x |
| 6 x 2 N35 | 313 | 6x |
| 8 x 3 N35 | 651 | 13x |
| 10 x 3 N35 | 748 | 15x |
| 12.7 x 4.8 ferrite | 175 | 3.5x |

**What this means:** every practical neodymium coupler magnet is hazardous if it comes loose, and two swallowed magnets can perforate the bowel. Compliance has to come from **retention**, not from a weak magnet:

- Hold the magnet mechanically (printed-in capsule, or a screw/nail through a ring magnet). Do not rely on glue alone.
- A pocket opening smaller than the magnet is better than a press fit.
- Wheels (20.4) and hub caps also fit the cylinder, so loose wheels are small parts, which matters most for children under 3.
- The app should show a warning whenever a magnet is glued into an open pocket.

## 10. Hardware for DIY builds

| Part | Sizes | Seen in |
|---|---|---|
| Neodymium disc | 6x2, 6x3, 8x2, 8x3, **10x3** | brianherbert, Traination, JanHouwers |
| Ring magnet + round-head nail | **10x3 ring** + furniture nail | dshr |
| Ceramic magnet with hole, round-head nails | about 12.5 diameter | Cherry Tree Toys, via dotscad and freedblog |
| Steel rod | **3.0 x 32**, 3.1; 2.0 x 30-32 | JanHouwers, dshr, be1ieve, BRIO |
| Screw axle | M3 x 10 or x 12 + washer, 3.4 bore | ibash, JanHouwers |
| Self-tapping pilot for M3 in printed plastic | 2.8 (2.5 was too tight) | ibash |
| M3 clearance hole | 3.4 | ibash |
| Tyres (O-ring) | OD 24 x 2.5; 22 x 2 ID; 18 x 2 | ibash, brianherbert, JanHouwers |
| Plastic wheel set | 21 wheel, 4.7 hole, 28 x 3.8 rivet axle | statetrains.com, SNIPPET |
| Wood wheel | 22.2 x 5.6 (7/8 x 7/32 in) | Cherry Tree Toys, SNIPPET; **too thick for a 5.2-5.5 groove** |

Prefer an M3 shoulder screw or a plain rod to a fully threaded screw as an axle; ibash notes that threads wear the bore.

## 11. Conflicts and gaps

**Main conflicts**

1. Magnet height: 10, 13 or 16 "above the track". Photo evidence supports 10 above TT.
2. Groove spacing: 24.5 to 26.2.
3. Curve radius: 182/90 are inner-edge values, 202/110 are centreline.
4. BRIO wheel diameter: 20.4 measured, against an unsupported "22-24".
5. Strict curve maths says about 34 maximum wheelbase on small curves, but a real BRIO loco has about 51.

**Not found**

- Any official BRIO drawing, tolerance or coupler specification.
- A caliper measurement of BRIO magnet height, bare magnet size, or protrusion.
- Which pole faces forward.
- Hook-and-eye dimensions.
- BRIO tunnel opening width and height.
- Wheelbase of BRIO wagons, and whether long wagons use bogies.
- Printables, MakerWorld, Thingiverse, MyMiniFactory, Etsy and Ravensburger pages refused automated access, so their models were not checked.

**Measure on a real wagon (10 minutes with calipers)**, most important first: magnet centre height, coupler protrusion, magnet or nail-head diameter, wheelbase, distance between wheels, tread width; then groove spacing and width on the track.

## 12. Machine-readable values

`z` values use datum TT (track top = 0). `null` means unknown.

```json
{
  "schema": "brio-dimensions/1",
  "units": "mm",
  "datum": "track_top",
  "track": {
    "width": {"nominal": 40, "min": 40, "max": 41.2, "confidence": "high"},
    "thickness": {"nominal": 12, "min": 11, "max": 12.7, "confidence": "high"},
    "groove_width": {"nominal": 6.0, "min": 5.2, "max": 6.75, "confidence": "high"},
    "groove_depth": {"nominal": 3.0, "min": 2.9, "max": 3.2, "confidence": "high"},
    "groove_spacing": {"nominal": 25.5, "min": 24.5, "max": 26.2, "confidence": "medium"},
    "curve_large_centre_radius": {"nominal": 202, "min": 200, "max": 203, "confidence": "high"},
    "curve_small_centre_radius": {"nominal": 110, "min": 107.5, "max": 110, "confidence": "medium"},
    "curve_angle_deg": {"nominal": 45, "min": 45, "max": 45, "confidence": "high"},
    "straight_lengths": {"values": [54, 108, 144, 216], "rare": [72], "confidence": "high"},
    "double_track_spacing": {"nominal": 46, "min": 46, "max": 46, "confidence": "high"},
    "level_rise": {"nominal": 64, "min": 62, "max": 64, "confidence": "high"}
  },
  "wheel": {
    "diameter": {"nominal": 20.4, "min": 19.4, "max": 24, "confidence": "high"},
    "tread_width": {"nominal": 3.5, "min": 3.0, "max": 4.0, "confidence": "medium"},
    "hub_thickness": {"nominal": 5.0, "min": 4.0, "max": 6.0, "confidence": "medium"},
    "edge_round": {"nominal": 0.8, "min": 0.5, "max": 2.0, "confidence": "low"},
    "gauge": {"nominal": 25.5, "min": 25.0, "max": 26.0, "confidence": "medium"},
    "back_to_back": {"nominal": 22.0, "min": 21.0, "max": 23.0, "confidence": "medium", "derived": true},
    "flange": {"value": false, "confidence": "high"}
  },
  "axle": {
    "diameter_metal": {"nominal": 3.0, "min": 2.0, "max": 3.2, "confidence": "high"},
    "diameter_brio_original": {"nominal": 2.0, "min": 2.0, "max": 2.0, "confidence": "high"},
    "diameter_wood": {"nominal": 3.2, "min": 3.2, "max": 6.0, "confidence": "medium"},
    "length": {"nominal": 32, "min": 30, "max": 32, "confidence": "high"},
    "running_bore_for_3mm": {"nominal": 3.4, "min": 3.2, "max": 3.5, "confidence": "medium"},
    "centre_z": {"nominal": 7.2, "min": 6.5, "max": 9.0, "confidence": "high", "derived": true, "formula": "wheel.diameter/2 - track.groove_depth"}
  },
  "coupler": {
    "magnet_diameter": {"nominal": 10, "min": 6, "max": 12.7, "confidence": "medium"},
    "magnet_thickness": {"nominal": 3, "min": 2, "max": 5, "confidence": "medium"},
    "magnet_centre_z": {"nominal": 10, "min": 9, "max": 13, "confidence": "medium-low"},
    "magnet_centre_above_groove_floor": {"nominal": 13, "min": 12, "max": 16, "confidence": "medium-low"},
    "protrusion": {"nominal": 10, "min": 6, "max": 12, "confidence": "low"},
    "polarity_front_rear_opposite": {"value": true, "confidence": "high"},
    "front_outward_pole": {"value": null, "confidence": "none"},
    "max_lateral_shift_on_curve": {"nominal": 7, "min": 0, "max": 8, "confidence": "low", "derived": true}
  },
  "body": {
    "undercarriage_width": {"nominal": 20, "min": 19, "max": 20.6, "confidence": "medium"},
    "width_wagon": {"nominal": 34, "min": 30, "max": 40, "confidence": "high"},
    "width_loco": {"nominal": 36, "min": 30, "max": 40, "confidence": "high"},
    "underside_z": {"nominal": 2.5, "min": 2.0, "max": 5.0, "confidence": "medium"},
    "top_z": {"nominal": 46, "min": 32, "max": 47, "confidence": "high"},
    "top_z_ikea_tunnel": {"nominal": 39, "min": 32, "max": 42, "confidence": "low"},
    "length_wagon_short": {"nominal": 76, "min": 65, "max": 90, "confidence": "medium"},
    "length_wagon_long": {"nominal": 124, "min": 120, "max": 151, "confidence": "high"},
    "length_loco": {"nominal": 91, "min": 80, "max": 130, "confidence": "high"},
    "wheelbase": {"nominal": 40, "min": 30, "max": 51, "confidence": "medium"},
    "wheelbase_strict_small_curve": {"nominal": 34, "min": 23, "max": 41, "confidence": "medium", "derived": true},
    "wheelbase_strict_large_curve": {"nominal": 65, "min": 43, "max": 80, "confidence": "medium", "derived": true}
  },
  "clearance": {
    "bridge_z": {"nominal": 52, "min": 48, "max": 52, "confidence": "medium", "derived": true}
  },
  "safety": {
    "small_parts_cylinder": {"diameter": 31.7, "depth_min": 25.4, "depth_max": 57.1},
    "flux_index_limit_kG2mm2": 50
  }
}
```
