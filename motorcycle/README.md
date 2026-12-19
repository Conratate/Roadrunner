# Motorcycle

Ride a Honda Monkey 125 (or a Grom) down Crittenden Hill and over a ditch gap, or around the Arastradero Preserve lot. 3D, in the browser, Three.js.

## Run it

It uses ES modules, so it has to be served over HTTP; opening `index.html` straight from disk won't work.

```bash
cd motorcycle && python3 -m http.server 8000
```

Then open http://localhost:8000. On Netlify it's served at `/motorcycle/` with no build step.

## Controls

| Key | Does |
| --- | --- |
| W / ↑ | Throttle |
| S / ↓ | Brake. Hold it at a standstill to walk the bike backwards |
| A D / ← → | Steer |
| Space | Lean back: wheelie, or nose up in the air |
| Shift | Lean forward: nose down, or a stoppie under braking |
| R / T | Reset to the last safe spot / back to the start |
| C | Camera: chase, far chase, helmet |
| Mouse | Drag to look around, wheel to zoom |
| M, U, Esc | Mute, mph/km/h, menu |

Gamepad: left stick steers, RT/LT gas and brake, right stick leans, Y resets. Phones get on-screen buttons.

## What's in it

- `src/physics.js`: the bike. Spring-damper suspension on each wheel, tyre grip limited by a friction circle (dirt grips better than dry grass), real torque curve and 5-speed gearbox, aero drag, rider weight shift. Runs at 240 Hz.
- `src/bikes.js`: specs, engine tunes and the 3D models for the Monkey 125 and the Grom. The bodywork is lofted (smooth surfaces through rounded cross-sections), the engine covers, lights and mufflers are lathed, and there are real details: finned cylinder, cables and brake hoses, chain and sprocket, drilled discs, tread pattern, pedals and side stand.
- Engine menu: **Stock** is the real bike. **Big bore** (about 14 hp) and **Full build** (about 19 hp) are the kind of big-bore kits owners fit to these engines; the figures are ballpark, not one kit's dyno sheet. The full-build Monkey power-wheelies in first.
- `src/maps/shoreline.js`: Crittenden Hill at Shoreline, Mountain View. An 18 m grassy ridge with the gravel trail straight down its crest to a take-off lip over a 2 m ditch, a gravel loop round the foot of the hill, a dirt road with orange construction fencing, and the big pale overflow lot with puddles. The bay is to the north.
- `src/maps/arastradero.js`: the Pearson-Arastradero Preserve lot in Palo Alto. A gravel lot between split-rail fences, concrete wheel stops you can ride over, parked cars, a golden hill with trails on the right, and oaks along the creek gully on the left.
- Add a map by writing another module like these and listing it in `src/maps/index.js`. A map gives its height function, colour palette and a layout (trees, fences, wheel stops, cars and so on).
- `src/world.js`: turns a map into terrain, grass, trees and bushes, fences, cars, buildings and colliders.
- `src/rider.js`, `src/fx.js`, `src/audio.js`: the rider (full-face helmet, jacket, gloves, boots; leans to fit each bike's bars) with IK and crash ragdoll, dust and tyre tracks, synthesised engine sound.
- `vendor/three.min.js`: Three.js r187 with the Sky addon, bundled and minified (MIT, see `vendor/THREE-LICENSE`).

## Honest limitations

- Both maps are built from one reference photo each, not surveyed. The hill height (18 m), the lot sizes and where the ditch gap sits are estimates. Elevation data or a few measured distances would tighten them up.
- The amphitheatre tents, office buildings and parked cars are generic stand-ins, not models of the real ones.
- The bikes are built in code, not modelled by an artist. They read as a Monkey and a Grom up close, but a professionally modelled `.glb` would still beat them. There are no Honda logos or badges on purpose.
- Engine sound is synthesised, not recorded.
- Two rider "assists" are deliberate: the front brake backs off before you go over the bars unless you hold Shift (the real Monkey has ABS), and in a wheelie the rider covers the rear brake near the balance point so it doesn't loop out on a keyboard.
