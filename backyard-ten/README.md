# Backyard ten

A walking game. Ten 10 m squares are laid out around where you stand, and a different character appears in each one as you walk into it.

Characters are drawn in 3D over the phone's camera and roam inside their own zone; point the camera around to find them. The grid is painted on the ground, which is assumed to be roughly level. In Chrome on an ARCore Android phone you put the grid down once and the phone's AR tracking (WebXR) holds it there. Other browsers fall back to GPS, compass and tilt, where the lines can slide.

- `index.html`: the game, map and location
- `ar.js`: camera, motion sensors and the ten 3D characters
- `three.min.js`: Three.js 0.158 (MIT licence)

All three files must sit in the same folder. Phones only share location, camera and motion with `https` sites, so host them with GitHub Pages:
Settings > Pages > Deploy from a branch > `main` / root.

GPS on a phone is usually accurate to about 3-10 m, so square edges are approximate. Play outdoors.
