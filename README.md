# Snake-VR

**Serpent Arena**: snakes with arms that walk on their hands (Gorilla Tag-style locomotion) through an endless yellow office maze. Eat orbs to grow bigger and longer, rake rivals with your claws, and leave skeletons behind. Plays in a desktop or phone browser and in a VR headset through WebXR.

- `index.html` is the game. Open it in a browser; nothing to install.
- `snake-player.html` is the model viewer for the snake player on its own (skins, tail physics, GLB export).

Both pages are single files that load three.js r160 from a CDN, so they need an internet connection.

## Playing

| | Desktop | Phone | VR headset |
|---|---|---|---|
| Move | `W A S D` (the snake walks on its palms) | left stick | push off the floor and walls with your hands |
| Boost (burns length) | `Shift` | Boost | |
| Jump | `Space` | Jump | shove off with both hands |
| Claw | `E` or a quick click | Claw | swing a hand fast |
| Look | drag | drag | look around; right stick snap-turns |

- Every orb makes you bigger and your tail longer.
- Run your head into another snake's body and you die; make them run into yours.
- Claws: five rakes on the head or torso from a snake your own size kill. A smaller snake needs more rakes on a bigger one, a bigger snake fewer. Marks heal slowly.
- A dead snake loses its flesh and leaves a limp skeleton for ten seconds.
- Bots that are bigger than you will come for you.

For VR, serve the folder over HTTPS (GitHub Pages works: Settings, Pages, deploy from `main`) and open the page in the headset's browser, then press **Enter VR**.

Online play (seeing other people's snakes) works when the game runs as a Claude artifact, which provides the live room. From a plain web page or file the game is solo with bots.

## Building

The pages are built from the files in `src/`, concatenated in file-name order:

```bash
node build.mjs
```

`src/90_main.js` and `src/page.html` are the viewer; `src/95_game.js` and `src/game.html` are the game; everything else (snake shape, textures, skeleton, avatar rig and tail physics, world, hand locomotion) is shared. `sounds.json` holds the recorded sound effects as base64 MP3 (made from the clips in `sounds/` by `tools/mksounds.py`).

## What has and has not been tested

Everything was tested in a headless browser: scripted locomotion, a two-minute bot match, clawing to death, and two simulated players for the online sync. It has not been run on a real headset by its author, and the sounds were checked for decoding and playback errors, not listened to.

## Credits

- Hand locomotion is a JavaScript port of the open-source [GorillaLocomotion](https://github.com/Another-Axiom/GorillaLocomotion) `Player.cs` (MIT, copyright 2021 Another-Axiom); its licence is in `tools/GorillaLocomotion-LICENSE.txt`.
- [three.js](https://threejs.org) r160 (MIT), loaded from jsDelivr.
- Recorded sounds are CC0 from OpenGameArt: the fleshy hits, splats and slushes come from rubberduck's [25 CC0 mud sfx](https://opengameart.org/content/25-cc0-mud-sfx) and [40 CC0 water / splash / slime SFX](https://opengameart.org/content/40-cc0-water-splash-slime-sfx), the rest from the [RPG Sound Pack](https://opengameart.org/content/rpg-sound-pack). Everything else you hear is synthesised in the page.
- Models, textures and the map are generated in code.
