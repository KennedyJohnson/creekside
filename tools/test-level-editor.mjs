// Playwright checks for the dev level editor (tools/level-editor.html).
// Starts vite itself, so: PLAYWRIGHT_MODULE=/path/to/playwright node tools/test-level-editor.mjs
// Playwright is not a dependency of the game on purpose: this tool is dev-only.
import { createRequire } from "node:module";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { LEVELS, builder, T } from "../src/level.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
function loadPlaywright() {
  for (const id of [process.env.PLAYWRIGHT_MODULE, "playwright", "playwright-core"].filter(Boolean)) {
    try { return require(id); } catch {}
  }
  console.error("playwright not found. Set PLAYWRIGHT_MODULE=/path/to/node_modules/playwright and retry.");
  process.exit(2);
}
const { chromium } = loadPlaywright();

const PORT = 5199;
const ORIGIN = `http://127.0.0.1:${PORT}`;
// screenshots land in a temp dir; EDITOR_SHOTS=1 writes the committed PR shots into media/
const shots = process.env.EDITOR_SHOTS === "1" ? join(root, "media") : mkdtempSync(join(tmpdir(), "creek-shots-"));
let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures++; };

// run vite's JS entry directly so the killed pid is the server itself (the .bin shim leaves a child)
const vite = spawn(process.execPath, [join(root, "node_modules", "vite", "bin", "vite.js"), "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"], { cwd: root, stdio: "ignore" });
const stop = () => { try { vite.kill("SIGTERM"); } catch {} };
process.on("exit", stop);
process.on("SIGINT", () => { stop(); process.exit(130); });

async function ready() {
  for (let i = 0; i < 150; i++) {
    try { const r = await fetch(`${ORIGIN}/tools/level-editor.html`); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("vite did not start");
}

const errors = [];
function watch(page) {
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const where = m.location()?.url || "";
    if (/favicon|cloudflareinsights|fonts\.(googleapis|gstatic)/.test(where + m.text())) return;
    errors.push(`${m.text()} (${where})`);
  });
  page.on("pageerror", (e) => errors.push(String(e)));
}

await ready();
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
watch(page);

// 1. load the editor and a chapter
await page.goto(`${ORIGIN}/tools/level-editor.html`);
await page.waitForFunction(() => !!window.__editor?.model);
check((await page.locator("#chapter option").count()) === 12, "chapter dropdown lists 12 chapters");
await page.selectOption("#chapter", "0");
const base = await page.evaluate(() => {
  const c = window.__editor.counts();
  return { ...c, grid: window.__editor.model.grid.map((r) => r.join("")) };
});
check(base.W === 160 && base.H === 22, `chapter 1 loaded (${base.W}×${base.H})`);
check(base.plates === 6 && base.gates === 3, `chapter 1 entities read from LEVELS (${base.plates} plates, ${base.gates} gates)`);
check((await page.locator("#marks .ent").count()) > 20, "entities drawn on the canvas stage");

// 2. paint and erase a tile by clicking
const clickTile = async (tx, ty) => {
  const p = await page.evaluate(([x, y]) => window.__editor.tileToClient(x, y), [tx, ty]);
  await page.mouse.click(p.x, p.y);
};
await page.click('#palette .chip[data-tile="S"]');
check((await page.evaluate(() => window.__editor.model.grid[5][5])) === ".", "tile (5,5) starts empty");
await clickTile(5, 5);
check((await page.evaluate(() => window.__editor.model.grid[5][5])) === "S", "click paints a stone tile");

await page.click('#palette .chip[data-tile="S"]');
const a = await page.evaluate(() => window.__editor.tileToClient(6, 5));
const b = await page.evaluate(() => window.__editor.tileToClient(10, 5));
await page.mouse.move(a.x, a.y);
await page.mouse.down();
await page.mouse.move(b.x, b.y, { steps: 8 });
await page.mouse.up();
const painted = await page.evaluate(() => window.__editor.model.grid[5].slice(5, 11).join(""));
check(painted === "SSSSSS", `drag paints a run of tiles (${painted})`);

await page.click('#palette .chip[data-tile="."]');
await clickTile(7, 5);
check((await page.evaluate(() => window.__editor.model.grid[5][7])) === ".", "click with eraser clears the tile");
await page.evaluate(() => { for (let x = 5; x <= 10; x++) window.__editor.paint(x, 5, "."); });
check((await page.evaluate(() => window.__editor.model.grid[5].slice(5, 11).join(""))) === "......", "erasing the test tiles restores the sky");

// 3. place a plate, a crate and a gate on the new channel
await page.click('#ents .chip[data-ent="crate"]');
await clickTile(13, 15);
const crate = await page.evaluate(() => {
  const m = window.__editor.model, b = m.blocks[m.blocks.length - 1];
  return { n: m.blocks.length, art: b.art, x: b.x, y: b.y };
});
check(crate.n === base.blocks + 1 && crate.art === "crate" && crate.x === 13 * 16 && crate.y === 15 * 16, "crate placed on the clicked tile");

await page.click('#ents .chip[data-ent="plate"]');
await clickTile(11, 15);
const plate = await page.evaluate(() => {
  const m = window.__editor.model, p = m.plates[m.plates.length - 1];
  return { n: m.plates.length, x: p.x, y: p.y, w: p.w, ch: p.ch };
});
check(plate.n === base.plates + 1 && plate.x === 11 * 16 && plate.y === 15 * 16 + 12 && plate.w === 16, `plate placed on the clicked tile (channel ${plate.ch})`);

await page.click('#ents .chip[data-ent="gate"]');
await clickTile(15, 16);
const gate = await page.evaluate(() => {
  const m = window.__editor.model, g = m.gates[m.gates.length - 1];
  return { n: m.gates.length, x: g.x, y: g.y, h: g.h, ch: g.ch };
});
check(gate.n === base.gates + 1 && gate.x === 15 * 16 + 3 && gate.h === 3 * 16, `gate placed (${gate.x},${gate.y},${gate.h}, channel ${gate.ch})`);

// 3b. select mode: drag the crate, then edit the gate through the properties panel
await page.click('#palette .chip[data-mode="select"]');
const crateBox = await page.locator(".ent.k-block").last().boundingBox();
await page.mouse.move(crateBox.x + crateBox.width / 2, crateBox.y + crateBox.height / 2);
await page.mouse.down();
await page.mouse.move(crateBox.x + crateBox.width / 2 + 64, crateBox.y + crateBox.height / 2, { steps: 8 });
await page.mouse.up();
const dragged = await page.evaluate(() => { const m = window.__editor.model; return m.blocks[m.blocks.length - 1].x; });
check(dragged === 15 * 16, `dragging moves the object by whole tiles (x=${dragged})`);
const crateBox2 = await page.locator(".ent.k-block").last().boundingBox();
await page.mouse.move(crateBox2.x + crateBox2.width / 2, crateBox2.y + crateBox2.height / 2);
await page.mouse.down();
await page.mouse.move(crateBox2.x + crateBox2.width / 2 - 64, crateBox2.y + crateBox2.height / 2, { steps: 8 });
await page.mouse.up();
const draggedBack = await page.evaluate(() => { const m = window.__editor.model; return m.blocks[m.blocks.length - 1].x; });
check(draggedBack === 13 * 16, "dragging back restores the tile");

await page.locator(".ent.k-gate").last().click();
const chField = page.locator("#props label", { hasText: "channel" }).locator("input");
await chField.fill(plate.ch);
await chField.press("Tab");
const gateCh = await page.evaluate(() => { const m = window.__editor.model; return m.gates[m.gates.length - 1].ch; });
check(gateCh === plate.ch, `the properties panel edits the gate channel (${gateCh})`);

const pillarBox = page.locator("#props label", { hasText: "pillar" }).locator("input");
await pillarBox.check();
const pillarOn = await page.evaluate(() => [window.__editor.model.grid[0][15], window.__editor.model.grid[12][15]]);
check(pillarOn[0] === "S" && pillarOn[1] === "S", "the gate pillar checkbox fills the stone column above the gate");
await pillarBox.uncheck();
const pillarOff = await page.evaluate(() => window.__editor.model.grid[0][15]);
check(pillarOff === ".", "unchecking the pillar clears it again");

await page.click("#validateBtn");
const problemsAfter = await page.locator("#problems").innerText();
check(!problemsAfter.includes("no plate, lever or button") && problemsAfter.includes("Looks good"), "the new plate drives its gate (validation clean)");

// 3c. duplicate/delete, canvas height, the sprite browser and pulley pairs
await page.evaluate(() => window.__editor.select("block", window.__editor.model.blocks.length - 1));
const beforeDup = await page.evaluate(() => window.__editor.counts().blocks);
await page.click("#dupBtn");
const dup = await page.evaluate(() => { const m = window.__editor.model; return { n: m.blocks.length, x: m.blocks[m.blocks.length - 1].x }; });
check(dup.n === beforeDup + 1 && dup.x === 14 * 16, "duplicate copies the selected object one tile right");
await page.click("#delBtn");
check((await page.evaluate(() => window.__editor.counts().blocks)) === beforeDup, "delete removes the selected object");

await page.fill("#h", "24");
await page.press("#h", "Tab");
check((await page.evaluate(() => window.__editor.model.grid.length)) === 24, "the height field adds rows");
await page.fill("#h", "22");
await page.press("#h", "Tab");
check((await page.evaluate(() => window.__editor.model.grid.length)) === 22, "the height field removes rows");

await page.evaluate(() => window.__editor.select("item", 0));
await page.locator(".sp2", { hasText: "BALL" }).first().click();
check((await page.evaluate(() => window.__editor.model.items[0].art)) === "BALL", "the sprite browser sets the selected item's art");
await page.locator(".sp2", { hasText: "DUCKLING" }).first().click();
check((await page.evaluate(() => window.__editor.model.items[0].art)) === "DUCKLING", "the sprite browser swaps it back");

await page.click('#ents .chip[data-ent="pulley"]');
await clickTile(6, 12);
const pull = await page.evaluate(() => {
  const ms = window.__editor.model.movers.slice(-2);
  return { n: window.__editor.model.movers.length, ids: ms.map((v) => v.pulley), sides: ms.map((v) => v.side) };
});
check(pull.n === base.movers + 2 && pull.ids[0] === pull.ids[1] && pull.sides.join() === "1,-1", "the pulley pair places two platforms on one rope");
await page.click('#ents .chip[data-ent="mover"]');
await clickTile(8, 8);
check((await page.evaluate(() => window.__editor.counts().movers)) === base.movers + 3, "a single moving platform places too");
await page.evaluate(() => { const m = window.__editor.model; m.movers.pop(); });
await page.evaluate(() => window.__editor.select(null));

await page.click("#artView");
await page.waitForTimeout(900);
check(await page.locator("#artView").isChecked(), "art preview bakes the level without errors");
await page.click("#artView");
await page.waitForTimeout(150);

// 4. export code, parse it, then round-trip the JSON
await page.click("#codeBtn");
const code = await page.locator("#sheetText").inputValue();
check(/function creekside\(\) \{/.test(code), "export starts a builder function");
check(code.includes("b.crate(13, 15);") && code.includes("b.gate(15, 16,"), "export contains the new crate and gate calls");
check(code.includes("b.pulley(6, 10, 12,"), "pulley pairs export as a single b.pulley call");
await page.evaluate(() => { const m = window.__editor.model; m.movers = m.movers.filter((v) => v.pulley == null); });
check((code.match(/^  fill\(/gm) || []).length > 8 && code.includes("fill(0, 16,"), "export collapses tiles into fill() runs");
let parsed = true;
try { new Function(code); } catch (e) { parsed = false; console.log(e.message); }
check(parsed, "exported block parses with new Function");
const tmp = join(mkdtempSync(join(tmpdir(), "creek-level-")), "chapter.mjs");
writeFileSync(tmp, code);
let nodeChecked = true;
try { execFileSync(process.execPath, ["--check", tmp], { stdio: "pipe" }); } catch { nodeChecked = false; }
check(nodeChecked, "exported block passes node --check");
await page.click("#sheetClose");

await page.click("#jsonBtn");
const json = await page.locator("#sheetText").inputValue();
await page.click("#sheetClose");
const fromJson = JSON.parse(json);
const before = await page.evaluate(() => window.__editor.counts());
check(fromJson.blocks.length === before.blocks && fromJson.gates.length === before.gates && fromJson.W === before.W, "JSON export keeps the counts");

await page.setInputFiles("#fileIn", { name: "level.json", mimeType: "application/json", buffer: Buffer.from(json) });
await page.waitForFunction((n) => window.__editor.counts().blocks === n, before.blocks);
const after = await page.evaluate(() => window.__editor.counts());
check(JSON.stringify(after) === JSON.stringify(before), "JSON import round-trips every count");

// 5. validation flags a broken level
const broken = {
  ...fromJson,
  spawn: null,
  exit: null,
  checkpoints: [],
  plates: [],
  levers: [],
  gates: [{ x: 30, y: 200, w: 10, h: 48, ch: "Z", need: 1, latch: false }],
  npcs: [{ art: "BUNNY", tx: 4, ty: 15, name: "Lost", say: "", thanks: "" }],
  items: [{ art: "CARROT", tx: 0, ty: 20, npcIdx: null }],
  blocks: [],
  signs: [],
  enemies: [],
  movers: [],
  bridges: [],
  flaps: [],
};
await page.setInputFiles("#fileIn", { name: "broken.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(broken)) });
await page.waitForFunction(() => window.__editor.counts().gates === 1);
await page.click("#validateBtn");
const problems = await page.locator("#problems").innerText();
for (const [needle, what] of [
  ["No spawn", "missing spawn"],
  ["No den/exit", "missing exit"],
  ["no plate, lever or button", "gate without a switch"],
  ["No checkpoint", "missing checkpoint"],
  ["has no item", "NPC without an item"],
  ["inside a solid tile", "item buried in a wall"],
]) check(problems.includes(needle), `validation reports ${what}`);

// 6. playtest opens the game with the edited level
await page.setInputFiles("#fileIn", { name: "level.json", mimeType: "application/json", buffer: Buffer.from(json) });
await page.waitForFunction((n) => window.__editor.counts().blocks === n, before.blocks);
const live = await page.evaluate(() => window.__editor.counts());
check(live.blocks === before.blocks && live.gates === before.gates, "the edited level is loaded again for the playtest");
await page.click("#playBtn");
let frame = null;
for (let i = 0; i < 300 && !frame; i++) {
  frame = page.frames().find((f) => f.url().includes("game.html"));
  if (!frame) await page.waitForTimeout(100);
}
check(!!frame && frame.url().includes("#dev"), "playtest opens game.html#dev");
await frame.waitForFunction(() => !!window.__game, null, { timeout: 60000 });
const inGame = await frame.evaluate(() => ({
  name: window.__game.L.name,
  blocks: window.__game.L.blocks.length,
  gates: window.__game.L.gates.length,
  gridRow: window.__game.L.grid[5].join(""),
  keys: window.__game.L.items.filter((i) => i.kind === "key").length,
  relinked: window.__game.L.items.every((i) => i.npcIdx == null ? i.npc == null : i.npc && i.npc.tx !== undefined),
}));
check(inGame.blocks === live.blocks && inGame.gates === live.gates, `the game runs the edited level (${inGame.blocks} blocks, ${inGame.gates} gates)`);
check(inGame.name === "Chapter 1 · Creekside", "the stashed level keeps its name");
check(inGame.relinked, "item → NPC links survive the stash");
await page.waitForTimeout(800);
await page.screenshot({ path: join(shots, "level-editor-playtest.png") });
await page.click("#backBtn");
check(await page.locator("#playWrap").isHidden(), "back to editor closes the playtest");

// 7. normal play is untouched (#dev absent → LEVELS[chapter])
const plain = await ctx.newPage();
watch(plain);
await plain.goto(`${ORIGIN}/game.html#c=1&go`);
await plain.waitForFunction(() => !!window.__game, null, { timeout: 60000 });
const plainLevel = await plain.evaluate(() => ({ name: window.__game.L.name, blocks: window.__game.L.blocks.length }));
check(plainLevel.name === "Chapter 1 · Creekside" && plainLevel.blocks === 2, "plain game.html still builds chapter 1 from LEVELS");
await plain.close();

// 8. desktop + phone screenshots, no sideways scroll
await page.setViewportSize({ width: 1440, height: 900 });
await page.click("#revertBtn");
await page.evaluate(() => {
  document.querySelector("#left").scrollTop = 0;
  window.__editor.select("gate", 2);
  window.__editor.tileToClient(139, 13);
});
await page.waitForTimeout(1800);
await page.screenshot({ path: join(shots, "level-editor-desktop.png") });
await page.evaluate(() => { document.querySelector("#left").scrollTop = 1e5; });
await page.waitForTimeout(150);
await page.screenshot({ path: join(shots, "level-editor-sprites.png"), clip: { x: 0, y: 60, width: 230, height: 840 } });
await page.evaluate(() => { document.querySelector("#left").scrollTop = 0; });
await page.setViewportSize({ width: 375, height: 720 });
await page.waitForTimeout(250);
await page.evaluate(() => window.__editor.tileToClient(139, 13));
const scroll = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
check(scroll.sw <= scroll.iw + 1, `phone view has no sideways page scroll (${scroll.sw}/${scroll.iw})`);
await page.screenshot({ path: join(shots, "level-editor-phone.png") });

// 9. export fidelity: every exported block rebuilds its chapter identically through builder()
const shape = (L) => ({
  W: L.W, H: L.H, grid: L.grid.map((r) => r.join("")),
  spawn: L.spawn, exit: L.exit && [L.exit.x, L.exit.y, L.exit.w, L.exit.h],
  checkpoints: L.checkpoints.map((c) => c.tx),
  plates: L.plates.map((p) => [p.x, p.y, p.w, p.ch, p.need]),
  gates: L.gates.map((g) => [g.x, g.y, g.w, g.h, g.ch, g.need, !!g.latch]),
  levers: L.levers.map((l) => [l.kind, l.x, l.y, l.ch, l.timer ?? null, l.sync ?? null]),
  bridges: L.bridges.map((b) => [b.x, b.y, b.w, b.ch]),
  movers: L.movers.map((m) => [m.x0, m.y0, m.x1, m.y1, m.w, m.speed, m.ch ?? null, m.riders ?? null, m.load ?? null, m.pulley ?? null, m.side ?? null, m.range ?? null]),
  blocks: L.blocks.map((b) => [b.art, b.x, b.y, b.w, b.h, b.need]),
  flaps: L.flaps.map((f) => [f.x, f.y]),
  signs: L.signs.map((s) => [s.x, s.y, s.text]),
  npcs: L.npcs.map((n) => [n.art, n.tx, n.ty, n.name, n.say, n.thanks]),
  items: L.items.map((it) => [it.art, it.tx, it.ty, it.npc ? L.npcs.indexOf(it.npc) : null]),
  enemies: L.enemies.map((e) => [e.tx, e.ty]),
});
await page.evaluate(() => { for (let i = 0; i < 12; i++) localStorage.removeItem(`creekside.editor.draft.${i}`); });
let diffs = 0;
for (let i = 0; i < LEVELS.length; i++) {
  const code = await page.evaluate((n) => { window.__editor.loadChapter(n); return window.__editor.exportCode(); }, i);
  const fn = /function ([\w$]+)\(/.exec(code)?.[1];
  let built = null;
  try { built = new Function("builder", "T", `${code}\nreturn ${fn}();`)(builder, T); } catch (err) { diffs++; console.log(`FAIL chapter ${i + 1} export does not run: ${err.message}`); continue; }
  const src = shape(LEVELS[i]()), out = shape(built);
  const bad = Object.keys(src).filter((k) => JSON.stringify(src[k]) !== JSON.stringify(out[k]));
  if (bad.length) {
    diffs++;
    console.log(`FAIL chapter ${i + 1} export differs in: ${bad.join(", ")}`);
    for (const k of bad.slice(0, 3)) {
      const show = (v) => JSON.stringify(v).slice(0, 240);
      console.log(`     ${k}: src=${show(src[k])}`);
      console.log(`     ${k}: out=${show(out[k])}`);
    }
  }
}
check(diffs === 0, "exported blocks rebuild all 12 chapters identically (grid + entities)");

check(errors.length === 0, `no console errors${errors.length ? ": " + errors.join(" | ") : ""}`);

await browser.close();
stop();
console.log(`screenshots: ${shots}`);
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
