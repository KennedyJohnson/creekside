import test from "node:test";
import assert from "node:assert/strict";
import { LEVELS, T } from "../src/level.js";

const TILES = new Set(["#", "S", "W", "^", ".", "D", "C", "M", "B", "X", "O", "P", "r", "u", "F", "G", "<", ">", "T", "I"]);

test("twelve chapters with valid grids, spawn and exit", () => {
  assert.equal(LEVELS.length, 12);
  for (const build of LEVELS) {
    const L = build();
    assert.ok(L.name, "chapter has a name");
    assert.ok(L.W > 0 && L.H > 0, `${L.name}: size`);
    assert.equal(L.grid.length, L.H, `${L.name}: row count`);
    for (const row of L.grid) assert.equal(row.length, L.W, `${L.name}: row width`);
    for (const row of L.grid) for (const ch of row) assert.ok(TILES.has(ch), `${L.name}: unknown tile ${ch}`);
    assert.equal(typeof L.spawn, "number", `${L.name}: spawn`);
    assert.ok(L.exit && L.exit.w > 0 && L.exit.h > 0, `${L.name}: exit`);
    assert.ok(L.checkpoints.some((cp) => cp.tx <= L.spawn), `${L.name}: spawn has a checkpoint`);
    for (const cp of L.checkpoints) assert.ok(cp.tx * T < L.W * T, `${L.name}: checkpoint in bounds`);
  }
});

test("every chapter has a bot route", async () => {
  for (let n = 1; n <= LEVELS.length; n++) {
    const mod = await import(`../src/routes/c${n}.js`);
    assert.equal(typeof mod.default, "function", `c${n}: default export`);
    const ctx = new Proxy({}, { get: () => () => {} });
    const steps = mod.default(ctx);
    assert.ok(Array.isArray(steps) && steps.length > 0, `c${n}: steps`);
    for (const step of steps) {
      assert.ok(Array.isArray(step) && typeof step[0] === "string" && typeof step[1] === "function", `c${n}: step shape`);
    }
  }
});
