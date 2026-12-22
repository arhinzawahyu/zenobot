// ─────────────────────────────────────────────
// Zenobyza · lib/aichat-store.js
// One small JSON file per person (state/aichat/<number>.json) + a tiny in-memory cache.
// Thousands of people cost disk space, not RAM: only the 150 most recently used records are kept in memory.
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { inState } from '../core/paths.js';
import { readJson, writeJsonAtomic } from '../core/state-io.js';
import { perSession, registerFlusher } from '../core/context.js';
import { newUserRecord } from './aichat-core.js';

const CACHE_MAX = 150;
const C = perSession(() => ({ users: new Map(), dirty: new Set(), timer: null }));
const dir = () => inState('aichat');
const safeKey = (key) => String(key || '').replace(/[^0-9a-z_-]/gi, '').slice(0, 40);
const fileOf = (key) => path.join(dir(), `${safeKey(key)}.json`);

function flushKey(key) {
  const rec = C.users.get(key);
  if (rec && C.dirty.has(key)) { writeJsonAtomic(fileOf(key), rec); }
  C.dirty.delete(key);
}
export function flushAll() {
  clearTimeout(C.timer); C.timer = null;
  for (const k of [...C.dirty]) { try { flushKey(k); } catch {} }
}
registerFlusher(() => { try { flushAll(); } catch {} });

export function getUser(key) {
  const k = safeKey(key);
  if (!k) return newUserRecord();
  if (C.users.has(k)) { const r = C.users.get(k); C.users.delete(k); C.users.set(k, r); return r; }   // most-recently-used last
  const rec = { ...newUserRecord(), ...(readJson(fileOf(k), null) || {}) };
  C.users.set(k, rec);
  while (C.users.size > CACHE_MAX) {
    const oldest = C.users.keys().next().value;
    flushKey(oldest); C.users.delete(oldest);
  }
  return rec;
}

/** call after changing a record; the file is written a moment later (many messages → one write) */
export function saveUser(key) {
  const k = safeKey(key);
  if (!k) return;
  C.dirty.add(k);
  if (!C.timer) { C.timer = setTimeout(() => { C.timer = null; flushAll(); }, 1500); C.timer.unref?.(); }
}

export function deleteUser(key) {
  const k = safeKey(key);
  C.users.delete(k); C.dirty.delete(k);
  try { fs.unlinkSync(fileOf(k)); return true; } catch { return false; }
}

export function countUsers() { try { return fs.readdirSync(dir()).filter((f) => f.endsWith('.json')).length; } catch { return 0; } }
