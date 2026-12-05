# Creekside

Couch co-op pixel puzzle-platformer (otter + red panda + Bear the dog). Vanilla JS ES modules on the `emeraldengine` npm package, Vite, Node 22. No data, nothing goes stale.

## Commands
- Setup/build: `cd ~/Documents/Github/creekside && npm ci && npm run build`. No tests: `npm test` is a placeholder that always fails.
- Dev: `cd ~/Documents/Github/creekside && npm run dev` → http://localhost:5173 . `index.html` is a wrapper that owns the audio engine (`window.creekAudio`) and loads `game.html` in an iframe, which reloads between chapters; keep audio state in the wrapper.
- Playtest bot: open `http://localhost:5173/game.html#c=N&go&bot` (N = chapter 1-10), then in the console `await __play()`. All chapters: `__playAll()`, later `__playAllResults()`. Headless: load the same URL in playwright and `page.evaluate(() => __play())`.
- Visual check of menus/title: `mobile-check http://localhost:5173/`.
- Deploy: push to `master` = deploy (`.github/workflows/pages.yml`). Default branch is `master`, not main. `dist/` is build output (gitignored).

## Layout
- `src/main.js` game loop, characters, mechanics; `src/level.js` chapter layouts; `src/art.js` procedural pixel art (ASCII sprite grids); `src/audio.js` synthesized audio; `src/routes/c1..c10.js` scripted bot routes per chapter; `src/playtest.js` the bot.

## Rules
- Edit together: a layout change in `src/level.js` usually needs its route in `src/routes/cN.js`, or the bot fails that chapter.
- Bot routes use normal controls only (no warping); keep it that way.
- Respect `prefers-reduced-motion` in new title/menu animations (existing rule in `game.html`).
- Controls live in the README table; update it if bindings change.
- Secrets: none.

## Done when
- `npm run build` succeeds and the playtest bot clears every chapter you touched.
