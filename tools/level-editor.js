// Creekside level editor — dev tool only, never part of the build.
// Loads the chapters from src/level.js, edits tiles and entities on a canvas,
// and exports either a paste-ready builder block or the raw level JSON.
// Playtest stashes the level in sessionStorage and opens game.html#dev&go.
import { LEVELS, T } from "../src/level.js";
import * as ART from "../src/art.js";
import { readJSON, writeJSON, removeKey } from "../src/storage.js";

const $ = (sel) => document.querySelector(sel);
const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const clone = (o) => JSON.parse(JSON.stringify(o));
const DRAFT = (i) => `creekside.editor.draft.${i}`;
const DEV_KEY = "creekside.devLevel";
const EDGE = "#SDMBXFG<>I"; // solid tiles (O/P are one-animal walls)
const WALL = EDGE + "OP";

const TILES = [
  [".", "air", "#101820"],
  ["#", "dirt", "#6b4a2f"],
  ["S", "stone", "#5d6570"],
  ["W", "water", "#1f4a6a"],
  ["^", "thorns", "#7a3b5c"],
  ["D", "soft dirt (Bear)", "#b07a4a"],
  ["C", "crumbly rock", "#c7b08a"],
  ["M", "mushroom", "#d62f3a"],
  ["B", "brambles", "#4a2a4c"],
  ["X", "cracked rock", "#8a929c"],
  ["O", "otter wall", "#7b4a2b"],
  ["P", "red-panda wall", "#c1440e"],
  ["r", "switch block A", "#c23b5a"],
  ["u", "switch block B", "#2f7fc2"],
  ["F", "fan", "#9aa3ad"],
  ["G", "blue fan", "#4aa3e2"],
  ["<", "conveyor ←", "#4a515b"],
  [">", "conveyor →", "#4a515b"],
  ["T", "timed spikes", "#c8d2dc"],
  ["I", "ice", "#bfe6f4"],
];
const TILE_COLOR = Object.fromEntries(TILES.map(([ch, , col]) => [ch, col]));

const ENT_PALETTE = [
  ["plate", "pressure plate"],
  ["gate", "gate (rows, latch)"],
  ["lever", "lever"],
  ["button", "timed / sync button"],
  ["crate", "crate"],
  ["heavy", "heavy crate"],
  ["boulder", "boulder"],
  ["mover", "moving platform"],
  ["pulley", "pulley pair"],
  ["bridge", "log bridge"],
  ["flap", "doggy door"],
  ["npc", "NPC friend"],
  ["item", "carried friend"],
  ["bone", "bone"],
  ["beetle", "beetle"],
  ["sign", "hint sign"],
  ["spawn", "spawn"],
  ["checkpoint", "checkpoint"],
  ["exit", "den / exit"],
];

const LABEL = {
  spawn: "Spawn", checkpoint: "Checkpoint", plate: "Pressure plate", gate: "Gate", lever: "Switch",
  bridge: "Bridge", mover: "Moving platform", block: "Block", flap: "Doggy door", sign: "Sign",
  npc: "NPC friend", item: "Item", enemy: "Beetle", exit: "Den / exit",
};

const NPC_ART = ["MAMA_DUCK", "HEDGEHOG", "BUNNY", "OWL", "TURTLE", "BAT", "GOAT", "RIGBY", "OTTER", "FOX", "BEAR"];
const ITEM_ART = ["DUCKLING", "HOGLET", "CARROT", "OWLET", "BABY_TURTLE", "BAT_PUP", "GOAT_KID", "BALL", "KEY", "BONE"];
const SPRITES = Object.keys(ART).filter((k) => ART[k] && typeof ART[k] === "object" && typeof ART[k].url === "string" && ART[k].w);
const spriteRank = (k) => (NPC_ART.includes(k) ? 0 : ITEM_ART.includes(k) ? 1 : 2);
const SORTED_SPRITES = SPRITES.slice().sort((a, b) => spriteRank(a) - spriteRank(b) || a.localeCompare(b));

const gen = new Map();
function genArt(key, fn) { if (!gen.has(key)) gen.set(key, fn()); return gen.get(key); }

const S = {
  chapter: 0, model: null, zoom: 2, mode: "select", tile: "#", entityKind: "crate",
  sel: null, art: false, grid: true, problems: [],
};

// ---------------------------------------------------------------- model
function blankModel() {
  return {
    fn: "myChapter", name: "Chapter 13 · New Chapter", sub: "A new chapter.",
    theme: { sky: ["#6fb7e8", "#bfe6f5", "#fbe7c6"], far: ["#9cc6d8", "#b5d8e6"], mid: ["#6fa66a", "#86bb78", "#4f8a55"], bg: [160, 214, 238], leaves: "#8fcf6a", butterflies: true, birds: true },
    W: 100, H: 22, gy: 16, grid: [],
    spawn: 3, exit: null, checkpoints: [], plates: [], gates: [], levers: [], bridges: [], movers: [],
    blocks: [], flaps: [], signs: [], npcs: [], items: [], enemies: [],
  };
}

function fromLevel(L) {
  const m = blankModel();
  Object.assign(m, {
    fn: fnNameFrom(L.name), name: L.name, sub: L.sub, theme: clone(L.theme),
    W: L.W, H: L.H, grid: L.grid.map((r) => r.slice()),
    spawn: typeof L.spawn === "number" ? L.spawn : null,
    exit: L.exit ? { x: L.exit.x, y: L.exit.y, w: L.exit.w, h: L.exit.h } : null,
    checkpoints: L.checkpoints.map((c) => ({ tx: c.tx })),
    plates: L.plates.map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h, ch: p.ch, need: p.need })),
    gates: L.gates.map((g) => ({ x: g.x, y: g.y, w: g.w, h: g.h, ch: g.ch, need: g.need, latch: !!g.latch })),
    levers: L.levers.map((l) => ({ kind: l.kind, x: l.x, y: l.y, w: l.w, h: l.h, ch: l.ch, timer: l.timer ?? null, sync: l.sync ?? null })),
    bridges: L.bridges.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h, ch: b.ch })),
    movers: L.movers.map((v) => ({ x0: v.x0, y0: v.y0, x1: v.x1, y1: v.y1, w: v.w, speed: v.speed, ch: v.ch ?? null, riders: v.riders ?? null, load: v.load ?? null, pulley: v.pulley ?? null, side: v.side ?? null, range: v.range ?? null })),
    blocks: L.blocks.map((b) => ({ art: b.art, x: b.x, y: b.y, w: b.w, h: b.h, need: b.need })),
    flaps: L.flaps.map((f) => ({ x: f.x, y: f.y, w: f.w, h: f.h })),
    signs: L.signs.map((s) => ({ x: s.x, y: s.y, text: s.text })),
    npcs: L.npcs.map((n) => ({ art: n.art, tx: n.tx, ty: n.ty, name: n.name, say: n.say, thanks: n.thanks })),
    items: L.items.map((it) => ({ art: it.art, tx: it.tx, ty: it.ty, npcIdx: it.npc ? L.npcs.indexOf(it.npc) : null })),
    enemies: L.enemies.map((e) => ({ tx: e.tx, ty: e.ty })),
  });
  return m;
}

function normalizeModel(j) {
  const m = blankModel();
  const W = Math.max(20, Math.min(400, j.W | 0 || 100));
  const H = Math.max(8, Math.min(40, j.H | 0 || 22));
  const rows = Array.isArray(j.grid) ? j.grid : [];
  m.W = W; m.H = H; m.gy = clamp(j.gy | 0 || 16, 1, H - 1);
  m.fn = typeof j.fn === "string" && j.fn ? j.fn : "myChapter";
  m.name = j.name || "Chapter"; m.sub = j.sub || "";
  m.theme = j.theme && typeof j.theme === "object" ? j.theme : m.theme;
  m.grid = [];
  for (let y = 0; y < H; y++) {
    const src = typeof rows[y] === "string" ? [...rows[y]] : Array.isArray(rows[y]) ? rows[y] : [];
    const row = [];
    for (let x = 0; x < W; x++) row.push(typeof src[x] === "string" && src[x].length === 1 ? src[x] : ".");
    m.grid.push(row);
  }
  if (m.gy > H - 1) m.gy = H - 1;
  m.spawn = Number.isFinite(j.spawn) ? j.spawn : null;
  m.exit = j.exit ? { x: +j.exit.x || 0, y: +j.exit.y || 0, w: +j.exit.w || 48, h: +j.exit.h || 40 } : null;
  const list = (k) => (Array.isArray(j[k]) ? j[k] : []);
  m.checkpoints = list("checkpoints").map((c) => ({ tx: Math.round(+c.tx || 0) }));
  m.plates = list("plates").map((p) => ({ x: +p.x || 0, y: +p.y || 0, w: +p.w || T, h: +p.h || 4, ch: p.ch || "A", need: +p.need || 1 }));
  m.gates = list("gates").map((g) => ({ x: +g.x || 0, y: +g.y || 0, w: +g.w || 10, h: +g.h || 48, ch: g.ch || "A", need: +g.need || 1, latch: !!g.latch }));
  m.levers = list("levers").map((l) => ({ kind: l.kind === "button" ? "button" : "lever", x: +l.x || 0, y: +l.y || 0, w: +l.w || T, h: +l.h || T, ch: l.ch || "A", timer: l.timer ?? null, sync: l.sync ?? null }));
  m.bridges = list("bridges").map((b) => ({ x: +b.x || 0, y: +b.y || 0, w: +b.w || T, h: +b.h || 8, ch: b.ch || "A" }));
  m.movers = list("movers").map((v) => ({
    x0: +v.x0 || 0, y0: +v.y0 || 0, x1: +v.x1 || 0, y1: +v.y1 || 0, w: +v.w || 3 * T,
    speed: +v.speed || 35, ch: v.ch ?? null, riders: v.riders ?? null, load: v.load ?? null,
    pulley: v.pulley ?? null, side: v.side ?? null, range: v.range ?? null,
  }));
  m.blocks = list("blocks").map((b) => ({ art: b.art === "heavy" || b.art === "boulder" ? b.art : "crate", x: +b.x || 0, y: +b.y || 0, w: +b.w || T, h: +b.h || T, need: +b.need || 1 }));
  m.flaps = list("flaps").map((f) => ({ x: +f.x || 0, y: +f.y || 0, w: +f.w || T, h: +f.h || T }));
  m.signs = list("signs").map((s) => ({ x: +s.x || 0, y: +s.y || 0, text: String(s.text ?? "") }));
  m.npcs = list("npcs").map((n) => ({ art: n.art || "BUNNY", tx: Math.round(+n.tx || 0), ty: Math.round(+n.ty || 0), name: n.name || "Friend", say: n.say || "", thanks: n.thanks || "" }));
  m.items = list("items").map((it) => ({ art: it.art || "CARROT", tx: Math.round(+it.tx || 0), ty: Math.round(+it.ty || 0), npcIdx: Number.isFinite(it.npcIdx) ? it.npcIdx : Number.isFinite(it.npc) ? it.npc : null }));
  m.enemies = list("enemies").map((e) => ({ tx: Math.round(+e.tx || 0), ty: Math.round(+e.ty || 0) }));
  return m;
}

function levelJSON() {
  const m = S.model;
  return {
    format: "creekside-level-1", fn: m.fn, name: m.name, sub: m.sub, theme: clone(m.theme),
    W: m.W, H: m.H, gy: m.gy, grid: m.grid.map((r) => r.join("")),
    spawn: m.spawn, exit: m.exit ? clone(m.exit) : null,
    checkpoints: clone(m.checkpoints), plates: clone(m.plates), gates: clone(m.gates),
    levers: clone(m.levers), bridges: clone(m.bridges), movers: clone(m.movers),
    blocks: clone(m.blocks), flaps: clone(m.flaps), signs: clone(m.signs),
    npcs: clone(m.npcs), items: clone(m.items), enemies: clone(m.enemies),
  };
}

// runtime shape for game.html#dev (main.js re-links item.npc from npcIdx)
function toRuntime(m) {
  return {
    W: m.W, H: m.H, grid: m.grid.map((r) => r.slice()), name: m.name, sub: m.sub, theme: clone(m.theme),
    plates: m.plates.map((p) => ({ ...p, down: false })),
    gates: m.gates.map((g) => ({ ...g, open: 0, latched: false })),
    flaps: m.flaps.map((f) => ({ ...f, flap: true })),
    levers: m.levers.map((l) => ({
      kind: l.kind, x: l.x, y: l.y, w: l.w, h: l.h, ch: l.ch, on: false, t: 0, arm: 0,
      ...(l.kind === "button" && l.timer != null ? { timer: +l.timer } : {}),
      ...(l.kind === "button" && l.sync ? { sync: l.sync } : {}),
    })),
    bridges: m.bridges.map((b) => ({ ...b, rise: 0 })),
    movers: m.movers.map((v) => ({
      h: 8, speed: v.speed, ch: v.ch || null, x: v.x0, y: v.y0, t: 0, dir: 1, pause: 0,
      x0: v.x0, y0: v.y0, x1: v.x1, y1: v.y1, w: v.w,
      ...(v.riders ? { riders: +v.riders } : {}), ...(v.load ? { load: +v.load } : {}),
      ...(v.pulley != null ? { pulley: +v.pulley, side: v.side || 1, range: +v.range || T } : {}),
    })),
    blocks: m.blocks.map((b) => ({ art: b.art, x: b.x, y: b.y, w: b.w, h: b.h, need: b.need })),
    signs: m.signs.map((s) => ({ ...s })), checkpoints: m.checkpoints.map((c) => ({ tx: c.tx })),
    items: m.items.map((it) => ({
      art: it.art, tx: it.tx, ty: it.ty, npcIdx: it.npcIdx,
      kind: it.art === "KEY" ? "key" : it.art === "BONE" ? "bone" : "friend",
    })),
    npcs: m.npcs.map((n) => ({ ...n })),
    enemies: m.enemies.map((e) => ({ ...e })),
    spawn: m.spawn, exit: m.exit ? { ...m.exit } : undefined,
  };
}

// ---------------------------------------------------------------- helpers
function fnNameFrom(title) {
  const tail = String(title).split("·").pop().trim();
  const parts = tail.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const name = parts.length ? parts[0].toLowerCase() + parts.slice(1).map((p) => p[0].toUpperCase() + p.slice(1)).join("") : "myChapter";
  return /^[A-Za-z_$]/.test(name) ? name : "myChapter";
}
const q = (s) => { const str = String(s); return str.includes("'") || /[\n\\]/.test(str) ? JSON.stringify(str) : `'${str}'`; };
function jsVal(v) {
  if (typeof v === "string") return q(v);
  if (typeof v === "number" || typeof v === "boolean" || v == null) return String(v);
  if (Array.isArray(v)) return `[${v.map(jsVal).join(", ")}]`;
  const body = Object.entries(v).map(([k, val]) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : q(k)}: ${jsVal(val)}`).join(", ");
  return `{ ${body} }`;
}
const num = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000));
// pixel values read best as "67 * T" in the exported code
const pxT = (v) => (Number.isInteger(v / T) ? `${num(v / T)} * T` : num(v));

function tileAtEvent(e) {
  const r = $("#tiles").getBoundingClientRect();
  return { tx: Math.floor((e.clientX - r.left) / (T * S.zoom)), ty: Math.floor((e.clientY - r.top) / (T * S.zoom)) };
}
function tileToClient(tx, ty, scroll = true) {
  const cv = $("#tiles"), vp = $("#viewport");
  if (scroll) {
    const l = tx * T * S.zoom, t = ty * T * S.zoom, vw = vp.clientWidth, vh = vp.clientHeight;
    if (l < vp.scrollLeft || l + T * S.zoom > vp.scrollLeft + vw) vp.scrollLeft = Math.max(0, l - vw / 2);
    if (t < vp.scrollTop || t + T * S.zoom > vp.scrollTop + vh) vp.scrollTop = Math.max(0, t - vh / 2);
  }
  const r = cv.getBoundingClientRect();
  return { x: r.left + (tx + 0.5) * T * S.zoom, y: r.top + (ty + 0.5) * T * S.zoom };
}
const inGrid = (tx, ty) => tx >= 0 && ty >= 0 && tx < S.model.W && ty < S.model.H;
const charAt = (tx, ty) => (inGrid(tx, ty) ? S.model.grid[ty][tx] : "#");
const isSolid = (tx, ty) => EDGE.includes(charAt(tx, ty));
function groundRow(tx) {
  const m = S.model;
  let y = 0;
  while (y < m.H && isSolid(tx, y)) y++;
  while (y < m.H && !isSolid(tx, y)) y++;
  return y;
}
function nextChannel() {
  const used = new Set([...S.model.plates, ...S.model.levers, ...S.model.gates].map((o) => o.ch));
  for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") if (!used.has(ch)) return ch;
  return "A";
}
function nextRope() {
  const used = S.model.movers.filter((m) => m.pulley != null).map((m) => m.pulley);
  let id = 0;
  while (used.includes(id)) id++;
  return id;
}

// ---------------------------------------------------------------- entity access
const ARRAYS = { checkpoint: "checkpoints", plate: "plates", gate: "gates", lever: "levers", bridge: "bridges", mover: "movers", block: "blocks", flap: "flaps", sign: "signs", npc: "npcs", item: "items", enemy: "enemies" };
function getEntity(kind, idx) {
  if (kind === "spawn") return S.model.spawn;
  if (kind === "exit") return S.model.exit;
  const key = ARRAYS[kind];
  return key ? S.model[key][idx] : null;
}
function listEntities() {
  const m = S.model, out = [];
  const add = (kind, idx, e) => { if (e != null) out.push({ kind, idx, e }); };
  add("spawn", 0, m.spawn);
  m.checkpoints.forEach((e, i) => add("checkpoint", i, e));
  m.gates.forEach((e, i) => add("gate", i, e));
  m.plates.forEach((e, i) => add("plate", i, e));
  m.levers.forEach((e, i) => add("lever", i, e));
  m.bridges.forEach((e, i) => add("bridge", i, e));
  m.movers.forEach((e, i) => add("mover", i, e));
  m.flaps.forEach((e, i) => add("flap", i, e));
  m.blocks.forEach((e, i) => add("block", i, e));
  m.signs.forEach((e, i) => add("sign", i, e));
  m.npcs.forEach((e, i) => add("npc", i, e));
  m.items.forEach((e, i) => add("item", i, e));
  m.enemies.forEach((e, i) => add("enemy", i, e));
  add("exit", 0, m.exit);
  return out;
}

function entityRect(kind, e) {
  switch (kind) {
    case "spawn": { const y = groundRow(e); return { x: e * T, y: (y - 1) * T, w: T, h: T }; }
    case "checkpoint": { const y = groundRow(e.tx); return { x: e.tx * T, y: (y - 1) * T, w: T, h: T }; }
    case "plate": return { x: e.x, y: e.y - 4, w: e.w, h: 8 };
    case "gate": return { x: e.x, y: e.y, w: Math.max(e.w, 10), h: e.h };
    case "lever": return { x: e.x, y: e.y, w: e.w, h: e.h };
    case "bridge": return { x: e.x, y: e.y, w: e.w, h: 8 };
    case "mover": return { x: e.x0, y: e.y0, w: e.w, h: 8 };
    case "block": return { x: e.x, y: e.y, w: e.w, h: e.h };
    case "flap": return { x: e.x, y: e.y, w: e.w, h: e.h };
    case "sign": return { x: e.x - 8, y: e.y - T, w: T, h: T };
    case "npc": case "item": case "enemy": return { x: e.tx * T, y: e.ty * T, w: T, h: T };
    case "exit": return { x: e.x, y: e.y, w: e.w, h: e.h };
    default: return { x: 0, y: 0, w: T, h: T };
  }
}

function entityLabel(kind, e) {
  switch (kind) {
    case "spawn": return "spawn";
    case "checkpoint": return "cp";
    case "plate": return `${e.ch}${e.need > 1 ? "×" + e.need : ""}`;
    case "gate": return `${e.ch}${e.latch ? "·latch" : ""}`;
    case "lever": return e.kind === "lever" ? `⚙ ${e.ch}` : `${e.sync ? "sync " + e.sync : (e.timer ?? "?") + "s"} ${e.ch}`;
    case "bridge": return `bridge ${e.ch}`;
    case "mover": return e.riders ? `lift ${e.riders}👥` : e.load ? `lift ⚖${e.load}` : e.ch ? `lift ${e.ch}` : e.pulley != null ? "pulley" : "mover";
    case "sign": return "sign";
    case "exit": return "exit";
    case "block": return e.art;
    default: return "";
  }
}

function entityTitle(kind, e) {
  switch (kind) {
    case "npc": return `NPC ${e.art} · ${e.name} @ ${e.tx},${e.ty}`;
    case "item": return `${e.art} @ ${e.tx},${e.ty}${e.npcIdx != null ? " · for " + (S.model.npcs[e.npcIdx]?.name || "?") : ""}`;
    case "sign": return `sign: ${e.text}`;
    case "gate": return `gate ${e.ch} · ${Math.round(e.h / T)} rows · needs ${e.need}`;
    case "plate": return `plate ${e.ch} · ${e.w / T} wide · needs ${e.need}`;
    case "lever": return `${e.kind} ${e.ch}`;
    default: return `${LABEL[kind] || kind}${entityLabel(kind, e) ? " · " + entityLabel(kind, e) : ""}`;
  }
}

// ---------------------------------------------------------------- rendering
const canvas = $("#tiles"), marks = $("#marks"), stage = $("#stage"), viewport = $("#viewport");

function render() {
  if (!S.model) return;
  const m = S.model;
  stage.style.width = m.W * T * S.zoom + "px";
  stage.style.height = m.H * T * S.zoom + "px";
  $("#w").value = m.W; $("#h").value = m.H; $("#gy").value = m.gy;
  $("#zoomv").textContent = S.zoom + "×";
  $("#fnName").value = m.fn;
  $("#lvName").value = m.name;
  $("#lvSub").value = m.sub;
  $("#themeText").value = JSON.stringify(m.theme, null, 1);
  stage.classList.toggle("placing", S.mode !== "select");
  renderTiles();
  renderMarks();
  renderProps();
}

function renderTiles() {
  const m = S.model, Z = S.zoom, W = m.W, H = m.H;
  canvas.width = W * T * Z; canvas.height = H * T * Z;
  const g = canvas.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.fillStyle = TILE_COLOR["."];
  g.fillRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ch = m.grid[y][x] ?? ".";
      if (ch === ".") continue;
      g.fillStyle = TILE_COLOR[ch] || "#ff00ff";
      g.fillRect(x * T * Z, y * T * Z, T * Z, T * Z);
    }
  }
  if (S.grid) {
    g.strokeStyle = "#ffffff14";
    g.lineWidth = 1;
    for (let x = 0; x <= W; x++) { g.beginPath(); g.moveTo(x * T * Z + 0.5, 0); g.lineTo(x * T * Z + 0.5, canvas.height); g.stroke(); }
    for (let y = 0; y <= H; y++) { g.beginPath(); g.moveTo(0, y * T * Z + 0.5); g.lineTo(canvas.width, y * T * Z + 0.5); g.stroke(); }
  }
  if (Z >= 2) {
    g.font = `${Math.round(9 * Z)}px ui-monospace, monospace`;
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "#ffffff88";
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const ch = m.grid[y][x];
      if (!ch || ch === ".") continue;
      g.fillText(ch, x * T * Z + (T * Z) / 2, y * T * Z + (T * Z) / 2 + 1);
    }
  }
  if (S.art) drawBaked();
}

let bake = { key: "", img: null, timer: 0 };
function scheduleBake(delay = 450) {
  if (!S.art) return;
  clearTimeout(bake.timer);
  bake.timer = setTimeout(bakeNow, delay);
}
function bakeNow() {
  const m = S.model;
  const key = `${m.W}x${m.H}:${m.grid.map((r) => r.join("")).join("|")}:${m.signs.map((s) => s.x + "," + s.y).join(";")}`;
  if (bake.key === key && bake.img) return drawBaked();
  const baked = ART.bakeLevel({ W: m.W, H: m.H, grid: m.grid, signs: m.signs });
  const img = new Image();
  img.onload = () => { bake = { key, img, timer: 0 }; if (S.art) drawBaked(); };
  img.src = baked.terrain;
}
function drawBaked() {
  if (!bake.img) return;
  const g = canvas.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.drawImage(bake.img, 0, 0, S.model.W * T * S.zoom, S.model.H * T * S.zoom);
}

function spriteBg(node, art, Z, scale = 1) {
  node.style.backgroundImage = `url(${art.url})`;
  node.style.backgroundSize = `${art.w * art.n * Z * scale}px ${art.h * Z * scale}px`;
  node.style.backgroundRepeat = "no-repeat";
  node.style.imageRendering = "pixelated";
}

function renderMarks() {
  if (!S.model) return;
  const Z = S.zoom;
  marks.replaceChildren();
  for (const { kind, idx, e } of listEntities()) {
    const r = entityRect(kind, e);
    const d = make("div", `ent k-${kind}`);
    d.dataset.kind = kind;
    d.dataset.idx = String(idx);
    d.style.left = r.x * Z + "px";
    d.style.top = r.y * Z + "px";
    d.style.width = Math.max(r.w, 4) * Z + "px";
    d.style.height = Math.max(r.h, 4) * Z + "px";
    d.title = entityTitle(kind, e);
    decorate(d, kind, e, Z);
    if (S.sel && S.sel.kind === kind && S.sel.idx === idx) d.classList.add("sel");
    marks.appendChild(d);
  }
}

function decorate(d, kind, e, Z) {
  const label = entityLabel(kind, e);
  if (kind === "spawn" || kind === "checkpoint") d.style.background = "none";
  if (kind === "plate" && e.need > 1) d.classList.add("need");
  if (kind === "lever" && e.kind === "button") { d.classList.add("button"); if (e.sync) d.classList.add("sync"); }
  if (kind === "block") {
    const art = e.art === "boulder" ? genArt(`boulder${e.w}`, () => ART.boulder(e.w)) : genArt(`crate${e.w}x${e.h}${e.art}`, () => ART.crate(e.w, e.h, e.art === "heavy"));
    spriteBg(d, art, Z);
  } else if (kind === "flap") {
    spriteBg(d, ART.FLAP, Z);
  } else if (kind === "npc" || kind === "item") {
    const art = ART[e.art];
    if (art) {
      d.style.backgroundImage = `url(${art.url})`;
      d.style.backgroundSize = `${art.w * art.n * Z}px ${art.h * Z}px`;
      d.style.backgroundPosition = "center bottom";
    }
  } else if (kind === "enemy") {
    spriteBg(d, ART.BEETLE, Z);
  } else if (kind === "exit") {
    const art = genArt("den", () => ART.den());
    d.style.backgroundImage = `url(${art.url})`;
    d.style.backgroundSize = "100% 100%";
    d.style.backgroundPosition = "center bottom";
    d.style.backgroundRepeat = "no-repeat";
  } else if (kind === "checkpoint") {
    spriteBg(d, ART.FLAG, Z);
  }
  if (kind === "mover") {
    // the far end of the ride, so the path is visible while editing
    const end = make("div", "ent k-mover");
    end.style.left = e.x1 * Z + "px";
    end.style.top = e.y1 * Z + "px";
    end.style.width = e.w * Z + "px";
    end.style.height = 8 * Z + "px";
    end.style.opacity = "0.35";
    end.style.pointerEvents = "none";
    marks.appendChild(end);
  }
  if (label) {
    const s = make("span", "lbl", label);
    d.appendChild(s);
  }
}

// ---------------------------------------------------------------- props panel
const nf = (label, get, set, opt = {}) => ({ label, type: "number", get, set, ...opt });
const tf = (label, get, set) => ({ label, type: "text", get, set });
const af = (label, get, set) => ({ label, type: "textarea", get, set });
const cf = (label, get, set) => ({ label, type: "checkbox", get, set });
const sf = (label, get, set, options) => ({ label, type: "select", get, set, options });

const artOptions = (first) => [...first, ...SPRITES.filter((k) => !first.includes(k))];

function fieldsFor(kind, e) {
  const m = S.model;
  switch (kind) {
    case "spawn": return [nf("tile x", () => e, (v) => (m.spawn = Math.round(v)))];
    case "checkpoint": return [nf("tile x", () => e.tx, (v) => (e.tx = Math.round(v)))];
    case "plate": return [
      nf("tile x", () => e.x / T, (v) => (e.x = Math.round(v) * T)),
      nf("tile y", () => (e.y - 12) / T, (v) => (e.y = Math.round(v) * T + 12)),
      nf("width (tiles)", () => e.w / T, (v) => (e.w = Math.max(1, Math.round(v)) * T)),
      tf("channel", () => e.ch, (v) => (e.ch = v.toUpperCase().slice(0, 2) || "A")),
      nf("weight needed", () => e.need, (v) => (e.need = Math.max(1, Math.round(v)))),
    ];
    case "gate": return [
      nf("tile x", () => (e.x - 3) / T, (v) => (e.x = Math.round(v) * T + 3)),
      nf("floor row", () => Math.round((e.y + e.h) / T), (v) => { const f = Math.round(v); e.y = (f - Math.round(e.h / T)) * T; }),
      nf("rows tall", () => e.h / T, (v) => { const rows = Math.max(1, Math.round(v)); e.y = (Math.round((e.y + e.h) / T) - rows) * T; e.h = rows * T; }),
      tf("channel", () => e.ch, (v) => (e.ch = v.toUpperCase().slice(0, 2) || "A")),
      nf("weight needed", () => e.need, (v) => (e.need = Math.max(1, Math.round(v)))),
      cf("latch open", () => e.latch, (v) => (e.latch = v)),
      cf("pillar above", () => {
        const tx = Math.round((e.x - 3) / T), top = Math.round(e.y / T);
        for (let y = 0; y < top; y++) if (m.grid[y][tx] !== "S") return false;
        return top > 0;
      }, (v) => {
        const tx = Math.round((e.x - 3) / T), top = Math.round(e.y / T);
        for (let y = 0; y < top; y++) if (inGrid(tx, y)) m.grid[y][tx] = v ? "S" : ".";
      }),
    ];
    case "lever": return [
      nf("tile x", () => e.x / T, (v) => (e.x = Math.round(v) * T)),
      nf("tile y", () => e.y / T, (v) => (e.y = Math.round(v) * T)),
      tf("channel", () => e.ch, (v) => (e.ch = v.toUpperCase().slice(0, 2) || "A")),
      sf("kind", () => e.kind, (v) => (e.kind = v), ["lever", "button"]),
      ...(e.kind === "button" ? [
        sf("button mode", () => (e.sync ? "sync" : "timer"), (v) => { if (v === "sync") { e.sync = e.sync || e.ch; e.timer = null; } else { e.timer = e.timer ?? 4; e.sync = null; } }, ["timer", "sync"]),
        e.sync ? tf("sync group", () => e.sync, (v) => (e.sync = v.toUpperCase().slice(0, 2))) : nf("timer (s)", () => e.timer ?? 4, (v) => (e.timer = Math.max(0.2, v))),
      ] : []),
    ];
    case "block": {
      const art = e.art;
      const defaults = { crate: { w: T, h: T, need: 1 }, heavy: { w: 2 * T, h: 2 * T, need: 2 }, boulder: { w: 3 * T, h: 3 * T, need: 2 } };
      return [
        sf("art", () => art, (v) => {
          const d = defaults[v];
          e.art = v; e.need = d.need;
          e.y = e.y + e.h - d.h; e.h = d.h; e.w = d.w;
        }, ["crate", "heavy", "boulder"]),
        nf("tile x", () => e.x / T, (v) => (e.x = Math.round(v) * T)),
        nf("tile y", () => (e.y + e.h) / T - 1, (v) => (e.y = (Math.round(v) + 1) * T - e.h)),
        nf("weight", () => e.need, (v) => (e.need = Math.max(1, Math.round(v)))),
      ];
    }
    case "mover": return [
      nf("start x", () => e.x0 / T, (v) => { const d = Math.round(v) * T - e.x0; e.x0 = e.x0 + d; e.x1 += d; }),
      nf("start y", () => e.y0 / T, (v) => { const d = Math.round(v) * T - e.y0; e.y0 = e.y0 + d; e.y1 += d; }),
      nf("end x", () => e.x1 / T, (v) => (e.x1 = Math.round(v) * T)),
      nf("end y", () => e.y1 / T, (v) => (e.y1 = Math.round(v) * T)),
      nf("width (tiles)", () => e.w / T, (v) => (e.w = Math.max(1, Math.round(v)) * T)),
      nf("speed", () => e.speed, (v) => (e.speed = Math.max(5, v))),
      tf("channel", () => e.ch ?? "", (v) => (e.ch = v.toUpperCase().slice(0, 2) || null)),
      nf("riders", () => e.riders ?? 0, (v) => (e.riders = Math.round(v) || null)),
      nf("load", () => e.load ?? 0, (v) => (e.load = Math.round(v) || null)),
      nf("pulley rope", () => e.pulley ?? -1, (v) => (e.pulley = Math.round(v) < 0 ? null : Math.round(v))),
      nf("pulley side", () => e.side ?? 1, (v) => (e.side = Math.round(v) >= 0 ? 1 : -1)),
      nf("pulley range", () => (e.range ?? 0) / T, (v) => (e.range = v > 0 ? v * T : null)),
    ];
    case "bridge": return [
      nf("tile x (left)", () => e.x / T, (v) => (e.x = Math.round(v) * T)),
      nf("tile x (right)", () => (e.x + e.w) / T - 1, (v) => (e.w = Math.max(1, Math.round(v) - e.x / T + 1) * T)),
      nf("row", () => (e.y - 8) / T, (v) => (e.y = Math.round(v) * T + 8)),
      tf("channel", () => e.ch, (v) => (e.ch = v.toUpperCase().slice(0, 2) || "A")),
    ];
    case "flap": return [
      nf("tile x", () => e.x / T, (v) => (e.x = Math.round(v) * T)),
      nf("tile y", () => e.y / T, (v) => (e.y = Math.round(v) * T)),
    ];
    case "npc": return [
      sf("art", () => e.art, (v) => (e.art = v), artOptions(NPC_ART)),
      nf("tile x", () => e.tx, (v) => (e.tx = Math.round(v))),
      nf("tile y", () => e.ty, (v) => (e.ty = Math.round(v))),
      tf("name", () => e.name, (v) => (e.name = v)),
      af("says", () => e.say, (v) => (e.say = v)),
      af("thanks", () => e.thanks, (v) => (e.thanks = v)),
    ];
    case "item": return [
      sf("art", () => e.art, (v) => (e.art = v), artOptions(ITEM_ART)),
      nf("tile x", () => e.tx, (v) => (e.tx = Math.round(v))),
      nf("tile y", () => e.ty, (v) => (e.ty = Math.round(v))),
      sf("for NPC", () => (e.npcIdx == null ? "" : String(e.npcIdx)), (v) => (e.npcIdx = v === "" ? null : +v),
        [["", "— none —"], ...m.npcs.map((n, i) => [String(i), `${i}: ${n.name} (${n.art})`])]),
    ];
    case "enemy": return [
      nf("tile x", () => e.tx, (v) => (e.tx = Math.round(v))),
      nf("tile y", () => e.ty, (v) => (e.ty = Math.round(v))),
    ];
    case "sign": return [
      nf("tile x", () => (e.x - 8) / T, (v) => (e.x = Math.round(v) * T + 8)),
      nf("tile y", () => e.y / T - 1, (v) => (e.y = (Math.round(v) + 1) * T)),
      af("text", () => e.text, (v) => (e.text = v)),
    ];
    case "exit": return [
      nf("tile x", () => e.x / T, (v) => (e.x = Math.round(v) * T)),
      nf("floor row", () => Math.round((e.y - 8) / T + 3), (v) => { e.y = (Math.round(v) - 3) * T + 8; }),
      nf("width (tiles)", () => e.w / T, (v) => (e.w = Math.max(1, Math.round(v)) * T)),
    ];
    default: return [];
  }
}

function renderProps() {
  const box = $("#props"), title = $("#selTitle"), acts = $("#selActions");
  box.replaceChildren();
  if (!S.sel) {
    title.textContent = "Nothing selected";
    acts.classList.add("hidden");
    box.appendChild(make("p", "hint", "Pick a tile or entity on the left, then click the level to place it. Click an object to edit its properties."));
    return;
  }
  const e = getEntity(S.sel.kind, S.sel.idx);
  if (e == null) { S.sel = null; return renderProps(); }
  title.textContent = LABEL[S.sel.kind];
  acts.classList.remove("hidden");
  for (const f of fieldsFor(S.sel.kind, e)) {
    const row = make("label");
    row.appendChild(make("span", null, f.label));
    let input;
    if (f.type === "textarea") { input = make("textarea"); input.rows = 3; input.value = f.get(); }
    else if (f.type === "select") {
      input = make("select");
      for (const opt of f.options) {
        const [val, text] = Array.isArray(opt) ? opt : [opt, opt];
        const o = make("option", null, text);
        o.value = val;
        if (String(f.get()) === String(val)) o.selected = true;
        input.appendChild(o);
      }
    } else {
      input = make("input");
      if (f.type === "checkbox") { input.type = "checkbox"; input.checked = !!f.get(); }
      else if (f.type === "number") { input.type = "number"; input.step = f.step ?? 1; input.value = f.get(); }
      else { input.type = "text"; input.value = f.get(); input.spellcheck = false; }
    }
    const live = f.type === "text" || f.type === "textarea";
    const apply = () => {
      let v;
      if (f.type === "checkbox") v = input.checked;
      else if (f.type === "number") { v = Number(input.value); if (!Number.isFinite(v)) return; }
      else v = input.value;
      f.set(v);
      commit();
      if (!live) renderProps();
    };
    input.addEventListener(live ? "input" : "change", apply);
    row.appendChild(input);
    box.appendChild(row);
  }
  if (S.sel.kind === "item" && e.npcIdx != null) {
    box.appendChild(make("p", "note", `Delivered to: ${S.model.npcs[e.npcIdx]?.name || "missing NPC"}`));
  }
  if (S.sel.kind === "npc") {
    const mates = S.model.items.filter((it) => it.npcIdx === S.sel.idx).length;
    box.appendChild(make("p", "note", mates ? `${mates} item(s) point here` : "No item points at this NPC yet"));
  }
}

function commit() {
  renderTiles();
  renderMarks();
  scheduleBake();
  scheduleDraft();
  validateSoon();
}

// ---------------------------------------------------------------- editing
function select(kind, idx) {
  S.sel = kind ? { kind, idx } : null;
  renderMarks();
  renderProps();
}

function paint(tx, ty, ch) {
  if (!inGrid(tx, ty)) return;
  if (S.model.grid[ty][tx] === ch) return;
  S.model.grid[ty][tx] = ch;
  renderTiles();
  markDirty();
}

function moveEntity(kind, e, dtx, dty) {
  switch (kind) {
    case "spawn": S.model.spawn += dtx; break;
    case "checkpoint": e.tx += dtx; break;
    case "npc": case "item": case "enemy": e.tx += dtx; e.ty += dty; break;
    case "mover": e.x0 += dtx * T; e.x1 += dtx * T; e.y0 += dty * T; e.y1 += dty * T; break;
    default: e.x += dtx * T; e.y += dty * T;
  }
}

function placeEntity(kind, tx, ty) {
  const m = S.model;
  let sel = null;
  switch (kind) {
    case "spawn": m.spawn = tx; sel = { kind: "spawn", idx: 0 }; break;
    case "checkpoint": m.checkpoints.push({ tx }); sel = { kind: "checkpoint", idx: m.checkpoints.length - 1 }; break;
    case "plate": m.plates.push({ x: tx * T, y: ty * T + 12, w: T, h: 4, ch: nextChannel(), need: 1 }); sel = { kind: "plate", idx: m.plates.length - 1 }; break;
    case "gate": m.gates.push({ x: tx * T + 3, y: (ty - 3) * T, w: 10, h: 3 * T, ch: nextChannel(), need: 1, latch: false }); sel = { kind: "gate", idx: m.gates.length - 1 }; break;
    case "lever": m.levers.push({ kind: "lever", x: tx * T, y: ty * T, w: T, h: T, ch: nextChannel(), timer: null, sync: null }); sel = { kind: "lever", idx: m.levers.length - 1 }; break;
    case "button": m.levers.push({ kind: "button", x: tx * T, y: ty * T, w: T, h: T, ch: nextChannel(), timer: 4, sync: null }); sel = { kind: "lever", idx: m.levers.length - 1 }; break;
    case "crate": m.blocks.push({ art: "crate", x: tx * T, y: ty * T, w: T, h: T, need: 1 }); sel = { kind: "block", idx: m.blocks.length - 1 }; break;
    case "heavy": m.blocks.push({ art: "heavy", x: tx * T, y: (ty - 1) * T, w: 2 * T, h: 2 * T, need: 2 }); sel = { kind: "block", idx: m.blocks.length - 1 }; break;
    case "boulder": m.blocks.push({ art: "boulder", x: tx * T, y: (ty - 2) * T, w: 3 * T, h: 3 * T, need: 2 }); sel = { kind: "block", idx: m.blocks.length - 1 }; break;
    case "mover": m.movers.push({ x0: tx * T, y0: ty * T, x1: (tx + 3) * T, y1: ty * T, w: 3 * T, speed: 35, ch: null, riders: null, load: null, pulley: null, side: null, range: null }); sel = { kind: "mover", idx: m.movers.length - 1 }; break;
    case "pulley": {
      const id = nextRope();
      for (const [off, side] of [[0, 1], [4, -1]]) m.movers.push({ x0: (tx + off) * T, y0: ty * T, x1: (tx + off) * T, y1: ty * T, w: 3 * T, speed: 45, ch: null, riders: null, load: null, pulley: id, side, range: 3 * T });
      sel = { kind: "mover", idx: m.movers.length - 2 };
      break;
    }
    case "bridge": m.bridges.push({ x: tx * T, y: ty * T + 8, w: 4 * T, h: 8, ch: nextChannel() }); sel = { kind: "bridge", idx: m.bridges.length - 1 }; break;
    case "flap": m.flaps.push({ x: tx * T, y: ty * T, w: T, h: T }); sel = { kind: "flap", idx: m.flaps.length - 1 }; break;
    case "npc": m.npcs.push({ art: "BUNNY", tx, ty, name: "New friend", say: "Could you help me?", thanks: "Thank you!" }); sel = { kind: "npc", idx: m.npcs.length - 1 }; break;
    case "item": m.items.push({ art: "CARROT", tx, ty, npcIdx: null }); sel = { kind: "item", idx: m.items.length - 1 }; break;
    case "bone": m.items.push({ art: "BONE", tx, ty, npcIdx: null }); sel = { kind: "item", idx: m.items.length - 1 }; break;
    case "beetle": m.enemies.push({ tx, ty }); sel = { kind: "enemy", idx: m.enemies.length - 1 }; break;
    case "sign": m.signs.push({ x: tx * T + 8, y: (ty + 1) * T, text: "Sign text" }); sel = { kind: "sign", idx: m.signs.length - 1 }; break;
    case "exit": m.exit = { x: tx * T, y: (ty - 3) * T + 8, w: 3 * T, h: 40 }; sel = { kind: "exit", idx: 0 }; break;
    default: return;
  }
  if (sel) select(sel.kind, sel.idx);
  commit();
}

function deleteSel() {
  if (!S.sel) return;
  const { kind, idx } = S.sel;
  if (kind === "spawn") S.model.spawn = null;
  else if (kind === "exit") S.model.exit = null;
  else {
    S.model[ARRAYS[kind]].splice(idx, 1);
    if (kind === "npc") S.model.items.forEach((it) => {
      if (it.npcIdx === idx) it.npcIdx = null;
      else if (it.npcIdx != null && it.npcIdx > idx) it.npcIdx--;
    });
  }
  S.sel = null;
  commit();
}

function duplicateSel() {
  if (!S.sel) return;
  const kind = S.sel.kind;
  if (kind === "spawn" || kind === "exit") return;
  const src = getEntity(kind, S.sel.idx);
  const copy = clone(src);
  const arr = S.model[ARRAYS[kind]];
  moveEntity(kind, copy, 1, 0);
  arr.push(copy);
  select(kind, arr.length - 1);
  commit();
}

// ---------------------------------------------------------------- validation
function validateNow() {
  const m = S.model, out = [];
  const bad = (text, tx, ty) => out.push({ level: "err", text, tx, ty });
  const warn = (text, tx, ty) => out.push({ level: "warn", text, tx, ty });
  const floorUnder = (tx, ty) => isSolid(tx, ty);

  if (m.spawn == null) bad("No spawn: place one (b.spawn).");
  else if (m.spawn < 0 || m.spawn >= m.W) bad("Spawn is outside the level width.", m.spawn, 0);
  if (!m.exit) bad("No den/exit: place one (b.exit).");
  if (m.exit) {
    const floor = Math.round((m.exit.y + m.exit.h) / T);
    const tx0 = Math.floor(m.exit.x / T), tx1 = Math.floor((m.exit.x + m.exit.w - 1) / T);
    let ok = false;
    for (let tx = tx0; tx <= tx1; tx++) if (floorUnder(tx, floor) || floorUnder(tx, floor + 1)) ok = true;
    if (!ok) bad("Exit has no floor under it.", tx0, floor);
    if (m.exit.x + m.exit.w > m.W * T) bad("Exit sticks out past the right edge.", tx1, floor);
  }

  if (!m.checkpoints.length) bad("No checkpoint: respawning needs at least one (b.cp).", m.spawn ?? 0, m.gy);
  for (let i = 1; i < m.checkpoints.length; i++) {
    if (m.checkpoints[i].tx < m.checkpoints[i - 1].tx) warn(`Checkpoints are out of order (${m.checkpoints[i - 1].tx} then ${m.checkpoints[i].tx}).`, m.checkpoints[i].tx, m.gy);
    if (m.checkpoints[i].tx === m.checkpoints[i - 1].tx) warn(`Two checkpoints on tile ${m.checkpoints[i].tx}.`, m.checkpoints[i].tx, m.gy);
  }
  if (m.spawn != null && m.checkpoints.length && m.checkpoints[0].tx > m.spawn + 2)
    warn(`First checkpoint (${m.checkpoints[0].tx}) is to the right of the spawn (${m.spawn}).`, m.checkpoints[0].tx, m.gy);

  const chan = new Set([...m.plates.map((p) => p.ch), ...m.levers.map((l) => l.ch)]);
  m.gates.forEach((g) => {
    if (!chan.has(g.ch)) bad(`Gate ${g.ch} has no plate, lever or button on that channel.`, Math.floor(g.x / T), Math.floor((g.y + g.h) / T));
  });
  m.bridges.forEach((b) => {
    if (!chan.has(b.ch)) bad(`Bridge ${b.ch} has no plate, lever or button on that channel.`, Math.floor(b.x / T), Math.floor(b.y / T));
  });
  m.levers.forEach((l) => {
    if (l.kind === "button" && l.sync && !m.levers.some((o) => o !== l && o.sync === l.sync))
      warn(`Sync button ${l.ch} is alone in group ${l.sync}: nobody can press it together.`, Math.floor(l.x / T), Math.floor(l.y / T));
  });

  const npcUsed = new Set(m.items.map((it) => it.npcIdx).filter((v) => v != null));
  m.npcs.forEach((n, i) => {
    if (!npcUsed.has(i)) warn(`NPC ${n.name || n.art} has no item to find (fine for a meet-and-greet like Rigby).`, n.tx, n.ty);
    if (!ART[n.art]) bad(`NPC art "${n.art}" is not in src/art.js.`, n.tx, n.ty);
    if (WALL.includes(charAt(n.tx, n.ty))) bad(`NPC ${n.name || n.art} is inside a solid tile.`, n.tx, n.ty);
  });
  m.items.forEach((it) => {
    if (!ART[it.art]) bad(`Item art "${it.art}" is not in src/art.js.`, it.tx, it.ty);
    if (WALL.includes(charAt(it.tx, it.ty))) bad(`Item ${it.art} is inside a solid tile.`, it.tx, it.ty);
    if (it.npcIdx == null && it.art !== "KEY" && it.art !== "BONE") warn(`${it.art} is a friend item with no NPC to deliver to.`, it.tx, it.ty);
    if (it.npcIdx != null && !m.npcs[it.npcIdx]) bad(`Item ${it.art} points at a missing NPC.`, it.tx, it.ty);
  });

  const keys = m.items.filter((it) => it.art === "KEY");
  for (let i = 0; i < m.items.length; i++)
    for (let j = i + 1; j < m.items.length; j++) {
      const a = m.items[i], b = m.items[j];
      if (a.tx !== b.tx || a.ty !== b.ty) continue;
      if (a.art === "KEY" && b.art === "KEY") bad(`Two keys on tile ${a.tx},${a.ty}.`, a.tx, a.ty);
      else warn(`Two items overlap on tile ${a.tx},${a.ty}.`, a.tx, a.ty);
    }
  if (keys.length && m.exit) {
    const before = keys.filter((k) => k.tx * T < m.exit.x);
    if (!before.length) bad("The den is locked but every key sits past the exit.", Math.floor(m.exit.x / T), Math.floor(m.exit.y / T));
  }
  if (!keys.length && m.exit) warn("No key in this level: the den will open without one.");

  m.enemies.forEach((e) => {
    if (WALL.includes(charAt(e.tx, e.ty))) warn(`Beetle at ${e.tx},${e.ty} starts inside a solid tile.`, e.tx, e.ty);
  });
  m.signs.forEach((s) => {
    if (s.x - 8 < 0) warn("A sign is off the left edge.", 0, Math.floor(s.y / T));
  });

  const right = (e) => e.x + e.w;
  m.plates.forEach((p) => { if (right(p) > m.W * T) bad("Plate is past the right edge.", Math.floor(p.x / T), Math.floor(p.y / T)); });
  m.gates.forEach((g) => { if (right(g) > m.W * T) bad("Gate is past the right edge.", Math.floor(g.x / T), Math.floor(g.y / T)); });
  m.bridges.forEach((b) => { if (right(b) > m.W * T) bad("Bridge is past the right edge.", Math.floor(b.x / T), Math.floor(b.y / T)); });
  m.movers.forEach((v) => {
    for (const [x, y, tag] of [[v.x0, v.y0, "start"], [v.x1, v.y1, "end"]])
      if (x < 0 || x + v.w > m.W * T || y < 0 || y > m.H * T) bad(`Moving platform ${tag} is outside the level.`, Math.floor(x / T), Math.floor(y / T));
    if (v.pulley != null && m.movers.filter((o) => o.pulley === v.pulley).length !== 2)
      bad(`Pulley rope ${v.pulley} does not have exactly two platforms.`, Math.floor(v.x0 / T), Math.floor(v.y0 / T));
    if (v.riders && v.load) bad("A lift can need riders or a load, not both.", Math.floor(v.x0 / T), Math.floor(v.y0 / T));
  });
  m.blocks.forEach((b) => { if (right(b) > m.W * T) bad(`${b.art} is past the right edge.`, Math.floor(b.x / T), Math.floor(b.y / T)); });
  m.npcs.forEach((n) => { if (n.tx >= m.W) bad(`NPC ${n.name} is past the right edge.`, n.tx, n.ty); });
  m.items.forEach((it) => { if (it.tx >= m.W) bad(`Item ${it.art} is past the right edge.`, it.tx, it.ty); });

  const th = m.theme || {};
  if (!Array.isArray(th.sky) || th.sky.length < 3) bad("theme.sky needs 3 colours (skyLayer).");
  for (const k of ["far", "mid"]) if (!Array.isArray(th[k]) || th[k].length < 2) bad(`theme.${k} needs 2 colours (hillsLayer); 3 when it has trees.`);
  if (!Array.isArray(th.bg) || th.bg.length < 3) bad("theme.bg needs 3 numbers (the backdrop colour).");

  const badChars = new Set();
  m.grid.forEach((row) => row.forEach((ch) => { if (!TILE_COLOR[ch]) badChars.add(ch); }));
  if (badChars.size) bad(`Unknown tile character(s): ${[...badChars].join(" ")}`);

  if (!out.some((p) => p.level === "err")) out.unshift({ level: "ok", text: `Looks good: ${countsText()}`, tx: null, ty: null });
  S.problems = out;
  renderProblems();
  return out;
}
let valT = 0;
function validateSoon() { clearTimeout(valT); valT = setTimeout(validateNow, 160); }

function countsText() {
  const m = S.model;
  const items = [
    ["plates", m.plates.length], ["gates", m.gates.length], ["switches", m.levers.length], ["platforms", m.movers.length],
    ["bridges", m.bridges.length], ["blocks", m.blocks.length], ["NPCs", m.npcs.length], ["items", m.items.length],
    ["beetles", m.enemies.length], ["signs", m.signs.length], ["checkpoints", m.checkpoints.length],
  ].filter(([, n]) => n);
  return `${m.W}×${m.H} · ${items.map(([k, n]) => `${n} ${k}`).join(", ") || "empty"}`;
}

function renderProblems() {
  const ul = $("#problems");
  ul.replaceChildren();
  const errs = S.problems.filter((p) => p.level === "err").length;
  const warns = S.problems.filter((p) => p.level === "warn").length;
  $("#probCount").textContent = errs || warns ? `${errs} error${errs === 1 ? "" : "s"}, ${warns} warning${warns === 1 ? "" : "s"}` : "";
  for (const p of S.problems) {
    const li = make("li", p.level, (p.level === "err" ? "✕ " : p.level === "warn" ? "! " : "✓ ") + p.text);
    if (p.tx != null) li.addEventListener("click", () => {
      tileToClient(p.tx, p.ty ?? m_gy(), true);
      renderMarks();
    });
    ul.appendChild(li);
  }
}
const m_gy = () => (S.model ? S.model.gy : 16);

// ---------------------------------------------------------------- export
function tileRects() {
  const m = S.model, out = [], open = new Map();
  for (let y = 0; y < m.H; y++) {
    const runs = [];
    for (let x = 0; x < m.W;) {
      const ch = m.grid[y][x] ?? ".";
      let x1 = x;
      while (x1 + 1 < m.W && (m.grid[y][x1 + 1] ?? ".") === ch) x1++;
      runs.push({ x0: x, x1, ch });
      x = x1 + 1;
    }
    const next = new Map();
    for (const r of runs) {
      const key = `${r.x0},${r.x1},${r.ch}`;
      const prev = open.get(key);
      if (prev) { prev.y1 = y; next.set(key, prev); } else next.set(key, { ...r, y0: y, y1: y });
    }
    for (const [key, r] of open) if (!next.has(key)) out.push(r);
    open.clear();
    for (const [key, v] of next) open.set(key, v);
  }
  out.push(...open.values());
  return out.filter((r) => r.ch !== ".").sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

function exportCode() {
  const m = S.model, fn = /^[A-Za-z_$][\w$]*$/.test(m.fn) ? m.fn : "myChapter";
  const rows = [`  const b = builder(${m.W}, ${JSON.stringify(m.name)}, ${JSON.stringify(m.sub)},`, `    ${jsVal(m.theme)}${m.H !== 22 || m.gy !== 16 ? `, ${m.H}, ${m.gy}` : ""});`, "  const { fill, GY } = b;"];
  const lines = [];
  lines.push(`// ------------------------------------------------------------------ Chapter (exported from tools/level-editor.html)`);
  lines.push(`function ${fn}() {`);
  lines.push(...rows);
  for (const r of tileRects()) lines.push(`  fill(${r.x0}, ${r.y0}, ${r.x1}, ${r.y1}, ${q(r.ch)});`);
  lines.push("");
  if (m.spawn != null) lines.push(`  b.spawn(${m.spawn});`);
  for (const c of m.checkpoints) lines.push(`  b.cp(${c.tx});`);
  for (const s of m.signs) lines.push(`  b.sign(${Math.round((s.x - 8) / T)}, ${Math.round(s.y / T - 1)}, ${JSON.stringify(s.text)});`);
  for (const e of m.enemies) lines.push(`  b.beetle(${e.tx}, ${e.ty});`);
  for (const f of m.flaps) lines.push(`  b.flap(${Math.round(f.x / T)}, ${Math.round(f.y / T)});`);

  // NPCs get a variable name when an item points at them, like the hand-written chapters
  const names = new Map();
  m.npcs.forEach((n, i) => {
    if (!m.items.some((it) => it.npcIdx === i)) return;
    let base = fnNameFrom(n.name);
    if (base === "myChapter") base = "friend";
    let name = base, k = 2;
    while ([...names.values()].includes(name)) name = base + k++;
    names.set(i, name);
  });
  m.npcs.forEach((n, i) => {
    const args = `${q(n.art)}, ${n.tx}, ${n.ty}, ${JSON.stringify(n.name)}, ${JSON.stringify(n.say)}, ${JSON.stringify(n.thanks)}`;
    lines.push(names.has(i) ? `  const ${names.get(i)} = b.npc(${args});` : `  b.npc(${args});`);
  });
  for (const it of m.items) {
    if (it.art === "BONE") { lines.push(`  b.bone(${it.tx}, ${it.ty});`); continue; }
    const ref = it.npcIdx != null ? names.get(it.npcIdx) || "null" : "null";
    lines.push(`  b.item(${q(it.art)}, ${it.tx}, ${it.ty}, ${ref});`);
  }

  for (const p of m.plates) {
    const opts = p.need !== 1 || p.w !== T ? `, ${jsVal({ ...(p.need !== 1 ? { need: p.need } : {}), ...(p.w !== T ? { w: p.w / T } : {}) })}` : "";
    lines.push(`  b.plate(${Math.round(p.x / T)}, ${Math.round((p.y - 12) / T)}, ${q(p.ch)}${opts});`);
  }
  for (const g of m.gates) {
    const rows = Math.round(g.h / T), floor = Math.round((g.y + g.h) / T);
    const opts = { rows, ...(g.need !== 1 ? { need: g.need } : {}), ...(g.latch ? { latch: true } : {}), pillar: false };
    lines.push(`  b.gate(${Math.round((g.x - 3) / T)}, ${floor}, ${q(g.ch)}, ${jsVal(opts)});`);
  }
  for (const l of m.levers) {
    const tx = Math.round(l.x / T), ty = Math.round(l.y / T);
    if (l.kind === "lever") lines.push(`  b.lever(${tx}, ${ty}, ${q(l.ch)});`);
    else if (l.sync) lines.push(`  b.button(${tx}, ${ty}, ${q(l.ch)}, ${jsVal({ sync: l.sync })});`);
    else lines.push(`  b.button(${tx}, ${ty}, ${q(l.ch)}, ${jsVal({ timer: l.timer ?? 4 })});`);
  }
  for (const br of m.bridges) lines.push(`  b.bridge(${Math.round(br.x / T)}, ${Math.round((br.x + br.w) / T - 1)}, ${Math.round((br.y - 8) / T)}, ${q(br.ch)});`);

  const ropes = new Set();
  for (const v of m.movers) {
    if (v.pulley != null) {
      if (ropes.has(v.pulley)) continue;
      ropes.add(v.pulley);
      const pair = m.movers.filter((o) => o.pulley === v.pulley);
      if (pair.length !== 2) continue;
      const a = pair.find((o) => o.side !== -1) || pair[0], b2 = pair.find((o) => o !== a) || pair[1];
      const range = v.range ?? T;
      lines.push(`  b.pulley(${Math.round(a.x0 / T)}, ${Math.round(b2.x0 / T)}, ${Math.round(a.y0 / T)}, ${pxT(range)}, ${num(a.w / T)});`);
      continue;
    }
    const opts = [`x0: ${num(v.x0 / T)} * T`, `y0: ${num(v.y0 / T)} * T`, `x1: ${num(v.x1 / T)} * T`, `y1: ${num(v.y1 / T)} * T`, `w: ${num(v.w / T)} * T`, `speed: ${num(+v.speed)}`];
    if (v.ch) opts.push(`ch: ${q(v.ch)}`);
    if (v.riders) opts.push(`riders: ${+v.riders}`);
    if (v.load) opts.push(`load: ${+v.load}`);
    lines.push(`  b.mover({ ${opts.join(", ")} });`);
  }
  for (const b of m.blocks) {
    const tx = Math.round(b.x / T), ty = Math.round((b.y + b.h) / T - 1);
    const def = b.art === "crate" ? { h: T, need: 1 } : b.art === "heavy" ? { h: 2 * T, need: 2 } : { h: 3 * T, need: 2 };
    if (b.need !== def.need || b.h !== def.h) lines.push(`  b.L.blocks.push({ art: ${q(b.art)}, x: ${tx} * T, y: ${b.y / T} * T, w: ${b.w / T} * T, h: ${b.h / T} * T, need: ${b.need} });`);
    else if (b.art === "crate") lines.push(`  b.crate(${tx}, ${ty});`);
    else if (b.art === "heavy") lines.push(`  b.heavy(${tx}, ${ty});`);
    else lines.push(`  b.boulder(${tx}, ${ty});`);
  }
  if (m.exit) lines.push(`  b.exit(${Math.round(m.exit.x / T)}, ${Math.round((m.exit.y - 8) / T + 3)});`);
  lines.push("  return b.L;");
  lines.push("}");
  lines.push("");
  lines.push(`// register it with the others: LEVELS.push(${fn});`);
  return lines.join("\n");
}

function showSheet(title, text) {
  $("#sheetTitle").textContent = title;
  $("#sheetText").value = text;
  $("#sheet").classList.remove("hidden");
}
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("show"), 1600);
}

// ---------------------------------------------------------------- drafts
let draftT = 0;
function markDirty() { scheduleDraft(); scheduleBake(); validateSoon(); }
function scheduleDraft() { clearTimeout(draftT); draftT = setTimeout(saveDraft, 600); }
function saveDraft(notify) {
  writeJSON(DRAFT(S.chapter), { savedAt: Date.now(), level: levelJSON() });
  if (notify) toast("Draft saved in this browser");
}
// A draft from an older editor or a half-written save falls back to the chapter itself.
function readDraft(i) {
  return readJSON(DRAFT(i), null, (v) =>
    (v && typeof v === "object" && v.level && typeof v.level === "object"
      ? { savedAt: Number.isFinite(v.savedAt) ? v.savedAt : 0, level: v.level }
      : null));
}

// ---------------------------------------------------------------- chapters
function loadChapter(i) {
  S.chapter = clamp(i, 0, LEVELS.length - 1);
  const draft = readDraft(S.chapter);
  let drafted = null;
  if (draft) { try { drafted = normalizeModel(draft.level); } catch {} }
  S.model = drafted || fromLevel(LEVELS[S.chapter]());
  S.sel = null;
  S.problems = [];
  $("#chapter").value = String(S.chapter);
  render();
  validateNow();
  // open on the playing field, not on the empty sky rows
  viewport.scrollTop = Math.max(0, (S.model.gy - 9) * T * S.zoom - 20);
  viewport.scrollLeft = 0;
  if (drafted && draft.savedAt) toast(`Restored this chapter's draft (${new Date(draft.savedAt).toLocaleString()})`);
}

// ---------------------------------------------------------------- playtest
function playtest() {
  const runtime = toRuntime(S.model);
  if (!writeJSON(DEV_KEY, runtime, "sessionStorage")) return toast("Could not stash the level (storage blocked)");
  $("#playName").textContent = `${S.model.name} · ${S.model.W}×${S.model.H} · ${S.model.blocks.length} blocks`;
  $("#playWrap").classList.remove("hidden");
  $("#gameFrame").src = new URL("../game.html#dev&go", location.href).href;
}
function stopPlaytest() {
  $("#gameFrame").src = "about:blank";
  $("#playWrap").classList.add("hidden");
}

// ---------------------------------------------------------------- UI wiring
function buildPalette() {
  const pal = $("#palette");
  const selChip = make("button", "chip", "◻ select");
  selChip.title = "Select and move objects";
  selChip.addEventListener("click", () => setMode("select"));
  selChip.dataset.mode = "select";
  pal.appendChild(selChip);
  for (const [ch, name, col] of TILES) {
    const b = make("button", "chip");
    const sw = make("span", "sw");
    sw.style.background = col;
    b.append(sw, make("span", null, `${ch} ${name}`));
    b.dataset.tile = ch;
    b.title = `${ch} · ${name}`;
    b.addEventListener("click", () => { S.tile = ch; setMode("tile"); });
    pal.appendChild(b);
  }
  const ents = $("#ents");
  for (const [kind, label] of ENT_PALETTE) {
    const b = make("button", "chip", label);
    b.dataset.ent = kind;
    b.addEventListener("click", () => { S.entityKind = kind; setMode("entity"); });
    ents.appendChild(b);
  }
}

function setMode(mode) {
  S.mode = mode;
  stage.classList.toggle("placing", mode !== "select");
  for (const b of document.querySelectorAll("#palette .chip")) b.classList.toggle("on", mode === "tile" ? b.dataset.tile === S.tile : b.dataset.mode === "select" && mode === "select");
  for (const b of document.querySelectorAll("#ents .chip")) b.classList.toggle("on", mode === "entity" && b.dataset.ent === S.entityKind);
  if (mode !== "select") select(null);
}

function buildSprites() {
  const box = $("#sprites");
  for (const name of SORTED_SPRITES) {
    const art = ART[name];
    const card = make("button", "sp2");
    card.title = `${name} · ${art.w}×${art.h} · ${art.n} frame${art.n > 1 ? "s" : ""}`;
    const img = make("i");
    const scale = Math.max(2, Math.min(4, Math.floor(56 / Math.max(art.w, art.h)) || 1));
    img.style.backgroundImage = `url(${art.url})`;
    img.style.backgroundSize = `${art.w * art.n * scale}px ${art.h * scale}px`;
    img.style.width = `${Math.min(66, art.w * scale)}px`;
    img.style.height = `${Math.min(34, art.h * scale)}px`;
    const nm = make("b", null, name);
    card.append(img, nm);
    const rank = spriteRank(name);
    if (rank < 2) card.append(make("u", null, rank === 0 ? "npc" : "item"));
    card.addEventListener("click", () => {
      for (const c of box.children) c.classList.toggle("on", c === card);
      const sel = S.sel && getEntity(S.sel.kind, S.sel.idx);
      if (S.sel && (S.sel.kind === "npc" || S.sel.kind === "item") && sel) {
        sel.art = name;
        renderProps();
        commit();
        toast(`${S.sel.kind} art set to ${name}`);
      } else {
        toast(`${name} · ${art.w}×${art.h}${rank === 0 ? " · NPC" : rank === 1 ? " · item" : ""}`);
      }
    });
    box.appendChild(card);
  }
}

function wire() {
  $("#chapter").addEventListener("change", (e) => loadChapter(+e.target.value));
  $("#zoomIn").addEventListener("click", () => { S.zoom = clamp(S.zoom + 1, 1, 4); render(); });
  $("#zoomOut").addEventListener("click", () => { S.zoom = clamp(S.zoom - 1, 1, 4); render(); });
  $("#showGrid").addEventListener("change", (e) => { S.grid = e.target.checked; renderTiles(); });
  $("#artView").addEventListener("change", (e) => {
    S.art = e.target.checked;
    renderTiles();
    if (S.art) scheduleBake(0);
  });
  $("#w").addEventListener("change", (e) => {
    const m = S.model, W = clamp(Math.round(+e.target.value) || m.W, 20, 400);
    for (const row of m.grid) { while (row.length < W) row.push("."); row.length = W; }
    m.W = W;
    render(); markDirty();
  });
  $("#h").addEventListener("change", (e) => {
    const m = S.model, H = clamp(Math.round(+e.target.value) || m.H, 8, 40);
    while (m.grid.length < H) m.grid.push(Array(m.W).fill("."));
    m.grid.length = H;
    m.H = H;
    m.gy = clamp(m.gy, 1, H - 1);
    render(); markDirty();
  });
  $("#gy").addEventListener("change", (e) => { S.model.gy = clamp(Math.round(+e.target.value), 1, S.model.H - 1); render(); markDirty(); });
  $("#validateBtn").addEventListener("click", () => { validateNow(); $("#right").scrollTop = 1e6; });
  $("#codeBtn").addEventListener("click", () => showSheet("Export · builder block", exportCode()));
  $("#jsonBtn").addEventListener("click", () => showSheet("Export · JSON", JSON.stringify(levelJSON(), null, 2)));
  $("#importBtn").addEventListener("click", () => $("#fileIn").click());
  $("#fileIn").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      S.model = normalizeModel(JSON.parse(await file.text()));
      S.sel = null;
      render(); markDirty();
      toast(`Imported ${file.name}`);
    } catch (err) { toast("Import failed: " + err.message); }
    e.target.value = "";
  });
  $("#saveBtn").addEventListener("click", () => saveDraft(true));
  $("#revertBtn").addEventListener("click", () => {
    removeKey(DRAFT(S.chapter));
    S.model = fromLevel(LEVELS[S.chapter]());
    S.sel = null;
    render(); validateNow();
    toast("Reverted to the chapter in src/level.js");
  });
  $("#playBtn").addEventListener("click", playtest);
  $("#backBtn").addEventListener("click", stopPlaytest);
  $("#sheetClose").addEventListener("click", () => $("#sheet").classList.add("hidden"));
  $("#copyBtn").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($("#sheetText").value); toast("Copied"); } catch { $("#sheetText").select(); toast("Press ⌘/Ctrl+C"); }
  });
  $("#delBtn").addEventListener("click", deleteSel);
  $("#dupBtn").addEventListener("click", duplicateSel);
  $("#fnName").addEventListener("input", (e) => { S.model.fn = e.target.value; scheduleDraft(); });
  $("#lvName").addEventListener("input", (e) => { S.model.name = e.target.value; scheduleDraft(); });
  $("#lvSub").addEventListener("input", (e) => { S.model.sub = e.target.value; scheduleDraft(); });
  $("#themeApply").addEventListener("click", () => {
    try {
      const theme = JSON.parse($("#themeText").value);
      S.model.theme = theme;
      markDirty();
      toast("Theme applied");
    } catch (err) { toast("Theme JSON is invalid: " + err.message); }
  });
  window.addEventListener("keydown", (e) => {
    const tag = e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if ((e.key === "Delete" || e.key === "Backspace") && S.sel) { e.preventDefault(); deleteSel(); }
    if (e.key === "Escape") { $("#sheet").classList.add("hidden"); select(null); setMode("select"); }
    if (e.key === "Enter" && e.altKey) playtest();
  });

  // tile painting
  let painting = null, lastTile = null;
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointerdown", (e) => {
    if (!S.model) return;
    const p = tileAtEvent(e);
    if (S.mode === "entity") { placeEntity(S.entityKind, p.tx, p.ty); return; }
    if (S.mode === "select") { select(null); return; }
    const ch = e.button === 2 ? "." : S.tile;
    painting = ch;
    lastTile = p;
    paint(p.tx, p.ty, ch);
    canvas.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!painting) return;
    const p = tileAtEvent(e);
    if (lastTile) {
      // fill the gap between events so a fast drag doesn't leave holes
      const dx = p.tx - lastTile.tx, dy = p.ty - lastTile.ty, steps = Math.max(Math.abs(dx), Math.abs(dy));
      for (let i = 1; i <= steps; i++) paint(lastTile.tx + Math.round((dx * i) / steps), lastTile.ty + Math.round((dy * i) / steps), painting);
    }
    paint(p.tx, p.ty, painting);
    lastTile = p;
  });
  window.addEventListener("pointerup", () => { if (painting) { painting = null; lastTile = null; markDirty(); } });

  // entity select + drag
  let drag = null;
  marks.addEventListener("pointerdown", (e) => {
    if (S.mode !== "select") return;
    const t = e.target.closest(".ent");
    if (!t || !S.model) return;
    const kind = t.dataset.kind, idx = +t.dataset.idx;
    select(kind, idx);
    drag = { kind, e: getEntity(kind, idx), last: tileAtEvent(e) };
    e.preventDefault();
  });
  window.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const p = tileAtEvent(e);
    const dtx = p.tx - drag.last.tx, dty = p.ty - drag.last.ty;
    if (!dtx && !dty) return;
    moveEntity(drag.kind, drag.e, dtx, dty);
    drag.last = p;
    renderMarks();
    renderProps();
    markDirty();
  });
  window.addEventListener("pointerup", () => { if (drag) { drag = null; commit(); } });
}

function boot() {
  const sel = $("#chapter");
  LEVELS.forEach((mk, i) => {
    const L = mk();
    sel.appendChild(new Option(`${i + 1}. ${L.name.replace(/^Chapter \d+ · /, "")}`, String(i)));
  });
  buildPalette();
  buildSprites();
  wire();
  setMode("select");
  S.zoom = window.innerWidth < 700 ? 1 : 2;
  loadChapter(0);
  validateNow();
}

window.__editor = {
  state: S,
  get model() { return S.model; },
  loadChapter, exportCode, levelJSON, validate: validateNow, toRuntime, playtest, stopPlaytest,
  select, placeEntity, paint, deleteSel, tileToClient, countsText,
  counts: () => {
    const m = S.model;
    return { W: m.W, H: m.H, spawn: m.spawn, exit: !!m.exit, checkpoints: m.checkpoints.length, plates: m.plates.length, gates: m.gates.length, levers: m.levers.length, movers: m.movers.length, bridges: m.bridges.length, blocks: m.blocks.length, flaps: m.flaps.length, signs: m.signs.length, npcs: m.npcs.length, items: m.items.length, enemies: m.enemies.length };
  },
  importJSON(text) {
    S.model = normalizeModel(JSON.parse(text));
    S.sel = null;
    render(); markDirty();
    return S.model;
  },
};

boot();
