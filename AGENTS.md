# Creekside

Couch co-op pixel puzzle-platformer (otter + red panda + Bear the dog). Vanilla JS ES modules on the `emeraldengine` npm package, Vite, Node 22. No data, nothing goes stale.

## Commands
- Setup/build: `cd ~/Documents/Github/creekside && npm ci && npm test && npm run build`. `npm test` runs Node's built-in test runner on storage and chapter data (`tests/`).
- Dev: `cd ~/Documents/Github/creekside && npm run dev` → http://localhost:5173 . `index.html` is a wrapper that owns the audio engine (`window.creekAudio`) and loads `game.html` in an iframe, which reloads between chapters; keep audio state in the wrapper.
- Playtest bot: open `http://localhost:5173/game.html#c=N&go&bot` (N = chapter 1-12), then in the console `await __play()`. All chapters: `__playAll()`, later `__playAllResults()`. Headless: load the same URL in playwright and `page.evaluate(() => __play())`.
- Level editor (dev only): `npm run editor` → http://localhost:5173/tools/level-editor.html . Checks: `PLAYWRIGHT_MODULE=/path/to/playwright npm run editor:test` (playwright is not a dependency; the script starts vite itself).
- Visual check of menus/title: `mobile-check http://localhost:5173/`.
- Deploy: push to `master` = deploy (`.github/workflows/pages.yml`). Default branch is `master`, not main. `dist/` is build output (gitignored).

## Layout
- `src/main.js` game loop, characters, mechanics; `src/level.js` chapter layouts; `src/art.js` procedural pixel art (ASCII sprite grids); `src/audio.js` synthesized audio; `src/routes/c1..c12.js` scripted bot routes per chapter; `src/playtest.js` the bot.
- `tools/level-editor.html|js|css` dev-only level editor: loads `LEVELS`, paints tiles, places entities, validates, exports a builder block or JSON, saved drafts live in localStorage. `tools/test-level-editor.mjs` is its Playwright suite. Not part of the build or the deployed site.

## Rules
- Edit together: a layout change in `src/level.js` usually needs its route in `src/routes/cN.js`, or the bot fails that chapter.
- Bot routes use normal controls only (no warping); keep it that way.
- The editor never writes `src/level.js`; you paste the exported block yourself. `game.html#dev&go` only plays a level the editor stashed in sessionStorage, so normal play is unchanged.
- Respect `prefers-reduced-motion` in new title/menu animations (existing rule in `game.html`).
- Controls live in the README table; update it if bindings change.
- Secrets: none.

## If the engine is updated
`emeraldengine` is pinned by `package-lock.json` (currently 3.4.1). A bump means retesting the whole game, in this order; keep the change only if all of it passes:

1. `npm ci && npm run build` succeeds, and `npm run dev` shows the title and chapter select.
2. All twelve bot routes clear: open `http://localhost:5173/game.html#c=1&go&bot`, run `await __playAll()`, then `__playAllResults()` — every chapter is `ok: true`, with no step errors.
3. Audio still works: first click or key press starts the music, the pause-menu volume sliders change it, `M` mutes, and a chapter change (iframe reload) keeps it playing.
4. `prefers-reduced-motion` still removes title/menu motion — check with DevTools rendering emulation.
5. Browser storage still survives a reload: settings, unlocked chapters and best times are restored; corrupt the JSON by hand (`localStorage.setItem("creekside.settings", "x")`) and the menus still load on defaults.
6. Menus still respond to keyboard, mouse and a controller (pause, chapter select, sliders).

The engine's own editor suite (`PLAYWRIGHT_MODULE=... npm run editor:test`) is a good extra check if Playwright is available; it is not in CI, which only builds.

## Done when
- `npm run build` succeeds and the playtest bot clears every chapter you touched. Editor changes: `npm run editor:test` passes too.
