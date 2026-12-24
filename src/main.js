import {
  Emerald, Scene, SceneManager, Color, GameObject, Texture, Vector2, Vector3, InputManager,
} from "emeraldengine";
import * as ART from "./art.js";
import { LEVELS, T } from "./level.js";
import * as localAudio from "./audio.js";
import { readString, writeString, readJSON, writeJSON } from "./storage.js";
// index.html hosts the audio engine and loads the game in an iframe; chapter changes reload only
// the iframe, so sound unlocked once (first click / key press) keeps playing all session.
const AU = (() => { try { return (window.parent !== window && window.parent.creekAudio) || localAudio; } catch { return localAudio; } })();
const { initAudio, sfx, playMusic, toggleMute, vol, applyVolume } = AU;

// ---------- Chapter selection (#c=2&go skips the title) ----------
const hp = new URLSearchParams(location.hash.slice(1));
// Saved progress: a corrupt value, a chapter past the last one, or a storage
// that refuses to answer all fall back to chapter 1.
function readUnlocked() {
  const n = Number(readString("creekside.unlocked", "1"));
  return Number.isFinite(n) ? Math.min(LEVELS.length, Math.max(1, Math.trunc(n))) : 1;
}
let unlocked = readUnlocked();
// no #c= in the URL: continue from the furthest unlocked chapter
const chapter = hp.has("c")
  ? Math.min(LEVELS.length - 1, Math.max(0, (parseInt(hp.get("c")) || 1) - 1))
  : Math.min(LEVELS.length - 1, unlocked - 1);
let L = LEVELS[chapter]();
// dev hook: tools/level-editor.html stashes a draft in sessionStorage and opens #dev&go.
// Normal play never sets that key, so this branch does nothing for players.
if (hp.has("dev")) {
  const dev = readJSON("creekside.devLevel", null, (v) =>
    (v && Array.isArray(v.items) && v.npcs && typeof v.npcs === "object" ? v : null), "sessionStorage");
  if (dev) {
    for (const it of dev.items) if (it.npcIdx != null) it.npc = dev.npcs[it.npcIdx];
    L = dev;
  }
}
// best time + collectibles per chapter: { [index]: { t, f, b } } (t = seconds, f/b = friends, bones)
const BEST_KEY = "creekside.best";
// Only chapters that exist, with finite numbers, survive a corrupt or older save.
function readBest() {
  const saved = readJSON(BEST_KEY, {});
  const out = {};
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return out;
  for (let i = 0; i < LEVELS.length; i++) {
    const v = saved[i];
    if (!v || typeof v !== "object") continue;
    const t = Number(v.t), f = Number(v.f), b = Number(v.b);
    if (!Number.isFinite(t) || t < 0) continue;
    out[i] = {
      t,
      f: Number.isFinite(f) && f >= 0 ? Math.floor(f) : 0,
      b: Number.isFinite(b) && b >= 0 ? Math.floor(b) : 0,
    };
  }
  return out;
}
let best = readBest();
// collectible totals per chapter, for the best-run line on the chapter select
const CH_TOTALS = LEVELS.map((mk) => { const l = mk(); return { f: l.items.filter((i) => i.npc).length, b: l.items.filter((i) => i.kind === "bone").length }; });
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const TH = L.theme;

// ---------- Engine setup ----------
const canvasEl = document.getElementById("game");
const emerald = new Emerald(canvasEl, { antialias: false });
const scene = new Scene();
SceneManager.setScene(scene);
emerald.setBackgroundColor(new Color(...TH.bg));
if (TH.rain) document.body.classList.add("rain");

let Z = 3, viewW = 400, viewH = 240;
function fit() {
  Z = Math.max(2, Math.floor(window.innerHeight / (13 * T)));
  viewW = hp.has("bot") ? 384 : window.innerWidth / Z; // bot: tightest common 16:9 leash
  viewH = window.innerHeight / Z;
  emerald.resize?.(window.innerWidth, window.innerHeight);
  emerald.camera.setZoom(Z);
}
window.addEventListener("resize", fit);

// Sprite helper: art-space (y down) → engine world (y up); 1 unit = 1 art pixel.
function sprite(art, z) {
  const go = new GameObject("s", new Vector3(0, 0, z), 0, new Vector2(art.w / 2, art.h / 2));
  const tex = new Texture(art.url, art.w, art.h, art.n, art.n, 1000, false, true, false);
  go.addComponent(tex);
  scene.add(go);
  const s = {
    go, tex, art,
    place(cx, cy) { go.transform.position.x = Math.round(cx); go.transform.position.y = -Math.round(cy); },
    frame(i) { if (s._f !== i) { s._f = i; tex.setFrame(i); } },
    flip(b) { tex.setFlipX(b); },
    hide() { go.transform.position.x = -1e5; },
  };
  return s;
}

// ---------- Level ----------
const LW = L.W * T, LH = L.H * T;
const baked = ART.bakeLevel(L);
const sky = sprite(ART.skyLayer(TH.sky), -60);
const far = sprite(ART.hillsLayer(3400, 220, 1, TH.far, 60, 110, false), -50);
const mid = sprite(ART.hillsLayer(3400, 200, 2, TH.mid, 40, 80, true), -40);
sprite({ url: baked.terrain, w: baked.w, h: baked.h, n: 1 }, -10).place(LW / 2, LH / 2);
sprite({ url: baked.water, w: baked.w, h: baked.h, n: 1 }, 5).place(LW / 2, LH / 2);

// Mechanic tiles are individual sprites so they can break / crumble / be dug.
const TILE_ART = { D: ART.DIRT, C: ART.CRUMBLE, M: ART.MUSHROOM, B: ART.BRAMBLE, X: ART.CRACKED, O: ART.OTTER_WALL, P: ART.PANDA_WALL, r: ART.TOGGLE_A, u: ART.TOGGLE_B,
  F: ART.FAN, G: ART.FAN_B, "<": ART.CONV_L, ">": ART.CONV_R, T: ART.SPIKES, I: ART.ICE };
const special = new Map();
for (let ty = 0; ty < L.H; ty++)
  for (let tx = 0; tx < L.W; tx++) {
    const ch = L.grid[ty][tx];
    if (!TILE_ART[ch]) continue;
    const s = sprite(TILE_ART[ch], -9);
    s.place(tx * T + 8, ty * T + 8);
    special.set(`${tx},${ty}`, { ch, tx, ty, s, t: 0, broken: false, back: 0, solid: ch !== "u" });
    if (ch === "u") s.tex.setColor(new Color(255, 255, 255, 60));
  }

const tileAt = (tx, ty) => (tx < 0 || tx >= L.W ? "#" : ty < 0 || ty >= L.H ? "." : L.grid[ty][tx]);
// b (optional) = the body asking: colour walls only block the other animal
const solidTile = (tx, ty, b) => {
  const c = tileAt(tx, ty);
  if (c === "C") return !special.get(`${tx},${ty}`).broken;
  if (c === "r" || c === "u") return special.get(`${tx},${ty}`).solid;
  if (c === "O") return !b || b.kind !== "otter";
  if (c === "P") return !b || b.kind !== "fox";
  return "#SDMBXFG<>I".includes(c) && c !== "";
};
const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const groundY = (tx) => { let y = 0; while (y < L.H && solidTile(tx, y)) y++; while (y < L.H && !solidTile(tx, y)) y++; return y * T; };

const TILE_COLORS = { D: [176, 122, 74], B: [120, 60, 100], X: [150, 150, 160], C: [199, 176, 138] };
// Brambles and soft dirt clear their whole connected column at once.
function destroyTile(tx, ty) {
  const sp = special.get(`${tx},${ty}`);
  if (!sp || L.grid[ty][tx] === ".") return;
  const ch = L.grid[ty][tx];
  L.grid[ty][tx] = ".";
  sp.s.hide();
  burst(tx * T + 8, ty * T + 8, 8, TILE_COLORS[sp.ch] || [200, 200, 200], 50);
  if (ch === "B" || ch === "D") for (const dy of [-1, 1]) if (tileAt(tx, ty + dy) === ch) destroyTile(tx, ty + dy);
}

L.plates.forEach((p) => {
  p.s = sprite(ART.PLATE, -5);
  p.s.go.transform.scale.x = p.w / 2;
  if (p.need > 1) p.s.tex.setColor(new Color(255, 140, 140));
});
const BTN_ART = { timer: ART.button("#e24a4a"), sync: ART.button("#4aa3e2") };
L.levers.forEach((l) => (l.s = sprite(l.kind === "lever" ? ART.LEVER : l.sync ? BTN_ART.sync : BTN_ART.timer, -5)));
L.gates.forEach((g) => (g.s = sprite(ART.gate(g.h), -8))); // in front of terrain so cave backdrops never hide it
L.flaps.forEach((f) => sprite(ART.FLAP, -5).place(f.x + 8, f.y + 8));
L.bridges.forEach((b) => (b.s = sprite(ART.wood(b.w, b.h, 3), -4)));
L.movers.forEach((m) => (m.s = sprite(ART.wood(m.w, m.h, 9), -4)));
L.blocks.forEach((b) => {
  b.vy = 0; b.pushers = {}; b.lastDx = b.lastDy = 0; b.hx = b.x; b.hy = b.y;
  b.s = sprite(b.art === "boulder" ? ART.boulder(b.w) : ART.crate(b.w, b.h, b.art === "heavy"), -3);
});
L.npcs.forEach((n) => {
  n.s = sprite(ART[n.art], -2);
  n.x = n.tx * T + 8; n.y = (n.ty + 1) * T;
  n.zone = { x: n.x - 24, y: n.y - 30, w: 48, h: 34 };
});
L.items.forEach((it) => {
  const a = ART[it.art];
  it.s = sprite(a, 4);
  it.w = a.w; it.h = a.h;
  it.hx = it.x = it.tx * T + (T - a.w) / 2;
  it.hy = it.y = (it.ty + 1) * T - a.h;
  it.carrier = null; it.done = false;
});
const enemies = L.enemies.map((e) => ({ x: e.tx * T + 2, y: (e.ty + 1) * T - 7, w: 12, h: 7, vy: 0, dir: -1, alive: true, anim: 0, s: sprite(ART.BEETLE, 1) }));
const flags = L.checkpoints.slice(1).map((c) => { const f = sprite(ART.FLAG, -6); f.place(c.tx * T + 4, groundY(c.tx) - 6); return f; });
const denS = sprite(ART.den(), -6);
denS.place(L.exit.x + L.exit.w / 2, L.exit.y + L.exit.h - 20);

// ---------- Input ----------
const input = new InputManager();
const STICK_MENU = { up: ["pad:0:leftStickUp", "pad:1:leftStickUp"], down: ["pad:0:leftStickDown", "pad:1:leftStickDown"],
  left: ["pad:0:leftStickLeft", "pad:1:leftStickLeft"], right: ["pad:0:leftStickRight", "pad:1:leftStickRight"] };
const MENU_KEYS = {
  mUp: ["ArrowUp", "w", "KeyW", "dpadUp", ...STICK_MENU.up], mDown: ["ArrowDown", "s", "KeyS", "dpadDown", ...STICK_MENU.down],
  mLeft: ["ArrowLeft", "a", "KeyA", "dpadLeft", ...STICK_MENU.left], mRight: ["ArrowRight", "d", "KeyD", "dpadRight", ...STICK_MENU.right],
  mOk: ["Enter", " ", "Space", "south"], mBack: ["east"],
};
const KEYS = {
  otter: { // keyboard layout "A" (WASD) + controller 1
    left: ["a", "KeyA", "dpadLeft"], right: ["d", "KeyD", "dpadRight"], up: ["w", "KeyW", "dpadUp"], down: ["s", "KeyS", "dpadDown"],
    jump: [" ", "Space", "south"], use: ["f", "KeyF", "west"], attack: ["c", "KeyC", "east"], special: ["g", "KeyG", "r2", "l2"],
    call: ["e", "KeyE", "north"], love: ["q", "KeyQ", "r1", "l1"], reset: ["r", "KeyR", "share"], start: ["Enter", "south", "options"], pause: ["options"],
    ...MENU_KEYS,
  },
  fox: {
    left: ["ArrowLeft", "dpadLeft"], right: ["ArrowRight", "dpadRight"], up: ["dpadUp"], down: ["ArrowDown", "dpadDown"],
    jump: ["ArrowUp", "south"], use: [".", "Period", "west"], attack: ["l", "KeyL", "east"], special: ["k", "KeyK", "r2", "l2"],
    call: [",", "Comma", "north"], love: ["/", "Slash", "r1", "l1"], reset: ["share"], start: ["south", "options"], pause: ["options"],
    ...MENU_KEYS,
  },
};
const PAD_NAMES = new Set(["dpadLeft", "dpadRight", "dpadUp", "dpadDown", "south", "west", "east", "north", "r1", "l1", "r2", "l2", "share", "options"]);
// Controllers are assigned in connection order, so a pad that Chrome reports as
// index 1/2/3 (e.g. after a reconnect) still becomes player 1 or 2.
// swapPlayers (chosen on the "who's who" screen) trades controllers AND keyboard layouts.
const padFor = { otter: 0, fox: 1 };
let padKey = null, swapPlayers = false;
swapPlayers = readString("creekside.swap") === "1";
// one-player mode: one character at a time, Tab switches. Both keyboard layouts (and the first pad) drive
// whichever animal is active; the other one stands still (no input) but keeps its physics and plates.
let solo = false, activeKind = "otter";
solo = readString("creekside.solo") === "1";
const P1_KIND = () => (swapPlayers ? "fox" : "otter");
function setSolo(v) {
  solo = v;
  writeString("creekside.solo", v ? "1" : "0");
  activeKind = P1_KIND();
  bindPads(true);
}
function bindPads(force) {
  // Emerald indexes pads by their position in the filtered array, not by the raw Gamepad.index.
  const pads = [...(navigator.getGamepads?.() || [])].filter(Boolean);
  const key = pads.map((g) => g.index).join(",") + (swapPlayers ? "s" : "") + (solo ? "1" : "");
  if (key === padKey && !force) return;
  padKey = key;
  padFor.otter = swapPlayers ? 1 : 0; padFor.fox = swapPlayers ? 0 : 1;
  if (solo) padFor.otter = padFor.fox = 0;
  for (const who of ["otter", "fox"]) {
    const layout = KEYS[swapPlayers ? (who === "otter" ? "fox" : "otter") : who];
    for (const [act, list] of Object.entries(layout)) {
      const pads = list.filter((t) => PAD_NAMES.has(t)).map((t) => `pad:${padFor[who]}:${t}`);
      const keys = list.filter((t) => !PAD_NAMES.has(t));
      input.mapAction(`${who}.${act}`, [...keys, ...pads]);
    }
  }
}
function setSwap(v) {
  swapPlayers = v;
  writeString("creekside.swap", v ? "1" : "0");
  activeKind = P1_KIND();
  bindPads(true);
}
activeKind = P1_KIND();
bindPads();
window.addEventListener("gamepadconnected", bindPads);
window.addEventListener("gamepaddisconnected", bindPads);
let edgeOff = false;
// playtest bot (#bot): scripted virtual inputs replace the keyboard / pads
const bot = { on: hp.has("bot"), hold: { otter: {}, fox: {} }, tap: { otter: {}, fox: {} } };
// solo: only the active animal takes input, from either keyboard layout (WASD+Space or arrows+.) or pad 1
const srcs = (who) => (solo ? ["otter", "fox"] : [who]);
const pressed = (who, a) => {
  if (edgeOff || (solo && who !== activeKind)) return false;
  if (bot.on) return !!bot.tap[who][a];
  return srcs(who).some((w) => input.justPressed(`${w}.${a}`));
};
const held = (who, a) => {
  if (solo && who !== activeKind) return false;
  if (bot.on) return !!bot.hold[who][a];
  return srcs(who).some((w) => input.isDown(`${w}.${a}`));
};
input.mapAction("solo.switch", ["Tab", "pad:0:l3"]);
function switchActive() {
  activeKind = activeKind === "otter" ? "fox" : "otter";
  const me = activeKind === "otter" ? otter : fox;
  burst(me.x + me.w / 2, me.y + me.h / 2, 10, [255, 255, 255]);
  sfx("select");
  toast(`Now playing: the ${NAME[activeKind]}. The other one waits here.`, 2);
}
function stick(who) {
  const pad = padFor[who];
  let x = (held(who, "right") ? 1 : 0) - (held(who, "left") ? 1 : 0);
  let y = (held(who, "down") ? 1 : 0) - (held(who, "up") ? 1 : 0);
  if (!bot.on && input.isGamepadConnected?.(pad)) {
    const s = input.getGamepadStick("left", pad);
    if (Math.abs(s.x) > Math.abs(x)) x = s.x;
    if (Math.abs(s.y) > Math.abs(y)) y = s.y;
  }
  return { x, y };
}

// ---------- Settings (saved in the browser) ----------
// Old or hand-edited JSON is clamped to what the menu can draw: volumes 0-1, the rest true/false.
const SETTINGS_KEY = "creekside.settings";
const DEFAULTS = { music: 0.6, sfx: 0.8, shake: true, hints: true, bubbles: true, rumble: true };
const volume = (v, d) => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
const toggle = (v, d) => (typeof v === "boolean" ? v : d);
const settings = (() => {
  const saved = readJSON(SETTINGS_KEY, {});
  const src = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  return {
    music: volume(src.music, DEFAULTS.music),
    sfx: volume(src.sfx, DEFAULTS.sfx),
    shake: toggle(src.shake, DEFAULTS.shake),
    hints: toggle(src.hints, DEFAULTS.hints),
    bubbles: toggle(src.bubbles, DEFAULTS.bubbles),
    rumble: toggle(src.rumble, DEFAULTS.rumble),
  };
})();
const saveSettings = () => writeJSON(SETTINGS_KEY, settings);
function syncAudio() { vol.music = settings.music; vol.sfx = settings.sfx; applyVolume(); }
function rumble(who, strong = 0.3, weak = 0.15, duration = 80) {
  if (!settings.rumble || bot.on) return;
  const pad = padFor[who];
  if (!input.isGamepadConnected?.(pad)) return;
  try { Promise.resolve(input.rumble(pad, { duration, strong, weak })).catch(() => {}); } catch { /* haptics unsupported */ }
}
syncAudio();

// ---------- Audio (needs a click or key press to start) ----------
const unlockAudio = () => { initAudio(); syncAudio(); };
window.addEventListener("keydown", (e) => {
  unlockAudio();
  if (e.key === "Tab") e.preventDefault(); // Tab switches character in one-player mode; keep it from moving focus
  if (e.key === "m" || e.key === "M") toast(toggleMute() ? "🔇 Sound off (M)" : "🔊 Sound on (M)", 1.5);
});
let pointerAdvance = false;
window.addEventListener("pointerdown", (e) => {
  unlockAudio();
  if (!e.target?.closest?.("button, a, #menu, #chapters")) pointerAdvance = true;
});
const clearInput = () => { input.down?.clear(); input.prevDown?.clear(); input._gamepadTokens?.clear(); input.mouse?.buttons?.clear(); };
window.addEventListener("blur", () => { clearInput(); if (state === "play") setPause(true); });
document.addEventListener("visibilitychange", () => { if (document.hidden) { clearInput(); if (state === "play") setPause(true); } });
playMusic(chapter);

// ---------- HUD (DOM overlay) ----------
const $ = (id) => document.getElementById(id);
const hintEl = $("hint"), toastEl = $("toast"), bubbleEl = $("bubble"), nBubbleEl = $("nbubble"), hudEl = $("hud"), timerEl = $("timer");
let toastT = 0, bubbleT = 0;
function toast(msg, t = 2.5) { toastEl.textContent = msg; toastEl.classList.add("show"); toastT = t; }
function bubble(msg) { if (!settings.bubbles) return; bubbleEl.textContent = msg; bubbleEl.classList.add("show"); bubbleT = 1.6; }
let nBubbleT = 0, nBubbleNpc = null;
function npcBubble(n, msg) { if (!settings.bubbles) return; nBubbleEl.textContent = msg; nBubbleEl.classList.add("show"); nBubbleT = 1.6; nBubbleNpc = n; }
const NAME = { otter: "otter", fox: "red panda" };
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// ---------- Particles, hearts ----------
const parts = Array.from({ length: 120 }, () => ({ s: sprite(ART.PIXEL, 6), life: 0 }));
function burst(x, y, n, rgb, spread = 60, g = 200) {
  for (let i = 0, k = 0; i < parts.length && k < n; i++) {
    const p = parts[i];
    if (p.life > 0) continue;
    Object.assign(p, { x, y, vx: (Math.random() - 0.5) * spread * 2, vy: -Math.random() * spread, life: 0.5 + Math.random() * 0.5, g });
    p.s.tex.setColor(new Color(...rgb));
    k++;
  }
}
const hearts = Array.from({ length: 16 }, () => ({ s: sprite(ART.HEART, 7), life: 0 }));
function heart(x, y) {
  const h = hearts.find((h) => h.life <= 0);
  if (h) Object.assign(h, { x, y, vx: (Math.random() - 0.5) * 20, life: 1.4 });
}
let shakeT = 0;

// ---------- Ambient eye candy ----------
const ambient = [];
function pool(art, n, z, init) { for (let i = 0; i < n; i++) ambient.push({ s: sprite(art, z), life: 0, kind: init }); }
if (TH.leaves) pool(ART.LEAF, 18, 6, "leaf");
if (TH.butterflies) pool(ART.BUTTERFLY, 6, 2, "butterfly");
if (TH.fireflies) pool(ART.PIXEL, 26, 6, "firefly");
if (TH.birds) pool(ART.BIRD, 4, -45, "bird");
if (TH.stars) pool(ART.PIXEL, 40, -58, "star");
if (TH.rain) pool(ART.DROP, 150, 6, "rain");
pool(ART.PIXEL, 14, 6, "sparkle");
const clouds = TH.rain ? [] : [0, 1, 2, 3, 4].map((i) => ({ s: sprite(ART.cloud(i + 3), -55), x: Math.random() * LW, y: 20 + Math.random() * 90, v: 3 + Math.random() * 5 }));
const waterTops = [];
for (let ty = 1; ty < L.H; ty++) for (let tx = 0; tx < L.W; tx++) if (L.grid[ty][tx] === "W" && L.grid[ty - 1][tx] !== "W") waterTops.push([tx, ty]);
const tint = (s, rgb) => s.tex.setColor(new Color(...rgb));
let flashT = 0;
function spawnAmbient(a) {
  const left = camX - viewW / 2, top = camY - viewH / 2;
  a.t = 0; a.ph = Math.random() * 6.28;
  if (a.kind === "leaf") {
    Object.assign(a, { x: left + Math.random() * viewW * 1.2, y: top - 10, vx: -(10 + Math.random() * 15) * (TH.wind ? 3 : 1), vy: 12 + Math.random() * 10, life: 12 });
    const base = TH.leaves.match(/\w\w/g).map((h) => parseInt(h, 16));
    tint(a.s, base.map((c) => Math.min(255, c + Math.floor((Math.random() - 0.5) * 60))));
  } else if (a.kind === "butterfly") {
    Object.assign(a, { x: left + Math.random() * viewW, y: top + viewH * (0.3 + Math.random() * 0.4), vx: (Math.random() - 0.5) * 30, vy: 0, life: 10 });
    tint(a.s, [[255, 170, 200], [255, 230, 110], [170, 210, 255], [255, 255, 255]][Math.floor(Math.random() * 4)]);
  } else if (a.kind === "firefly") {
    Object.assign(a, { x: left + Math.random() * viewW, y: top + viewH * (0.35 + Math.random() * 0.6), vx: 0, vy: 0, life: 5 + Math.random() * 5 });
    tint(a.s, [255, 240, 140]);
  } else if (a.kind === "bird") {
    const dir = Math.random() < 0.5 ? 1 : -1;
    Object.assign(a, { x: dir > 0 ? left - 20 : left + viewW + 20, y: top + 15 + Math.random() * 50, vx: dir * (35 + Math.random() * 20), vy: 0, life: 14 });
    a.s.flip(dir < 0);
  } else if (a.kind === "rain") {
    Object.assign(a, { x: left - 40 + Math.random() * (viewW + 120), y: top - Math.random() * viewH, vx: -60, vy: 380 + Math.random() * 80, life: 99 });
    a.s.go.transform.rotation = -0.15;
    tint(a.s, [200, 220, 255, 170]);
  } else if (a.kind === "star") {
    Object.assign(a, { ox: Math.random() * viewW, oy: Math.random() * viewH * 0.55, life: 1e9 });
    tint(a.s, [255, 250, 220]);
  } else if (a.kind === "sparkle") {
    const vis = waterTops.filter(([tx]) => tx * T > left && tx * T < left + viewW);
    if (!vis.length) { a.life = 0.5; a.x = -1e5; return; }
    const [tx, ty] = vis[Math.floor(Math.random() * vis.length)];
    Object.assign(a, { x: tx * T + Math.random() * T, y: ty * T + 1 + Math.random() * 3, vx: 0, vy: 0, life: 0.4 + Math.random() * 0.5 });
    tint(a.s, [255, 255, 255]);
  }
}
function updateAmbient(dt) {
  ambient.forEach((a) => {
    a.life -= dt; a.t = (a.t || 0) + dt;
    if (a.life <= 0) {
      if (a.kind === "bird" && Math.random() > dt * 0.25) { a.s.hide(); return; }
      if (a.kind === "sparkle" && Math.random() > dt * 3) { a.s.hide(); return; }
      spawnAmbient(a);
    }
    if (a.kind === "leaf") { a.x += (a.vx + Math.sin(a.t * 2 + a.ph) * 12) * dt; a.y += a.vy * dt; a.s.frame(Math.floor(a.t * 3 + a.ph) % 2); }
    else if (a.kind === "butterfly") { a.x += (a.vx + Math.sin(a.t * 1.3 + a.ph) * 18) * dt; a.y += Math.sin(a.t * 2.1 + a.ph) * 14 * dt; a.s.frame(Math.floor(a.t * 8) % 2); a.s.flip(a.vx < 0); }
    else if (a.kind === "firefly") {
      a.x += Math.sin(a.t * 0.7 + a.ph) * 8 * dt; a.y += Math.cos(a.t * 0.9 + a.ph) * 6 * dt;
      const glow = 0.5 + 0.5 * Math.sin(a.t * 3 + a.ph);
      a.s.tex.setColor(new Color(255, 240, 140, Math.round(60 + 195 * glow)));
    } else if (a.kind === "bird") { a.x += a.vx * dt; a.y += Math.sin(a.t * 2) * 4 * dt; a.s.frame(Math.floor(a.t * 5) % 2); }
    else if (a.kind === "rain") {
      a.x += a.vx * dt; a.y += a.vy * dt;
      const hit = solidTile(Math.floor(a.x / T), Math.floor(a.y / T)) || tileAt(Math.floor(a.x / T), Math.floor(a.y / T)) === "W";
      if (hit || a.y > camY + viewH / 2 + 10) {
        if (hit && Math.random() < 0.25) burst(a.x, a.y - 1, 1, [200, 220, 255], 20, 300);
        spawnAmbient(a); a.y = camY - viewH / 2 - Math.random() * 30;
      }
    } else if (a.kind === "star") {
      a.x = camX - viewW / 2 + a.ox; a.y = camY - viewH / 2 + a.oy;
      a.s.tex.setColor(new Color(255, 250, 220, Math.round(140 + 115 * Math.sin(a.t * 1.5 + a.ph))));
    } else if (a.kind === "sparkle") a.s.tex.setColor(new Color(255, 255, 255, Math.round(255 * Math.min(1, a.life * 3))));
    a.s.place(a.x, a.y);
  });
  clouds.forEach((c) => {
    c.x += c.v * dt;
    if (c.x > LW + 100) c.x = -100;
    const span = viewW + 160, rel = (((c.x - camX * 0.15) % span) + span) % span;
    c.s.place(camX - viewW / 2 - 80 + rel, camY - viewH / 2 + c.y * 0.6 + 10);
  });
  if (TH.lightning) {
    if (flashT <= 0 && Math.random() < dt * 0.05) { flashT = 0.35; setTimeout(() => sfx("thud"), 400); }
    if (flashT > 0) flashT -= dt;
    document.body.classList.toggle("flash", flashT > 0.2 || (flashT > 0 && flashT < 0.1));
  }
}

// ---------- Characters ----------
function makeChar(kind, art, w, h, pad, z) {
  return { kind, art, s: sprite(art, z), w, h, pad, x: 0, y: 0, vx: 0, vy: 0, onGround: false, ground: null,
    facing: 1, air: 0, inWater: false, anim: 0, dead: 0, lastDx: 0, lastDy: 0, isChar: true,
    atk: 0, atkCd: 0, dash: 0, dashCd: 0, canDash: true, slam: false, swipe: sprite(ART.SWIPE, 6) };
}
const otter = makeChar("otter", ART.OTTER, 14, 11, 0, 3);
otter.pebble = sprite(ART.PEBBLE, 4); otter.idle = 0; // otters keep a favourite pebble and juggle it
let pebbleHolder = null; // set after both animals exist
let pawsT = 0;
const fox = makeChar("fox", ART.FOX, 12, 13, 1, 2);
const bear = makeChar("bear", ART.BEAR, 14, 12, -1, 1);
Object.assign(bear, { mode: "follow", target: otter, stuck: 0, dig: 0, sendJumps: 0, blockT: 0, petT: 0 });
const players = [otter, fox];
pebbleHolder = otter;
fox.idle = 0;
const SPEC = {
  otter: { speed: 80, jump: 292, air: 0 }, // ~47px: clears 2-tile steps comfortably, not 3
  fox: { speed: 88, jump: 268, air: 1, air2: 262 },
  bear: { speed: 95, jump: 290 },
};

let cpIdx = 0, deaths = 0;
// puzzle state is snapshotted at each checkpoint, so "Back to checkpoint" can
// restore the section exactly as it was reached (crates, levers, gates,
// bridges and platforms) instead of only rewinding a few of them.
const sectionSnaps = [];
function spawnAt(c, tx) { c.x = tx * T + 1; c.y = groundY(tx) - c.h; c.vx = c.vy = 0; c.ground = null; c.dash = 0; c.slam = false; }
function respawn(c) {
  const tx = L.checkpoints[cpIdx].tx + (c === otter ? 0 : c === fox ? 1 : 2);
  burst(c.x + c.w / 2, c.y + c.h / 2, 14, [255, 255, 255]);
  spawnAt(c, tx);
  c.dead = 0.8; deaths++;
  L.items.forEach((it) => { if (it.carrier === c) { it.carrier = null; it.x = it.hx; it.y = it.hy; } });
}
spawnAt(otter, L.spawn); spawnAt(fox, L.spawn + 2); spawnAt(bear, L.spawn + 4);
snapSection();

// ---------- Puzzle state ----------
function channel(ch) {
  return L.plates.filter((p) => p.ch === ch && p.down).length + L.levers.filter((l) => l.ch === ch && l.on).length;
}
function dynSolids() {
  const out = [];
  L.gates.forEach((g) => g.open < 0.5 && out.push(g));
  L.flaps.forEach((f) => out.push(f));
  L.bridges.forEach((b) => b.rise > 0.9 && out.push(b));
  L.movers.forEach((m) => out.push(m));
  L.blocks.forEach((b) => out.push(b));
  return out;
}

// Move one axis, resolve against tiles + rects. Returns what we hit (or null).
function move(b, d, axis, rects) {
  if (!d) return null;
  if (axis === "x") b.x += d; else b.y += d;
  let hit = null;
  const x0 = Math.floor(b.x / T), x1 = Math.floor((b.x + b.w - 0.001) / T);
  const y0 = Math.floor(b.y / T), y1 = Math.floor((b.y + b.h - 0.001) / T);
  for (let ty = y0; ty <= y1; ty++)
    for (let tx = x0; tx <= x1; tx++) {
      if (!solidTile(tx, ty, b)) continue;
      if (axis === "x") b.x = d > 0 ? Math.min(b.x, tx * T - b.w) : Math.max(b.x, (tx + 1) * T);
      else b.y = d > 0 ? Math.min(b.y, ty * T - b.h) : Math.max(b.y, (ty + 1) * T);
      hit = "tile";
    }
  for (const r of rects) {
    if (r === b || !overlaps(b, r)) continue;
    // riding a rising platform leaves a sliver of overlap: that's floor contact, not a wall
    if (axis === "x" && Math.min(b.y + b.h - r.y, r.y + r.h - b.y) < 1) continue;
    // ...and a sub-pixel corner is not something to stand on
    if (axis === "y" && Math.min(b.x + b.w - r.x, r.x + r.w - b.x) < 1) continue;
    if (axis === "x") b.x = d > 0 ? r.x - b.w : r.x + r.w;
    else b.y = d > 0 ? r.y - b.h : r.y + r.h;
    hit = r;
  }
  return hit;
}

const tileUnder = (c, fx) => tileAt(Math.floor((c.x + c.w * fx) / T), Math.floor((c.y + c.h + 1) / T));
function inWaterAt(b) { return tileAt(Math.floor((b.x + b.w / 2) / T), Math.floor((b.y + b.h * 0.6) / T)) === "W"; }
let clock = 0;
const spikesUp = (tx) => ((clock + (tx % 2) * 1.1) % 2.2) < 1.1;
function onThorns(b) {
  const tx = Math.floor((b.x + b.w / 2) / T), c = tileAt(tx, Math.floor((b.y + b.h - 2) / T));
  return c === "^" || (c === "T" && spikesUp(tx));
}

function physicsStep(c, dt, wantX, rects) {
  if (c.dash > 0) { c.dash -= dt; c.vy = 0; wantX = c.facing * 220; }
  else {
    const G = c.inWater ? 120 : 900;
    c.vy = Math.min(c.vy + G * dt, c.inWater ? 90 : c.slam ? 560 : 420);
  }
  const px = c.x;
  if (c.conv) wantX += c.conv;
  if (c.ground && c.ground.lastDx !== undefined) {
    move(c, c.ground.lastDx, "x", rects);
    move(c, c.ground.lastDy, "y", rects);
  }
  let hx = move(c, wantX * dt, "x", rects);
  // step up small lips (lift platforms, bridge edges) instead of stopping dead
  if (hx && hx !== "tile" && c.onGround && hx.y >= c.y + c.h - 9 && hx.y < c.y + c.h) {
    c.y = hx.y - c.h;
    hx = move(c, wantX * dt, "x", rects);
  }
  const prevBottom = c.y + c.h;
  const yRects = c === bear ? rects
    : rects.concat(players.filter((o) => o !== c && c.vy > 0 && prevBottom <= o.y + 1 && o.dead <= 0));
  c.onGround = false;
  const vyWas = c.vy;
  const hy = move(c, c.vy * dt, "y", yRects);
  if (hy) {
    c.vy = 0;
    if (vyWas > 0) {
      if (c.isChar && vyWas > 180 && !c.onGround) burst(c.x + c.w / 2, c.y + c.h, 4, [230, 215, 190], 25, 60);
      c.onGround = true; c.ground = hy === "tile" ? null : hy; c.air = 0; c.canDash = true;
      if (c.slam) slamImpact(c);
      if (hy === "tile") landedOnTiles(c); else { c.conv = 0; c.ice = false; }
    }
  } else c.ground = null;
  if (!c.onGround) { c.conv = 0; c.ice = false; }
  c.x = Math.min(Math.max(c.x, 0), LW - c.w); // never leave the level sideways
  c.lastDx = c.x - px;
  return hx;
}

function landedOnTiles(c) {
  const under = tileUnder(c, 0.5);
  c.conv = under === ">" ? 45 : under === "<" ? -45 : 0;
  c.ice = under === "I";
  for (const fx of [0.1, 0.9]) {
    const sp = special.get(`${Math.floor((c.x + c.w * fx) / T)},${Math.floor((c.y + c.h + 1) / T)}`);
    if (sp && sp.ch === "C" && !sp.broken && sp.t === 0) sp.t = 0.001;
  }
  if (c.isChar && [0.15, 0.5, 0.85].some((fx) => tileUnder(c, fx) === "M")) { // bounce mushroom (either foot)
    c.vy = -430; c.onGround = false; c.air = 0; sfx("bounce");
    burst(c.x + c.w / 2, c.y + c.h, 8, [255, 120, 130], 40);
  }
}

function slamImpact(c) {
  c.slam = false;
  shakeT = 0.25;
  sfx("slam"); rumble(c.kind, 0.55, 0.3, 120);
  burst(c.x + c.w / 2, c.y + c.h, 16, [220, 200, 170], 90);
  const ty = Math.floor((c.y + c.h + 1) / T);
  let broke = false;
  for (const tx0 of [Math.floor((c.x + 2) / T), Math.floor((c.x + c.w - 2) / T)]) {
    if (tileAt(tx0, ty) !== "X") continue;
    for (let tx = tx0; tileAt(tx, ty) === "X"; tx--) destroyTile(tx, ty);
    for (let tx = tx0 + 1; tileAt(tx, ty) === "X"; tx++) destroyTile(tx, ty);
    broke = true;
  }
  if (broke) { toast("CRACK! The rock shatters!", 1.5); sfx("crack"); }
  enemies.forEach((e) => { if (e.alive && Math.abs(e.x - c.x) < 34 && Math.abs(e.y - c.y) < 20) killEnemy(e); });
}

function killEnemy(e) {
  e.alive = false; e.s.hide(); sfx("pop");
  burst(e.x + 6, e.y + 3, 10, [215, 120, 170], 50);
}

function updatePlayer(c, dt, rects) {
  const spec = SPEC[c.kind];
  if (c.dead > 0) c.dead -= dt;
  const st = stick(c.kind);
  const py = c.y;
  c.inWater = inWaterAt(c);
  if (c.inWater && c.kind === "fox") {
    burst(c.x + 6, c.y, 12, [120, 200, 255]);
    toast("Splash! Red pandas can't swim. Maybe there's another way across?"); sfx("splash");
    return respawn(c);
  }
  if (onThorns(c) || c.y > LH + 40) { toast("Ouch!", 1.2); sfx("hurt"); rumble(c.kind, 0.45, 0.25, 140); return respawn(c); }

  let wantX = st.x * spec.speed;
  const other = c === otter ? fox : otter;
  const maxSep = viewW - 40; // couch co-op leash: stay on the same screen
  if (Math.abs(c.x + wantX * dt - other.x) > maxSep && Math.sign(wantX) === Math.sign(c.x - other.x)) wantX = 0;
  if (c.onGround && c.ice) { // slippery: speed changes slowly
    c.vx += Math.max(-200 * dt, Math.min(200 * dt, wantX - c.vx));
    wantX = c.vx;
  } else c.vx = wantX;
  if (st.x && c.dash <= 0) c.facing = Math.sign(st.x);
  c.atk -= dt; c.atkCd -= dt; c.dashCd -= dt;

  if (c.inWater) {
    c.slam = false; c.dash = 0;
    c.vy += st.y * 500 * dt;
    c.vy *= 0.94;
    const atSurface = tileAt(Math.floor((c.x + c.w / 2) / T), Math.floor((c.y - 2) / T)) !== "W";
    if (pressed(c.kind, "jump")) { c.vy = atSurface ? -spec.jump : c.vy - 90; sfx(atSurface ? "jump" : "splash"); }
    if (Math.random() < 0.05) burst(c.x + c.w / 2, c.y, 1, [220, 240, 255], 10, -40);
  } else if (pressed(c.kind, "jump")) {
    if (c.onGround) { c.vy = -spec.jump; c.onGround = false; c.ground = null; sfx("jump"); }
    else if (spec.air && c.air < spec.air) { c.vy = -spec.air2; c.air++; sfx("double"); burst(c.x + c.w / 2, c.y + c.h, 6, [255, 240, 220], 30); }
  }

  // special abilities: otter ground-pound, fox air-dash
  if (pressed(c.kind, "special") && !c.inWater) {
    if (c.kind === "otter") {
      if (!c.onGround && !c.slam) { c.slam = true; c.vy = 520; }
      else if (c.onGround) toast("Jump first, then R2 in mid-air to slam!", 1.5);
    } else if (c.canDash && c.dashCd <= 0) {
      c.dash = 0.22; c.dashCd = 0.45; c.canDash = c.onGround; sfx("dash");
      burst(c.x + c.w / 2, c.y + c.h / 2, 8, [255, 170, 110], 30, 0);
    }
  }
  if (c.dash > 0 && Math.random() < 0.6) burst(c.x + c.w / 2 - c.facing * 6, c.y + c.h / 2, 1, [255, 150, 90], 5, 0);

  // attack: swipe in front, cuts brambles and bonks beetles
  if (pressed(c.kind, "attack") && c.atkCd <= 0) {
    c.atk = 0.15; c.atkCd = 0.3; sfx("swipe");
    const hb = { x: c.facing > 0 ? c.x + c.w - 2 : c.x - 14, y: c.y - 3, w: 16, h: c.h + 6 };
    enemies.forEach((e) => e.alive && overlaps(hb, e) && killEnemy(e));
    for (let ty = Math.floor(hb.y / T); ty <= Math.floor((hb.y + hb.h) / T); ty++)
      for (let tx = Math.floor(hb.x / T); tx <= Math.floor((hb.x + hb.w) / T); tx++)
        if (tileAt(tx, ty) === "B") destroyTile(tx, ty);
  }

  const hit = physicsStep(c, dt, wantX, rects);
  if (hit && hit.pushers) {
    hit.pushers[c.kind] = Math.sign(wantX);
    if (solo) hit.pushers[c.kind === "otter" ? "fox" : "otter"] = Math.sign(wantX);
  }
  c.lastDy = c.y - py;

  // interactions
  if (pressed(c.kind, "use")) {
    const lv = L.levers.find((l) => overlaps(c, l));
    if (lv) useLever(lv);
    else if (Math.abs(bear.x - c.x) < 36 && Math.abs(bear.y - c.y) < 24) {
      Object.assign(bear, { mode: "send", sendDir: c.facing, sendJumps: 0, blockT: 0 });
      bubble(pick(["Go, Bear! 🐾", "Go get it, buddy!", "Woof! *zooms*"])); sfx("woof");
    }
  }
  if (pressed(c.kind, "call")) callBear(c);
  if (pressed(c.kind, "love")) {
    const partnerClose = Math.abs(c.x - other.x) < 26 && Math.abs(c.y - other.y) < 16 && other.dead <= 0;
    if (Math.abs(bear.x - c.x) < 28 && Math.abs(bear.y - c.y) < 20 && !partnerClose) petBear(c);
    else if (partnerClose) cuddle(c, other);
    else if (c.onGround && !c.roll) { // roll over!
      c.roll = 0.7; c.vy = -120; sfx("pet");
      heart(c.x + c.w / 2, c.y - 6);
      if (c.kind === "fox") bubble(pick(["*happy red panda roll*", "*flops over adorably*", "*tumbles* ♥"]));
    }
    else {
      heart(c.x + c.w / 2, c.y - 4); sfx("heart");
      if (Math.abs(c.x - other.x) < 20 && Math.abs(c.y - other.y) < 16) { heart(other.x + other.w / 2, other.y - 8); heart((c.x + other.x) / 2, c.y - 14); }
    }
  }
  if (pressed(c.kind, "reset")) respawn(c);

  // animation
  c.anim += Math.abs(c.lastDx) * 0.12;
  const f = c.inWater ? 3 : !c.onGround ? 3 : Math.abs(wantX) > 5 ? 1 + (Math.floor(c.anim) % 2) : 0;
  c.s.frame(f);
  c.s.flip(c.facing < 0);
  const blink = c.dead > 0 && Math.floor(c.dead * 12) % 2;
  if (blink) c.s.hide(); else c.s.place(c.x + c.w / 2, c.y + c.h - c.art.h / 2 + (c.inWater ? 2 : 0));
  // roll-over spin
  if (c.roll > 0) { c.roll -= dt; c.s.go.transform.rotation = -c.facing * (1 - Math.max(0, c.roll) / 0.7) * Math.PI * 2; }
  else if (c.roll !== undefined) { c.s.go.transform.rotation = 0; c.roll = 0; }
  // whoever holds the pebble juggles it when idle (and carries it on their back otherwise)
  const still = c.onGround && !c.inWater && Math.abs(wantX) < 5 && c.dead <= 0;
  c.idle = still ? c.idle + dt : 0;
  if (pebbleHolder === c) {
    if (c.idle > 2.5) {
      const ph = (c.idle * 2.2) % 1, h = Math.sin(ph * Math.PI) * 10;
      if (ph < c.lastPh) sfx("tick");
      c.lastPh = ph;
      otter.pebble.place(c.x + c.w / 2 + c.facing * 4, c.y - 2 - h);
    } else if (c.kind === "fox") otter.pebble.place(c.x + c.w / 2 - c.facing * 2, c.y - 1);
    else otter.pebble.hide();
  }
  if (c.atk > 0) { c.swipe.flip(c.facing < 0); c.swipe.place(c.x + c.w / 2 + c.facing * 12, c.y + c.h / 2 - 1); }
  else c.swipe.hide();
}

function useLever(lv) {
  if (lv.kind === "lever") lv.on = !lv.on;
  else if (lv.timer) { lv.on = true; lv.t = lv.timer; }
  else if (lv.sync && !lv.on) lv.arm = 0.6;
  burst(lv.x + 8, lv.y + 8, 8, [255, 230, 120], 40);
  sfx("lever");
}

// ---------- Otter & red panda cuddles ----------
function cuddle(c, other) {
  c.facing = Math.sign(other.x - c.x) || 1; other.facing = -c.facing;
  c.vy = -90; other.vy = -90; sfx("pet");
  for (let i = 0; i < 4; i++) heart((c.x + other.x) / 2 + 7 + (Math.random() - 0.5) * 16, c.y - 6 - i * 3);
  if (pebbleHolder === c) { // gift the favourite pebble
    pebbleHolder = other;
    toast(c.kind === "otter" ? "The otter gave the red panda their favorite pebble! 🥹" : "The red panda gave the pebble back to the otter ♥", 2.5);
  } else toast(pick(["*nuzzle nuzzle* ♥", "*boop!*", "*cozy cuddle*", "*nose kiss* ♥"]), 1.5);
}

// ---------- Bear ----------
function callBear(c) {
  const near = Math.abs(bear.x - c.x) < 40 && Math.abs(bear.y - c.y) < 24;
  if (bear.mode === "follow" && bear.target === c && near) {
    bear.mode = "stay"; bubble("*sits*  Good boy, Bear!"); sfx("pet");
  } else {
    bear.mode = "follow"; bear.target = c; bubble("Woof! 🐾"); sfx("woof");
  }
}
function petBear(c) {
  bear.petT = 1.3; bear.facing = Math.sign(c.x - bear.x) || 1;
  for (let i = 0; i < 3; i++) heart(bear.x + 7 + (i - 1) * 6, bear.y - 4 - i * 3);
  sfx("pet");
  bubble(pick(["*happy tail wags*", "*leans into pets*", "*rolls over for belly rubs*", "Bear loves you! ♥", "*doodle zoomies*"]));
}
function bearToSafety(msg) {
  sfx("whimper");
  burst(bear.x + 7, bear.y + 6, 12, [120, 200, 255]);
  spawnAt(bear, L.checkpoints[cpIdx].tx + 2);
  bear.mode = "follow";
  if (msg) bubble(msg);
}
function updateBear(dt, rects) {
  const b = bear, t = b.target;
  rects = rects.filter((r) => !r.flap); // only Bear fits through doggy doors
  let wantX = 0;
  b.petT -= dt;
  if (b.petT > 0) wantX = 0;
  else if (b.mode === "follow") {
    const dx = t.x - t.facing * 18 - b.x;
    const dist = Math.hypot(t.x - b.x, t.y - b.y);
    if (Math.abs(dx) > 10) wantX = Math.sign(dx) * SPEC.bear.speed * Math.min(1, Math.abs(dx) / 30);
    b.stuck = dist > 70 ? b.stuck + dt : 0;
    if (dist > 260 || b.stuck > 2.5) { // Bear catches up (but never into water)
      burst(b.x + 7, b.y + 6, 12, [240, 240, 240]);
      if (t.inWater || !t.onGround || inWaterAt(t)) spawnAt(b, L.checkpoints[cpIdx].tx + 2);
      else { b.x = t.x; b.y = t.y + t.h - b.h; b.vx = b.vy = 0; }
      b.stuck = 0;
      burst(b.x + 7, b.y + 6, 12, [240, 240, 240]);
    }
  } else if (b.mode === "send") wantX = b.sendDir * SPEC.bear.speed;

  // Bear is scared of water and won't walk off big drops
  if (wantX && b.onGround) {
    const ahead = Math.floor((b.x + b.w / 2 + Math.sign(wantX) * 12) / T), feet = Math.floor((b.y + b.h + 2) / T);
    // lifts, bridges and crates count as floor too
    const floorAt = (tx, ty) => solidTile(tx, ty) || rects.some((r) => overlaps({ x: tx * T + 2, y: ty * T, w: 12, h: T }, r));
    let drop = 0; while (drop < 6 && !floorAt(ahead, feet + drop) && tileAt(ahead, feet + drop) !== "W") drop++;
    const wet = tileAt(ahead, feet + drop) === "W";
    // a little gap with floor just beyond: hop it
    const dir = Math.sign(wantX), hopGap = [1, 2].some((k) => floorAt(ahead + dir * k, feet) && !floorAt(ahead + dir * k, feet - 1));
    if ((wet || drop >= 6) && hopGap) b.vy = -SPEC.bear.jump;
    else if (wet || drop >= 6) {
      if (wet && Math.random() < 0.004) bubble(pick(["*whimpers* Bear doesn't like water...", "Bear won't go in the water!"]));
      wantX = 0;
      if (b.mode === "send") { b.mode = "stay"; bubble(wet ? "*refuses to go near the water*" : "*sits at the edge*"); }
    }
  }

  const hit = physicsStep(b, dt, wantX, rects);
  if (wantX && hit) {
    // dig through soft dirt in front of him
    const fx = Math.floor((wantX > 0 ? b.x + b.w + 1 : b.x - 1) / T);
    const dirt = [Math.floor(b.y / T), Math.floor((b.y + b.h - 1) / T)].filter((ty) => tileAt(fx, ty) === "D");
    if (dirt.length) {
      b.dig += dt;
      if (Math.random() < 0.3) burst(b.x + b.w / 2 + Math.sign(wantX) * 8, b.y + 8, 1, [176, 122, 74], 40);
      if (Math.random() < 0.02) sfx("dig");
      if (b.dig > 0.4) { dirt.forEach((ty) => destroyTile(fx, ty)); b.dig = 0; if (Math.random() < 0.5) bubble("*dig dig dig*"); }
    } else if (b.onGround) {
      if (b.mode === "follow") b.vy = -SPEC.bear.jump;
      else if (b.mode === "send") {
        if (b.sendJumps < 1) { b.vy = -SPEC.bear.jump; b.sendJumps++; }
        else if ((b.blockT += dt) > 0.25) { b.mode = "stay"; bubble("*sits* Woof!"); }
      }
    }
  }
  // hop up after them (but not after someone riding a lift or scale: he'd just bounce off it)
  if (b.mode === "follow" && b.onGround && t.y < b.y - 20 && Math.abs(t.x - b.x) < 30 && t.onGround && !L.movers.includes(t.ground)) b.vy = -SPEC.bear.jump;
  if (inWaterAt(b)) bearToSafety("Yelp! Bear hates water! 💦");
  else if (onThorns(b) || b.y > LH + 40) bearToSafety("Yip!");
  if (wantX) b.facing = Math.sign(wantX);
  b.anim += Math.abs(b.lastDx) * 0.15;
  const f = b.petT > 0 ? (Math.floor(b.petT * 8) % 2 ? 3 : 0) : b.mode === "stay" ? 3 : wantX ? 1 + (Math.floor(b.anim) % 2) : 0;
  b.s.frame(f);
  b.s.flip(b.facing < 0);
  b.s.place(b.x + b.w / 2, b.y + b.h - b.art.h / 2);
}

// ---------- Enemies ----------
function updateEnemies(dt, rects) {
  enemies.forEach((e) => {
    if (!e.alive) return;
    e.vy = Math.min(e.vy + 900 * dt, 400);
    const hx = move(e, e.dir * 22 * dt, "x", rects);
    if (move(e, e.vy * dt, "y", rects)) e.vy = 0;
    const ahead = Math.floor((e.x + (e.dir > 0 ? e.w + 1 : -1)) / T), below = Math.floor((e.y + e.h + 2) / T);
    if (hx || !solidTile(ahead, below)) e.dir *= -1;
    if (e.y > LH) e.alive = false;
    for (const p of players) {
      if (p.dead > 0 || !overlaps(p, e)) continue;
      if (p.dash > 0 || (p.vy > 60 && p.y + p.h - e.y < 6)) { killEnemy(e); p.vy = -180; }
      else { // pinch: knock back + brief invincibility (no checkpoint loop)
        toast("Ouch! Pinched by a bramble beetle. Swipe them with ○!", 2); sfx("hurt");
        p.dead = 1.2; p.vy = -200; p.onGround = false;
        move(p, Math.sign(p.x - e.x || -e.dir) * 24, "x", rects);
      }
    }
    e.anim += dt * 6;
    e.s.frame(Math.floor(e.anim) % 2);
    e.s.flip(e.dir > 0);
    e.s.place(e.x + e.w / 2, e.y + e.h - 3.5);
  });
}

// ---------- World objects ----------
// push a crate; crates in the way get pushed too (a row of crates moves together),
// and anything sitting on top rides along. power = how many animals are pushing.
function pushBlock(b, dx, rects, power, depth) {
  if (depth > 5 || b.need > power) return 0;
  const probe = { x: b.x + dx, y: b.y + 1, w: b.w, h: b.h - 2 };
  for (const o of L.blocks) if (o !== b && overlaps(probe, o)) pushBlock(o, dx, rects, power, depth + 1);
  const x0 = b.x;
  move(b, dx, "x", rects.filter((r) => r !== b));
  const moved = b.x - x0;
  if (moved) b.nudged = 0.1; // being shoved: don't settle onto the grid yet
  if (moved) for (const o of L.blocks)
    if (o !== b && Math.abs(o.y + o.h - b.y) < 2 && o.x < b.x + b.w && o.x + o.w > b.x) pushBlock(o, moved, rects, 9, depth + 1);
  return moved;
}
// weight standing on a platform: animals count 1, crates by size (riders=true: animals only)
function weightOn(m, ridersOnly) {
  // lifts count anyone on or just above them (so hopping around doesn't drop the lift)
  const above = { x: m.x, y: m.y - 30, w: m.w, h: 31 };
  const strip = { x: m.x, y: m.y - 3, w: m.w, h: 4 };
  const loaded = L.blocks.filter((b) => overlaps(b, strip)); // crates resting on it (anyone on those counts too)
  // standing on it, or on a crate / an animal that's standing on it
  const rests = (g, n) => g === m || (!ridersOnly && loaded.includes(g)) || (!!g && g.isChar && n < 3 && rests(g.ground, n + 1));
  let w = [otter, fox, bear].filter((c) => c.dead <= 0 && (rests(c.ground, 0) || (ridersOnly && overlaps(c, above)))).length;
  if (!ridersOnly) loaded.forEach((b) => (w += b.need));
  return w;
}
let friends = 0, bones = 0, syncFailT = 0;
function updateWorld(dt, rects) {
  const bodies = [otter, fox, bear, ...L.blocks];
  L.plates.forEach((p) => {
    const zone = { x: p.x + 2, y: p.y - 4, w: p.w - 4, h: 8 };
    const was = p.down;
    const weight = bodies.reduce((w, b) => w + (overlaps(b, zone) ? b.need || 1 : 0), 0);
    if (weight > 0 && weight < p.need && !p.down && toastT <= 0) toast(`This plate needs more weight (${weight}/${p.need})`, 1.2);
    p.down = weight >= p.need;
    if (p.down && !was) { burst(p.x + 8, p.y, 4, [255, 230, 120], 25); sfx("plate"); }
    p.s.frame(p.down ? 1 : 0);
    p.s.place(p.x + p.w / 2, p.y + 2);
  });
  const groups = {};
  L.levers.forEach((l) => {
    if (l.timer && l.on && (l.t -= dt) <= 0) l.on = false;
    if (l.sync) { l.arm -= dt; (groups[l.sync] ||= []).push(l); }
    l.s.frame(l.on || l.arm > 0 ? 1 : 0);
    l.s.place(l.x + 8, l.y + 8);
  });
  Object.values(groups).forEach((g) => {
    if (g[0].on) return;
    if (g.every((l) => l.arm > 0)) { g.forEach((l) => (l.on = true)); toast("Perfect sync! 🎉"); sfx("sync"); }
    else if (g.some((l) => l.arm > 0 && l.arm <= dt * 1.5) && syncFailT <= 0) {
      toast("Not quite together! Count down out loud: 3... 2... 1... press!", 2.5); syncFailT = 1; sfx("fail");
    }
  });
  syncFailT -= dt;
  const timed = L.levers.find((l) => l.timer && l.on);
  if (timed && Math.ceil(timed.t) !== Math.ceil(timed.t + dt)) sfx("tick");
  timerEl.textContent = timed ? `⏱ ${Math.ceil(timed.t)}` : "";
  timerEl.classList.toggle("show", !!timed);

  L.gates.forEach((g) => {
    const on = channel(g.ch) >= g.need;
    if (on && g.latch && !g.latched) { g.latched = true; toast("The big gate rumbles open! 🎉"); }
    if ((on || g.latched) !== !!g.wasOn) { g.wasOn = on || g.latched; sfx("gate"); }
    // No holding the gate open by rushing into it: anyone still in the doorway when
    // the plate is released gets nudged back to the side they came from, so getting
    // through takes a partner (or Bear) standing on the plate.
    g.side ??= new Map();
    // a doggy door under the gate is Bear's way through, so he's never nudged back there
    g.flap ??= L.flaps.some((f) => f.x < g.x + g.w && f.x + f.w > g.x && Math.abs(f.y - (g.y + g.h)) < T);
    const open = on || g.latched;
    bodies.forEach((b) => {
      if (b === bear && g.flap) return;
      const mid = b.x + b.w / 2, gmid = g.x + g.w / 2;
      if (!overlaps(b, g)) { g.side.set(b, mid < gmid ? -1 : 1); return; }
      if (open) return;
      const side = g.side.get(b) ?? (mid < gmid ? -1 : 1);
      b.x = side < 0 ? g.x - b.w - 0.01 : g.x + g.w + 0.01;
      if (Math.sign(b.vx || 0) === -side) b.vx = 0;
      if (b.dash) b.dash = 0;
    });
    const target = open ? 1 : 0;
    g.open += Math.sign(target - g.open) * Math.min(Math.abs(target - g.open), dt * 3);
    // retract upward into the pillar by shrinking from the bottom
    const vis = Math.max(0, 1 - g.open);
    g.s.go.transform.scale.y = (g.h / 2) * vis;
    if (vis <= 0.01) g.s.hide(); else g.s.place(g.x + 5, g.y + (g.h * vis) / 2);
  });
  L.bridges.forEach((br) => {
    const target = channel(br.ch) > 0 ? 1 : 0;
    if (target && br.rise === 0) { toast("A log bridge floats up!"); sfx("bridge"); }
    br.rise += Math.sign(target - br.rise) * Math.min(Math.abs(target - br.rise), dt * (target ? 1.5 : 0.8));
    if (br.rise <= 0) br.s.hide(); else br.s.place(br.x + br.w / 2, br.y + br.h / 2 + (1 - br.rise) * 20);
  });
  L.movers.forEach((m) => {
    const px = m.x, py = m.y;
    let tx, ty;
    if (m.pulley !== undefined) {
      const pair = L.movers.filter((o) => o.pulley === m.pulley);
      const wA = weightOn(pair[0]), wB = weightOn(pair[1]);
      tx = m.x0; ty = m.y0 + m.side * Math.sign(wA - wB) * m.range;
    } else if (m.riders || m.load) { // lifts that need so many riders, or so much weight (crates too)
      const need = m.riders || m.load, n = weightOn(m, !m.load), up = n >= need;
      tx = m.x0; ty = up ? m.y1 : m.y0;
      if (n > 0 && !up && m.y === m.y0 && toastT <= 0) toast(m.load ? `Lift: weight ${n}/${need}` : `Lift: ${n}/${need} aboard`, 1);
    } else if (m.ch) { const on = channel(m.ch) > 0; tx = on ? m.x1 : m.x0; ty = on ? m.y1 : m.y0; }
    else {
      tx = m.dir > 0 ? m.x1 : m.x0; ty = m.dir > 0 ? m.y1 : m.y0;
      if (m.x === tx && m.y === ty && (m.pause += dt) > 0.7) { m.pause = 0; m.dir *= -1; }
    }
    const dx = tx - m.x, dy = ty - m.y, d = Math.hypot(dx, dy), step = Math.min(d, m.speed * dt);
    if (d > 0) { m.x += (dx / d) * step; m.y += (dy / d) * step; }
    m.lastDx = m.x - px; m.lastDy = m.y - py;
    m.s.place(m.x + m.w / 2, m.y + m.h / 2);
  });
  L.blocks.forEach((b) => {
    const dirs = Object.values(b.pushers).filter(Boolean);
    const dir = dirs.filter((d) => d === 1).length >= b.need ? 1 : dirs.filter((d) => d === -1).length >= b.need ? -1 : 0;
    if (dirs.length && !dir && b.need > 1 && toastT <= 0) toast("Hnnng! Too heavy for one. Push together!", 1.5);
    const px = b.x, py = b.y;
    const others = rects.filter((r) => r !== b);
    b.vy = Math.min(b.vy + 900 * dt, 400);
    if (dir) pushBlock(b, dir * (b.need > 1 ? 32 : 50) * dt, rects, dirs.filter((d) => d === dir).length, 0);
    // tip into gaps: when nothing supports the middle, snap into the gap below
    const filled = (col, row) => solidTile(col, row) || others.some((r) => overlaps({ x: col * T + 4, y: row * T + 4, w: 8, h: 8 }, r));
    const cx = Math.floor((b.x + b.w / 2) / T), below = Math.floor((b.y + b.h + 1) / T);
    // ...but never while riding a platform (a sinking pulley would otherwise shove it off)
    const onPlatform = L.movers.some((m) => b.x < m.x + m.w && b.x + b.w > m.x && m.y >= b.y + b.h - 3 && m.y <= b.y + b.h + 24);
    if (b.grounded && !onPlatform && !filled(cx, below)) { let c0 = cx; while (!filled(c0 - 1, below) && cx - c0 < 4) c0--; b.x = c0 * T; }
    // a crate left resting a hair off the grid settles onto it (so crates in gaps line up)
    else if (b.grounded && !onPlatform && !((b.nudged -= dt) > 0) && Math.abs(b.x - Math.round(b.x / T) * T) < 2) b.x = Math.round(b.x / T) * T;
    const hitY = move(b, b.vy * dt, "y", others);
    b.grounded = !!hitY && b.vy >= 0;
    if (hitY === "tile") { // crates ride conveyors too
      const u = tileAt(Math.floor((b.x + b.w / 2) / T), Math.floor((b.y + b.h + 1) / T));
      if (u === ">" || u === "<") pushBlock(b, (u === ">" ? 30 : -30) * dt, rects, 9, 0);
    }
    if (hitY) {
      if (b.vy > 200) { shakeT = 0.2; sfx("thud"); burst(b.x + b.w / 2, b.y + b.h, 14, [140, 120, 90], 70); if (b.need > 1) toast("THUD! Teamwork!", 1.5); }
      b.vy = 0;
    }
    if (b.y > LH + 40) { // fell out of the world: put it back where it started
      b.x = b.hx; b.y = b.hy; b.vy = 0;
      burst(b.x + b.w / 2, b.y + b.h / 2, 12, [255, 255, 255]);
      toast("The crate popped back to where it started.", 2);
    }
    b.lastDx = b.x - px; b.lastDy = b.y - py;
    b.pushers = {};
    b.s.place(b.x + b.w / 2, b.y + b.h / 2);
  });
  const kOn = channel("K") % 2 === 1, wOn = channel("W") % 2 === 1;
  special.forEach((sp) => {
    if (sp.ch === "F" || sp.ch === "G") { // fans: blow everyone upward in a 3-wide column
      const on = sp.ch === "F" ? !wOn : wOn;
      sp.s.frame(on ? Math.floor(clock * 12) % 2 : 0);
      sp.s.tex.setColor(new Color(255, 255, 255, on ? 255 : 120));
      if (!on) return;
      const col = { x: (sp.tx - 1) * T, y: (sp.ty - 9) * T, w: 3 * T, h: 9 * T };
      [otter, fox, bear].forEach((c) => { if (overlaps(c, col)) { c.vy = Math.max(c.vy - 2600 * dt, -160); c.slam = false; } });
      if (Math.random() < dt * 8) burst(sp.tx * T + 2 + Math.random() * 12, sp.ty * T, 1, [220, 240, 255], 4, -260);
      return;
    }
    if (sp.ch === "<" || sp.ch === ">") { sp.s.frame(Math.floor(clock * 6) % 2); return; }
    if (sp.ch === "T") { sp.s.frame(spikesUp(sp.tx) ? 0 : 1); return; }
    if (sp.ch === "I") return;
    if (sp.ch === "r" || sp.ch === "u") {
      const want = sp.ch === "r" ? !kOn : kOn;
      if (want !== sp.solid) {
        const r = { x: sp.tx * T, y: sp.ty * T, w: T, h: T };
        if (!want || ![otter, fox, bear, ...L.blocks].some((c) => overlaps(c, r))) {
          sp.solid = want;
          sp.s.tex.setColor(new Color(255, 255, 255, want ? 255 : 60));
        }
      }
      return;
    }
    if (sp.ch !== "C") return;
    if (sp.t > 0 && !sp.broken) {
      sp.t += dt;
      sp.s.place(sp.tx * T + 8 + (Math.random() - 0.5) * 2, sp.ty * T + 8);
      if (sp.t > 0.55) { sfx("crumble"); sp.broken = true; sp.s.hide(); sp.back = 3; burst(sp.tx * T + 8, sp.ty * T + 8, 6, [199, 176, 138], 30); }
    } else if (sp.broken && (sp.back -= dt) <= 0) {
      const r = { x: sp.tx * T, y: sp.ty * T, w: T, h: T };
      if (![otter, fox, bear].some((c) => overlaps(c, r))) { sp.broken = false; sp.t = 0; sp.s.place(sp.tx * T + 8, sp.ty * T + 8); }
    }
  });
  const carried = {};
  L.items.forEach((it) => {
    if (it.done) {
      if (it.kind === "bone") return;
      const n = it.npc;
      it.s.place(n.x + 12, n.y - it.h / 2 - Math.abs(Math.sin(performance.now() / 250)) * 3);
      return;
    }
    if (!it.carrier) {
      const p = players.find((p) => p.dead <= 0 && overlaps(p, it));
      if (p) {
        it.carrier = p; sfx("pickup");
        toast(it.kind === "key" ? `The ${NAME[p.kind]} grabbed the key! 🔑`
          : it.kind === "bone" ? "A bone! Bear's tail is already wagging... bring it to him!"
          : it.art === "BALL" || it.art === "CARROT" ? `The ${NAME[p.kind]} picked it up. Bring it back!`
          : `The ${NAME[p.kind]} is carrying the little one. Take them home!`);
      }
    }
    if (it.carrier) {
      const c = it.carrier, k = (carried[c.kind] = (carried[c.kind] || 0) + 1) - 1;
      it.x += (c.x + c.w / 2 - it.w / 2 - it.x) * Math.min(1, dt * 10);
      it.y += (c.y - it.h - 1 - k * 8 - it.y) * Math.min(1, dt * 10);
      if (it.kind === "bone" && Math.abs(c.x - bear.x) < 24 && Math.abs(c.y - bear.y) < 20) {
        it.done = true; it.carrier = null; it.s.hide(); bones++;
        bear.petT = 2.2; sfx("crunch"); setTimeout(() => sfx("woof"), 700);
        bubble(pick(["*CRUNCH CRUNCH* Best. Day. Ever!", "A BONE!! *happiest boy*", "*chomps happily* ♥"]));
        for (let i = 0; i < 6; i++) heart(bear.x + 7 + (Math.random() - 0.5) * 16, bear.y - 6 - i * 2);
        return;
      }
      if (it.npc && overlaps(c, it.npc.zone)) {
        it.done = true; it.carrier = null; it.npc.helped = true; friends++; sfx("friend");
        if (it.npc.art === "RIGBY") npcBubble(it.npc, "ARF ARF ARF!! 🎾");
        toast(`${it.npc.name}: "${it.npc.thanks}"`, 3.5);
        for (let i = 0; i < 5; i++) heart(it.npc.x + (Math.random() - 0.5) * 20, it.npc.y - 16);
      }
    }
    it.s.place(it.x + it.w / 2, it.y + it.h / 2 + (it.carrier ? 0 : Math.sin(performance.now() / 300) * 1.5));
  });
  L.npcs.forEach((n) => {
    const near = players.reduce((a, p) => (Math.abs(p.x - n.x) < Math.abs(a.x - n.x) ? p : a));
    const close = players.some((p) => Math.abs(p.x - n.x) < 56 && Math.abs(p.y - n.y) < 48);
    if (n.art === "RIGBY" && close !== !!n.close) { // Rigby barks hello and goodbye
      sfx("arf"); setTimeout(() => sfx("arf"), 160);
      npcBubble(n, close ? pick(["Arf! Arf! Hi friends!", "ARF! New friends!!", "Arf arf! 🐾"]) : pick(["Arf! Aww, bye!", "Arf... come back soon!", "Arf arf! Bye bye!"]));
    }
    n.close = close;
    if (n.s.art.n > 1) n.s.frame(n.helped || close ? Math.floor(performance.now() / 180) % 2 : 0);
    n.s.flip(near.x < n.x);
    n.s.place(n.x, n.y - n.s.art.h / 2 - (n.helped ? Math.abs(Math.sin(performance.now() / 200)) * 2 : 0));
  });
}

// ---------- Camera ----------
let camX = 0, camY = 0;
function updateCamera(dt, snap) {
  // A viewport wider than the level inverts the min/max clamp and parks the camera outside it.
  const tx = viewW >= LW ? LW / 2 : Math.min(Math.max((otter.x + fox.x) / 2 + 7, viewW / 2), LW - viewW / 2);
  const ty = viewH >= LH ? LH / 2 : Math.min(Math.max((otter.y + fox.y) / 2 - 30, viewH / 2), LH - viewH / 2);
  const k = snap ? 1 : Math.min(1, dt * 4);
  camX += (tx - camX) * k; camY += (ty - camY) * k;
  const sh = shakeT > 0 ? ((shakeT -= dt), settings.shake ? 3 : 0) : 0;
  emerald.camera.transform.position.x = -camX + (Math.random() - 0.5) * sh;
  emerald.camera.transform.position.y = camY + (Math.random() - 0.5) * sh;
  sky.go.transform.scale.x = viewW / 2 + 4; sky.go.transform.scale.y = viewH / 2 + 4;
  sky.place(camX, camY);
  far.place(LW / 2 + (camX - LW / 2) * 0.8, camY * 0.85 + 10);
  mid.place(LW / 2 + (camX - LW / 2) * 0.55, camY * 0.6 + 70);
}
const toScreen = (x, y) => [window.innerWidth / 2 + (x - camX) * Z, window.innerHeight / 2 + (y - camY) * Z];

// ---------- Game flow ----------
// Screen flow is a small state machine. `go(next)` is the only place `state` changes:
// it checks the move is allowed and shows/hides each screen's overlay card.
//   splash -> who -> title -> play <-> pause, play -> win (win can also pause).
// "pause" layers over the screen it interrupted and returns to it on resume.
const FLOW = {
  splash: { card: "splash", next: ["who"] },
  who: { card: "who", next: ["title"] },
  title: { card: "title", next: ["play"] },
  play: { card: null, next: ["pause", "win"] },
  pause: { card: "pause", next: ["play", "win"] },
  win: { card: "win", next: ["pause"] },
};
let state = hp.has("go") ? "play" : "splash", winT = 0, sel = chapter, prevState = "play";
function go(next) {
  if (next === state) return;
  if (!FLOW[state].next.includes(next)) console.warn(`creekside: unexpected screen change ${state} -> ${next}`);
  const card = (st, show) => FLOW[st].card && $(FLOW[st].card).classList.toggle("hidden", !show);
  if (next === "pause") prevState = state; // keep the interrupted screen's card up underneath
  else card(state, false);
  card(next, true);
  state = next;
}
const chapEl = $("chapters");
const CH_NAMES = ["Creekside", "Mossy Hollow", "Windy Ridge", "Stormy Falls", "Lantern Caves", "Starry Summit", "Sunken Grotto", "Clockwork Mill", "Frozen Lake", "Whispering Pines", "Ember Hollow", "Thunder Peak"];
function drawWho() {
  const p1 = swapPlayers ? "fox" : "otter", p2 = swapPlayers ? "otter" : "fox";
  const label = (who) => (who === "otter" ? "Otter" : "Red panda");
  const pads = [...(navigator.getGamepads?.() || [])].filter(Boolean).length;
  $("whoP1").textContent = label(p1); $("whoP2").textContent = label(p2);
  $("whoC1").textContent = pads >= 1 ? "🎮 Controller 1" : "⌨ WASD + Space";
  $("whoC2").textContent = solo ? "⇥ Tab / L3 switches to this one" : pads >= 2 ? "🎮 Controller 2" : "⌨ Arrow keys";
  $("whoMode").textContent = solo ? "▲ ▼  One player (Tab switches character)  ·  ▲ ▼ for two players" : "▲ ▼  Two players  ·  ▲ ▼ for one player (Tab switches character)";
  $("whoKeys").textContent = solo
    ? "Keyboard: WASD + Space or arrows + . both control whoever is active · Tab switches · Esc pauses"
    : "Keyboard: WASD + Space (player 1) · Arrow keys + . (player 2) · Esc pauses";
  $("whoImg1").replaceChildren(spriteCanvas(p1 === "otter" ? "OTTER" : "FOX"));
  $("whoImg2").replaceChildren(spriteCanvas(p2 === "otter" ? "OTTER" : "FOX", true));
}
function spriteCanvas(k, flip) {
  const a = ART[k], c = document.createElement("canvas");
  c.width = a.w; c.height = a.h; c.className = "pal"; c.style.setProperty("--w", a.w);
  const img = new Image();
  img.onload = () => { const g = c.getContext("2d"); if (flip) { g.translate(a.w, 0); g.scale(-1, 1); } g.drawImage(img, 0, 0, a.w, a.h, 0, 0, a.w, a.h); };
  img.src = a.url;
  return c;
}
// sync the cards with the starting screen (game.html shows splash + title by default)
Object.entries(FLOW).forEach(([st, f]) => f.card && $(f.card).classList.toggle("hidden", st !== state));
if (state === "play") toast(L.sub, 4);
// splash art: the gang, drawn from the same pixel sprites
[["OTTER", 0], ["FOX", 0], ["BEAR", 0], ["RIGBY", 0]].forEach(([k, f]) => {
  const a = ART[k], c = document.createElement("canvas");
  c.width = a.w; c.height = a.h;
  const img = new Image();
  img.onload = () => c.getContext("2d").drawImage(img, f * a.w, 0, a.w, a.h, 0, 0, a.w, a.h);
  img.src = a.url;
  c.className = "pal"; c.style.setProperty("--w", a.w);
  $("gang").appendChild(c);
});

// ---------- Pause menu ----------
// `sep` starts a new visual group in the pause list (indices stay the same).
const MENU = [
  { label: "Resume", act: () => setPause(false) },
  { label: "Music volume", key: "music", slider: true, sep: true },
  { label: "Sound effects", key: "sfx", slider: true },
  { label: "Screen shake", key: "shake" },
  { label: "Hint signs", key: "hints" },
  { label: "Speech bubbles", key: "bubbles" },
  { label: "Controller rumble", key: "rumble" },
  { label: "Warp red panda back to otter", act: () => warpTo(fox, otter), sep: true },
  { label: "Warp otter back to red panda", act: () => warpTo(otter, fox) },
  { label: "Back to checkpoint (resets this puzzle)", act: () => { respawn(otter); respawn(fox); restoreSection(); bearToCheckpoint(); setPause(false); } },
  { label: "Restart chapter", act: () => gotoChapter(chapter) },
  { label: "Unlock all chapters", act: () => { writeString("creekside.unlocked", String(LEVELS.length)); unlocked = LEVELS.length; toast("All chapters unlocked! Pick any from Chapter select.", 2.5); setPause(false); } },
  { label: "Swap who plays who", act: () => { setSwap(!swapPlayers); toast(`Player 1 is now the ${swapPlayers ? "red panda" : "otter"}!`, 2); setPause(false); } },
  { label: "Chapter select", act: () => { location.hash = ""; location.reload(); } },
];
let menuSel = 0, playTime = 0;
// Snapshot the puzzle when a checkpoint is reached. Anything that can be
// shoved, flipped or ridden is captured, so a jammed crate, a closed latch or
// a platform left on the wrong side can always be undone from the menu.
function snapSection() {
  sectionSnaps[cpIdx] = {
    blocks: L.blocks.map((b) => [b.x, b.y]),
    levers: L.levers.map((l) => [l.on, l.t ?? 0, l.arm ?? 0]),
    gates: L.gates.map((g) => [g.open, g.latched, g.wasOn]),
    bridges: L.bridges.map((b) => b.rise),
    movers: L.movers.map((m) => [m.x, m.y, m.dir, m.pause, m.t ?? 0]),
  };
}
function restoreSection() {
  const s = sectionSnaps[cpIdx];
  if (!s) return;
  L.blocks.forEach((b, i) => {
    const p = s.blocks[i];
    if (!p) return;
    b.x = p[0]; b.y = p[1]; b.vy = 0; b.pushers = {}; b.lastDx = b.lastDy = 0;
    b.s.place(b.x + b.w / 2, b.y + b.h / 2);
  });
  L.levers.forEach((l, i) => {
    const p = s.levers[i];
    if (!p) return;
    l.on = !!p[0]; if ("t" in l) l.t = p[1]; l.arm = p[2] || 0;
  });
  L.gates.forEach((g, i) => {
    const p = s.gates[i];
    if (!p) return;
    g.open = p[0]; g.latched = !!p[1]; g.wasOn = !!p[2];
  });
  L.bridges.forEach((b, i) => { if (s.bridges[i] !== undefined) b.rise = s.bridges[i]; });
  L.movers.forEach((m, i) => {
    const p = s.movers[i];
    if (!p) return;
    m.x = p[0]; m.y = p[1]; m.dir = p[2]; m.pause = p[3]; if ("t" in m) m.t = p[4];
    m.s.place(m.x + m.w / 2, m.y + m.h / 2);
  });
}
// Bear comes back too, so a Bear stuck sitting somewhere can't hold up the retry
function bearToCheckpoint() { spawnAt(bear, L.checkpoints[cpIdx].tx + 2); bear.mode = "follow"; bear.target = otter; }
// stuck? pull one animal over to the other (keeps whatever they're carrying).
// Only backwards: warping ahead would skip the puzzle the partner just solved alone.
function warpTo(c, target) {
  if (target.x > c.x + 4) {
    toast(`Warp only brings whoever is ahead back to their partner. Stuck behind? Try Back to checkpoint.`, 3.5);
    return setPause(false);
  }
  burst(c.x + c.w / 2, c.y + c.h / 2, 14, [255, 255, 255]);
  c.x = target.x; c.y = target.y + target.h - c.h - 2; c.vy = 0; c.ground = null; c.dash = 0;
  burst(c.x + c.w / 2, c.y + c.h / 2, 14, [255, 255, 255]);
  sfx("pickup"); setPause(false);
}
window.addEventListener("gamepaddisconnected", () => { if (state === "play") { setPause(true); toast("A controller disconnected. Reconnect it and press Options.", 4); } });
function setPause(on) {
  if (on) { menuSel = 0; drawMenu(); go("pause"); }
  else if (state === "pause") go(prevState);
}
function drawMenu() {
  $("menu").innerHTML = MENU.map((m, i) => {
    let v = "";
    if (m.slider) v = `<span class="val bar">${"▮".repeat(Math.round(settings[m.key] * 10))}${"▯".repeat(10 - Math.round(settings[m.key] * 10))}</span>`;
    else if (m.key) v = `<span class="val">${settings[m.key] ? "ON" : "OFF"}</span>`;
    return `<div class="${i === menuSel ? "sel" : ""}${m.sep ? " sep" : ""}" data-i="${i}"><span class="lbl">${m.label}</span>${v}</div>`;
  }).join("");
}
function menuInput(i, dir) {
  const m = MENU[i];
  if (m.slider) settings[m.key] = Math.min(1, Math.max(0, Math.round((settings[m.key] + dir * 0.1) * 10) / 10));
  else if (m.key) settings[m.key] = !settings[m.key];
  else if (dir === 0) return m.act();
  saveSettings(); syncAudio(); drawMenu(); sfx("select");
}
$("menu").addEventListener("click", (e) => {
  const row = e.target.closest("[data-i]");
  if (!row) return;
  menuSel = +row.dataset.i;
  const m = MENU[menuSel];
  if (m.slider) {
    const r = (row.querySelector(".bar") || row).getBoundingClientRect();
    const v = Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width)));
    settings[m.key] = Math.round(v * 10) / 10;
    saveSettings(); syncAudio(); drawMenu(); sfx("select");
  } else menuInput(menuSel, 0);
});
window.addEventListener("keydown", (e) => {
  if ((e.key === "Escape" || e.key === "p" || e.key === "P") && (state === "play" || state === "pause")) setPause(state !== "pause");
});
const gotoChapter = (i) => { location.hash = `c=${i + 1}&go`; location.reload(); };
function drawChapters() {
  const html = CH_NAMES.map((name, i) => {
    const lock = i + 1 > unlocked;
    const done = best[i] ? " ✓" : "";
    return `<span data-i="${i}" class="${i === sel ? "sel" : ""} ${lock ? "lock" : ""}">${lock ? "🔒" : i + 1 + "."} ${name}${done}</span>`;
  }).join("");
  if (chapEl.innerHTML !== html) chapEl.innerHTML = html;
  const b = best[sel], bestEl = $("best");
  const line = b ? `Best: ${fmtTime(b.t)} · Friends ${b.f}/${CH_TOTALS[sel].f} · Bones ${b.b}/${CH_TOTALS[sel].b}` : sel + 1 > unlocked ? "Locked" : "Not finished yet";
  if (bestEl.textContent !== line) bestEl.textContent = line;
}
chapEl.addEventListener("click", (e) => {
  if (state !== "title") return;
  const span = e.target.closest("span[data-i]");
  if (!span) return;
  const i = +span.dataset.i;
  if (i + 1 > unlocked) { toast("Finish earlier chapters to unlock this one.", 2); return; }
  if (chapter === i) { sel = i; drawChapters(); sfx("select"); go("play"); toast(L.sub, 4); } else gotoChapter(i);
});
function updatePads() {
  const pad = (i, el, name) => { el.textContent = `${name}: ${input.isGamepadConnected?.(i) ? "🎮 controller connected" : "⌨ keyboard (press a button on a controller)"}`; };
  bindPads(); pad(padFor.otter, $("p1"), "Otter"); pad(padFor.fox, $("p2"), "Red panda");
}
const totalFriends = L.items.filter((i) => i.npc).length, totalBones = L.items.filter((i) => i.kind === "bone").length;

let frameN = 0;
function frame(dt) {
  frameN++;
  if (state === "play") clock += Math.min(dt, 1 / 20);
  dt = Math.min(dt, 1 / 20);
  const anyStart = pressed("otter", "start") || pressed("fox", "start");
  if (anyStart) unlockAudio();
  if (state === "splash") {
    updatePads();
    if (anyStart || pointerAdvance || pressed("otter", "jump") || pressed("fox", "jump")) {
      go("who"); drawWho(); sfx("pet");
    }
  } else if (state === "who") {
    updatePads();
    if (["otter", "fox"].some((w) => pressed(w, "mLeft") || pressed(w, "mRight"))) { setSwap(!swapPlayers); drawWho(); sfx("select"); }
    if (["otter", "fox"].some((w) => pressed(w, "mUp") || pressed(w, "mDown"))) { setSolo(!solo); drawWho(); sfx("select"); }
    if (anyStart || pointerAdvance) { go("title"); sfx("pet"); }
  } else if (state === "pause") {
    const any = (act) => ["otter", "fox"].some((w) => pressed(w, act));
    if (any("mUp")) { menuSel = (menuSel + MENU.length - 1) % MENU.length; drawMenu(); sfx("select"); }
    if (any("mDown")) { menuSel = (menuSel + 1) % MENU.length; drawMenu(); sfx("select"); }
    if (any("mLeft")) menuInput(menuSel, -1);
    if (any("mRight")) menuInput(menuSel, 1);
    if (any("mOk")) menuInput(menuSel, 0);
    else if (any("mBack") || any("pause")) setPause(false);
  } else if (state === "title") {
    updatePads();
    const any = (act) => ["otter", "fox"].some((w) => pressed(w, act));
    if (any("mLeft")) { sel = Math.max(0, sel - 1); sfx("select"); }
    if (any("mRight")) { sel = Math.min(unlocked - 1, sel + 1); sfx("select"); }
    drawChapters();
    if (anyStart || pointerAdvance) {
      if (sel !== chapter) return gotoChapter(sel);
      go("play"); toast(L.sub, 4);
    }
  } else {
    if (pressed("otter", "pause") || pressed("fox", "pause")) { setPause(true); return; }
    if (solo && !bot.on && input.justPressed("solo.switch")) switchActive();
    const steps = Math.ceil(dt / (1 / 120)), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const rects = dynSolids();
      edgeOff = i > 0; // edge-triggered input only on the first substep
      players.forEach((p) => updatePlayer(p, h, rects));
      updateBear(h, rects);
      updateEnemies(h, rects);
      updateWorld(h, rects);
    }
    edgeOff = false;
    const together = otter.idle > 1 && fox.idle > 1 && Math.abs(otter.x - fox.x) < 22 && Math.abs(otter.y - fox.y) < 10;
    pawsT = together ? pawsT + dt : 0;
    if (pawsT > 2) { pawsT = 0.6; heart((otter.x + fox.x) / 2 + 7, otter.y - 8); if (Math.random() < 0.3) toast("*holding paws* ♥", 1.2); }
    const nxt = L.checkpoints[cpIdx + 1];
    const cpOk = nxt && (solo ? (activeKind === "otter" ? otter : fox).x > nxt.tx * T : otter.x > nxt.tx * T && fox.x > nxt.tx * T);
    if (cpOk) {
      cpIdx++; snapSection(); flags[cpIdx - 1]?.frame(1); sfx("pickup");
      // anything carried past a checkpoint now drops back here, not at its far-off start
      // (a key lost on a later hazard would otherwise mean redoing, or being unable to redo, an old puzzle)
      L.items.forEach((it) => { if (it.carrier && !it.done) { it.hx = nxt.tx * T + (T - it.w) / 2; it.hy = groundY(nxt.tx) - it.h; } });
      if (toastT <= 0) toast("Checkpoint! ⛳", 1.2);
    }
    if (state === "play") playTime += dt;
    const active = activeKind === "otter" ? otter : fox;
    const keysOk = L.items.every((it) => it.kind !== "key" || it.carrier);
    const atExit = solo
      ? overlaps(active, L.exit) && L.items.every((it) => it.kind !== "key" || it.carrier === active)
      : overlaps(otter, L.exit) && overlaps(fox, L.exit);
    if (state === "play" && atExit) {
      if (!keysOk) { if (toastT <= 0) toast("The den is locked. Bring the key!", 1.5); }
      else {
        go("win"); winT = 0;
        unlocked = Math.min(LEVELS.length, Math.max(unlocked, chapter + 2));
        writeString("creekside.unlocked", String(unlocked));
        const last = chapter === LEVELS.length - 1;
        $("winTitle").textContent = last ? "The End ♥" : `${CH_NAMES[chapter]} complete!`;
        sfx("win"); rumble("otter", 0.4, 0.2, 160); rumble("fox", 0.4, 0.2, 160);
        const mm = Math.floor(playTime / 60), ss = String(Math.floor(playTime % 60)).padStart(2, "0");
        const prev = best[chapter], t = Math.round(playTime * 10) / 10;
        const cur = prev ? { t: Math.min(prev.t, t), f: Math.max(prev.f, friends), b: Math.max(prev.b, bones) } : { t, f: friends, b: bones };
        best[chapter] = cur;
        writeJSON(BEST_KEY, best);
        const newBest = !prev || t < prev.t;
        $("winSub").textContent = `Time ${mm}:${ss}${newBest ? " (new best!)" : ` (best ${fmtTime(cur.t)})`} · Friends helped: ${friends}/${totalFriends} · Bones for Bear: ${bones}/${totalBones}` + (last ? " · You did it together. Bear, Rigby and all your new friends are SO proud of you two ♥" : "");
        $("winNext").textContent = last ? "Press ✕ to play again from the start" : "Press ✕ for the next chapter";
      }
    }
    if (state === "win") {
      winT += dt;
      if (Math.random() < dt * 6) heart(L.exit.x + Math.random() * 48, L.exit.y);
      if (winT > 1.2 && (anyStart || pointerAdvance))
        gotoChapter(chapter === LEVELS.length - 1 ? 0 : chapter + 1);
    }
    const nearTo = (x, y) => players.some((p) => Math.abs(p.x - x) < 40 && Math.abs(p.y - y) < 40);
    const npc = L.npcs.find((n) => nearTo(n.x, n.y));
    const sign = L.signs.find((s) => nearTo(s.x, s.y));
    const text = !settings.hints ? "" : npc ? `${npc.name}: "${npc.helped ? npc.thanks : npc.say}"` : sign ? sign.text : "";
    hintEl.textContent = text;
    hintEl.classList.toggle("show", !!text);
    hudEl.textContent = `⏸ Options/Esc   ·   ${L.name}   ·   Friends ${friends}/${totalFriends}   ·   🦴 ${bones}/${totalBones}` + (L.items.some((i) => i.kind === "key" && i.carrier) ? "   ·   🔑" : "")
      + (solo ? `   ·   Playing: ${NAME[activeKind]} (Tab / L3: switch to ${NAME[activeKind === "otter" ? "fox" : "otter"]})` : "");
  }

  parts.forEach((p) => {
    if (p.life <= 0) return;
    p.life -= dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.life <= 0) p.s.hide(); else p.s.place(p.x, p.y);
  });
  hearts.forEach((h) => {
    if (h.life <= 0) return;
    h.life -= dt; h.y -= 18 * dt; h.x += h.vx * dt;
    if (h.life <= 0) h.s.hide(); else h.s.place(h.x, h.y);
  });
  if ((toastT -= dt) <= 0) toastEl.classList.remove("show");
  if ((bubbleT -= dt) <= 0) bubbleEl.classList.remove("show");
  if ((nBubbleT -= dt) <= 0) nBubbleEl.classList.remove("show");
  if (nBubbleNpc) {
    const [nx, ny] = toScreen(nBubbleNpc.x, nBubbleNpc.y - nBubbleNpc.s.art.h - 4);
    nBubbleEl.style.transform = `translate(${nx}px, ${ny}px) translate(-50%, -100%)`;
  }
  const [bx, by] = toScreen(bear.x + 7, bear.y - 6);
  bubbleEl.style.transform = `translate(${bx}px, ${by}px) translate(-50%, -100%)`;
  updateCamera(dt, false);
  updateAmbient(dt);
  pointerAdvance = false;
}

fit();
parts.forEach((p) => p.s.hide());
hearts.forEach((h) => h.s.hide());
players.forEach((p) => p.swipe.hide());
updateCamera(0, true);
emerald.run((dt) => {
  if (!bot.on) frame(dt);
  emerald.drawScene(scene, dt);
  input.update();
});
// test hook: pretend every puzzle is solved so a bot can check the route through a level
window.__solveAll = () => {
  L.gates.forEach((g) => (g.latched = true));
  L.levers.forEach((l) => { if (l.ch !== "K" && l.ch !== "W") l.on = true; });
  special.forEach((sp) => { if (sp.ch === "r" || sp.ch === "u") { sp.solid = true; sp.ch = "S"; } if (sp.ch === "G") sp.ch = "F"; });
  L.movers.forEach((m) => { if (m.riders) m.riders = 1; });
  L.grid.forEach((row, y) => row.forEach((c, x) => { if ("DBX".includes(c)) destroyTile(x, y); if (c === "u" || c === "r") row[x] = "S"; if (c === "G") row[x] = "F"; }));
};
window.__setCp = (i) => { cpIdx = i; respawn(otter); respawn(fox); if (!sectionSnaps[i]) snapSection(); };
// run a pause-menu entry by (part of) its label, e.g. __menu("Back to checkpoint")
window.__menu = (label) => MENU.find((m) => m.label.includes(label)).act();
// bot.step(n): advance n fixed 1/60 s frames synchronously, consuming taps after the first
window.__bot = Object.defineProperties(bot, Object.getOwnPropertyDescriptors({
  step(n = 1) { for (let i = 0; i < n; i++) { frame(1 / 60); bot.tap = { otter: {}, fox: {} }; } },
  get cp() { return cpIdx; }, get deaths() { return deaths; }, get bones() { return bones; }, get friends() { return friends; },
  get won() { return state === "win"; }, L, otter, fox, bear, special, enemies, channel,
}));
window.__game = { otter, fox, bear, L, enemies, special, input, frames: () => frameN, get state() { return state; }, get friends() { return friends; } };
if (bot.on) import("./playtest.js");
