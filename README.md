# Creekside

A couch co-op pixel puzzle-platformer for two players, where an otter and a red panda (with Bear the dog) work through twelve chapters of teamwork puzzles and help lost woodland friends get home. Inspired by *It Takes Two* and *Pico Park*.

**Play it:** https://kennedyjohnson.github.io/creekside/

[![Creekside gameplay: two players working through chapter 1](media/demo.gif)](https://kennedyjohnson.github.io/creekside/)

Full-quality video: [media/demo.mp4](media/demo.mp4)

## What it is
- Twelve chapters, from Creekside to Thunder Peak, each adding new mechanics: pressure plates, levers, crates, pulleys, lifts, color walls, fans, ice and more.
- The otter swims and slams through cracked rock; the red panda double-jumps and dashes. Bear follows whoever called him, holds down plates, digs and loves bones.
- Built from scratch for the browser on the [Emerald](https://github.com/vahan-gev/emeraldengine) WebGL engine, with procedural pixel art and chiptune music and sound synthesized live with the Web Audio API.
- Progress (unlocked chapters, best times) is saved in your browser.

## How to play
- **Two PS5 controllers:** plug them in and press a button on each. Controller 1 is the otter, controller 2 the red panda.
- **One keyboard:** otter on **WASD + Space**, red panda on **arrow keys + .** (period).
- **One player:** pick one player on the **Who's who?** screen, then **Tab** switches characters (keyboard only).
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

## Run it locally
```bash
npm install
npm run dev     # open the printed URL
```
Every push to `master` deploys to GitHub Pages.
