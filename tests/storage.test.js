import test from "node:test";
import assert from "node:assert/strict";
import { readString, writeString, removeKey, readJSON, writeJSON } from "../src/storage.js";

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    dump: () => Object.fromEntries(data),
  };
}

test("memory fallback keeps values when storage is unavailable", () => {
  delete globalThis.window;
  assert.equal(writeString("k", "v"), false);
  assert.equal(readString("k"), "v");
  assert.equal(removeKey("k"), false);
  assert.equal(readString("k"), null);
  assert.equal(readString("missing", "fallback"), "fallback");
});

test("writes and reads through window.localStorage", () => {
  const localStorage = fakeStorage();
  globalThis.window = { localStorage };
  assert.equal(writeString("k", 42), true);
  assert.equal(readString("k"), "42");
  assert.equal(removeKey("k"), true);
  assert.equal(readString("k"), null);
  delete globalThis.window;
});

test("storage throws degrade to memory", () => {
  globalThis.window = {
    localStorage: {
      getItem() { throw new Error("blocked"); },
      setItem() { throw new Error("quota"); },
      removeItem() { throw new Error("blocked"); },
    },
  };
  assert.equal(writeString("k", "v"), false);
  assert.equal(readString("k"), "v");
  assert.equal(removeKey("k"), false);
  delete globalThis.window;
});

test("corrupt or rejected JSON returns the fallback", () => {
  const localStorage = fakeStorage({ bad: "x", wrong: '{"n":2}', ok: '{"n":1}' });
  globalThis.window = { localStorage };
  const shape = (v) => (v && typeof v.n === "number" ? v : undefined);
  assert.deepEqual(readJSON("missing", { n: 0 }, shape), { n: 0 });
  assert.deepEqual(readJSON("bad", { n: 0 }, shape), { n: 0 });
  assert.deepEqual(readJSON("wrong", { n: 0 }, (v) => (v.n === 1 ? v : undefined)), { n: 0 });
  assert.deepEqual(readJSON("ok", { n: 0 }, shape), { n: 1 });
  delete globalThis.window;
});

test("writeJSON refuses values that cannot be serialized", () => {
  const circular = {};
  circular.self = circular;
  delete globalThis.window;
  assert.equal(writeJSON("k", circular), false);
});
