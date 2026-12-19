# Motorcycle

Ride a Honda Monkey 125 (or a Grom) around a dirt lot, up a hill and over a ditch gap. 3D, in the browser, Three.js.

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
- `src/bikes.js`: specs and the procedural 3D models for the Monkey 125 and the Grom.
- `src/maps/shoreline.js`: the map. A dirt overflow lot on a dirt road, a 15 m hill at the north end with four trails, a drainage ditch with a lip and landing on the main trail, and dirt piles in the lot. Add a map by writing another module like it and listing it in `src/maps/index.js`.
- `src/world.js`: turns a map into terrain, grass, trees, poles, fence and colliders.
- `src/rider.js`, `src/fx.js`, `src/audio.js`: rider IK and crash ragdoll, dust and tyre tracks, synthesised engine sound.
- `vendor/three.min.js`: Three.js r187 with the Sky addon, bundled and minified (MIT, see `vendor/THREE-LICENSE`).

## Honest limitations

- The map is *inspired by* the dirt lots by Shoreline in Mountain View, not measured from them. For a closer match it needs real reference: photos, a sketch with distances, or elevation data.
- The bikes are built from code out of simple shapes. They read as a Monkey and a Grom, but a proper modelled bike (a `.glb` file) would look a lot better.
- Engine sound is synthesised, not recorded.
- Two rider "assists" are deliberate: the front brake backs off before you go over the bars unless you hold Shift (the real Monkey has ABS), and in a wheelie the rider covers the rear brake near the balance point so it doesn't loop out on a keyboard.
