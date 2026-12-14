// Browser storage that never throws.
//
// Private mode, a disabled store, quota errors, and corrupt or older JSON all
// degrade to a sane value instead of breaking the menu. A value that could not
// be written is kept in memory for the rest of the session, so the game still
// plays (it just won't be there after a reload).

const memory = new Map();
const memKey = (kind, key) => `${kind}:${key}`;

function store(kind) {
  try {
    const s = window[kind];
    if (s && typeof s.getItem === "function") return s;
  } catch {}
  return null;
}

export function readString(key, fallback = null, kind = "localStorage") {
  const k = memKey(kind, key);
  if (memory.has(k)) return memory.get(k);
  const s = store(kind);
  if (s) {
    try {
      const v = s.getItem(key);
      if (v !== null) return v;
    } catch {}
  }
  return fallback;
}

export function writeString(key, value, kind = "localStorage") {
  const k = memKey(kind, key);
  const s = store(kind);
  if (s) {
    try {
      s.setItem(key, String(value));
      memory.delete(k);
      return true;
    } catch {}
  }
  memory.set(k, String(value));
  return false;
}

export function removeKey(key, kind = "localStorage") {
  memory.delete(memKey(kind, key));
  const s = store(kind);
  if (!s) return false;
  try {
    s.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

// Parse JSON and let `validate` shape it. A parse error, a value the validator
// rejects, or no value at all returns the fallback.
export function readJSON(key, fallback, validate = null, kind = "localStorage") {
  const raw = readString(key, null, kind);
  if (raw == null) return fallback;
  try {
    const value = JSON.parse(raw);
    const out = validate ? validate(value) : value;
    return out === undefined ? fallback : out;
  } catch {
    return fallback;
  }
}

export function writeJSON(key, value, kind = "localStorage") {
  let text;
  try {
    text = JSON.stringify(value);
  } catch {
    return false;
  }
  return writeString(key, text, kind);
}
