# Creekside

A couch co-op pixel puzzle-platformer for two players, where an otter and a red panda (with Bear the dog) work through twelve chapters of teamwork puzzles and help lost woodland friends get home. Inspired by [It Takes Two](https://www.ea.com/games/it-takes-two) and [PICO PARK](https://store.steampowered.com/app/1509960/PICO_PARK/).

**Play it:** https://kennedyjohnson.github.io/creekside/

[![Creekside gameplay: two players working through chapter 1](media/demo.gif)](https://kennedyjohnson.github.io/creekside/)

Full-quality video: [media/demo.mp4](media/demo.mp4)

## What it is
- Twelve chapters, from Creekside to Thunder Peak, each adding new mechanics: pressure plates, levers, crates, pulleys, lifts, color walls, fans, ice and more.
- The otter swims and slams through cracked rock; the red panda double-jumps and dashes. Bear follows whoever called him, holds down plates, digs and loves bones.
- Built from scratch for the browser on the [Emerald](https://github.com/vahan-gev/emeraldengine) WebGL engine, with procedural pixel art and chiptune music and sound synthesized live with the [Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API).
- Progress (unlocked chapters, best times) is saved in your browser.

## How to play
- **Two PS5 controllers:** plug them in and press a button on each. Controller 1 is the otter, controller 2 the red panda.
- **One keyboard:** otter on **WASD + Space**, red panda on **arrow keys + .** (period).
- **One player:** pick one player on the **Who's who?** screen, then **Tab** (keyboard) or **L3** (controller) switches characters.
- Click or press a key once to turn sound on; **M** mutes. **Options / Esc** pauses (volume, back to checkpoint, swap players).

| | Otter (controller 1 / keyboard) | Red panda (controller 2 / keyboard) |
|---|---|---|
| Move | left stick / WASD | left stick / ← → |
| Jump | ✕ / Space (swim up in water) | ✕ / ↑ (double jump) |
| Swipe | ○ / C | ○ / L |
| Special | R2 / G: Slam | R2 / K: Dash |
| Lever / button, send Bear ahead | □ / F | □ / . |
| Call Bear / tell him to stay | △ / E | △ / , |
| Pet Bear · cuddle · roll over | L1·R1 / Q | L1·R1 / / |
| Back to checkpoint | Share / R | Share |

Controller symbols (✕ ○ □ △) are Sony's marks, shown descriptively; this game is not affiliated with or endorsed by Sony or Nintendo.

## Sources and credits

- [Emerald](https://github.com/vahan-gev/emeraldengine) — the WebGL engine (`emeraldengine` npm package) the game runs on; the pixel art, levels and characters are this repo's own.
- [Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API) — every sound effect and chapter tune is synthesised at runtime in `src/audio.js`; no audio files ship.
- [Vite](https://vite.dev/) — dev server and build.

Similar games: [Unravel Two](https://www.ea.com/games/unravel/unravel-two) (two-player platforming), [Biped](https://store.steampowered.com/app/1071870/Biped/) (co-op puzzle platforming), [PICO PARK](https://store.steampowered.com/app/1509960/PICO_PARK/) (co-op puzzle rooms).

## Run it locally
```bash
npm install
npm run dev     # open the printed URL
```
Every push to `master` deploys to GitHub Pages.

### Level editor (dev only)
```bash
npm run editor  # opens tools/level-editor.html
```
A browser tool for building and testing levels: it loads the twelve chapters from `src/level.js`, paints tiles and places or moves every entity type, validates the layout (spawn, exit, checkpoints, gate channels, NPC items, keys), exports a ready-to-paste `function chapter() { ... }` builder block or plain JSON, keeps drafts in the browser, and playtests the draft through `game.html#dev`.

Nothing under `tools/` ships: it is not part of `npm run build`, and the editor never writes `src/level.js`.
