# Roadrunner

A neon rhythm platformer in the browser, plus the Redline driving time trials.

- `index.html` is the main game.
- `classic.html` is Redline Zero and `og.html` is OG Redline.
- `egg/` is Don't Crack: a 3D house explorer where you play as an egg or a bagel, with a secret second map. It uses the bundled `three.min.js` (three.js r128, MIT).
- `audio/` holds the engine sounds (CryHam for Stunt Rally 3, recorded in Engine Simulator by Ange Yaghi, CC BY 4.0).

No build step. Open `index.html` in a browser, or deploy the folder as-is. On Netlify, the build command is empty and the publish directory is the repo root (see `netlify.toml`).
