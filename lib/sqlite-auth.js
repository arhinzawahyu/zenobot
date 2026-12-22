// ─────────────────────────────────────────────
//  Zenobyza · lib/sqlite-auth.js
//  Baileys auth state stored in ONE SQLite file (built-in node:sqlite, Node >= 22.13).
//
//    instances/<id>/session/auth.db     ← login + every Signal key (WAL mode, atomic writes)
//    instances/<id>/session/creds.json  ← tiny mirror of the login only (other code checks it exists)
//
//  • First start on an old install: creds.json + the old key files are imported into auth.db once,
//    then the thousands of tiny key files are deleted. (session-* / sender-key-* files are not
//    imported — their names are not reversible — WhatsApp rebuilds them by itself.)
//  • Session ID transfer: exportSnapshot() / importSnapshot() move the whole login as one JSON.
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as BaileysNS from '@whiskeysockets/baileys';

const B = (n) => BaileysNS[n] ?? BaileysNS.default?.[n];
const require = createRequire(import.meta.url);

export const DB_NAME = 'auth.db';

function loadSqlite() {
  try { return require('node:sqlite'); }
  catch (e) {
    const err = new Error(
      `node:sqlite is not available on Node ${process.versions.node}. Use Node 22.13 or newer ` +
      `(Node 22.5-22.12: start with --experimental-sqlite).`);
    err.cause = e;
    throw err;
  }
}

export function openAuthDb(dbPath) {
  const { DatabaseSync } = loadSqlite();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS creds (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS keys (type TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (type, id)) WITHOUT ROWID;
  `);
  return db;
}

const dbFile = (dir) => path.join(dir, DB_NAME);
export const hasSqliteAuth = (dir) => fs.existsSync(dbFile(dir));

// ── legacy multi-file folder → SQLite (once) ──
// names are `${type}-${id}.json`; Baileys wrote '/' as '__' and ':' as '-' (not reversible → skip those types)
const LEGACY_TYPES = ['app-state-sync-version', 'app-state-sync-key', 'sender-key-memory', 'lid-mapping', 'device-list', 'pre-key', 'tctoken'];
const DROP_TYPES = /^(session|sender-key)-/;

function migrateLegacy(dir, db, log = () => {}) {
  const credsFile = path.join(dir, 'creds.json');
  const have = db.prepare('SELECT 1 FROM creds WHERE id = 1').get();
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'creds.json' && f !== 'device-identity.json'); } catch {}
  if (!have && fs.existsSync(credsFile)) {
    try {
      const text = fs.readFileSync(credsFile, 'utf8');
      const j = JSON.parse(text);
      if (j?.noiseKey && j?.signedIdentityKey) {
        db.prepare('INSERT OR REPLACE INTO creds (id, value, updated) VALUES (1, ?, ?)').run(text, Date.now());
      }
    } catch (e) { log(`[auth] creds.json not imported: ${e?.message}`); return; }
  } else if (!have) return;                         // nothing to migrate

  const put = db.prepare('INSERT OR REPLACE INTO keys (type, id, value, updated) VALUES (?, ?, ?, ?)');
  let n = 0;
  db.exec('BEGIN');
  try {
    for (const f of files) {
      const stem = f.slice(0, -5);
      const type = LEGACY_TYPES.find((t) => stem.startsWith(t + '-'));
      if (!type) continue;
      try {
        const text = fs.readFileSync(path.join(dir, f), 'utf8');
        JSON.parse(text);
        put.run(type, stem.slice(type.length + 1).replace(/__/g, '/'), text, Date.now());
        n++;
      } catch {}
    }
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch {} log(`[auth] migration failed: ${e?.message}`); return; }
  let del = 0;
  for (const f of files) {
    const stem = f.slice(0, -5);
    if (LEGACY_TYPES.some((t) => stem.startsWith(t + '-')) || DROP_TYPES.test(stem)) {
      try { fs.unlinkSync(path.join(dir, f)); del++; } catch {}
    }
  }
  log(`[auth] moved your old session into auth.db (${n} keys imported, ${del} old files removed)`);
}

function writeMirror(dir, text) {
  const f = path.join(dir, 'creds.json');
  try { fs.writeFileSync(f + '.tmp', text); fs.renameSync(f + '.tmp', f); } catch {}
}

/**
 * Drop-in for useMultiFileAuthState(dir).
 * @returns {{ state, saveCreds: () => Promise<void>, close: () => void, dbPath: string }}
 */
export async function useSqliteAuthState(dir, { log = () => {} } = {}) {
  const dbPath = dbFile(dir);
  const db = openAuthDb(dbPath);
  migrateLegacy(dir, db, log);
  let open = true;

  const BJ = B('BufferJSON');
  const initAuthCreds = B('initAuthCreds');
  const proto = B('proto');

  const row = db.prepare('SELECT value FROM creds WHERE id = 1').get();
  let creds;
  try { creds = row ? JSON.parse(row.value, BJ.reviver) : null; }
  catch (e) {
    try { db.close(); } catch {}
    throw new Error(`saved login in ${dbPath} is unreadable (${e?.message}). Nothing was changed — restore a backup or remove the file to link again.`);
  }
  if (!creds) creds = initAuthCreds();

  const qGet = db.prepare('SELECT value FROM keys WHERE type = ? AND id = ?');
  const qPut = db.prepare('INSERT OR REPLACE INTO keys (type, id, value, updated) VALUES (?, ?, ?, ?)');
  const qDel = db.prepare('DELETE FROM keys WHERE type = ? AND id = ?');
  const qCreds = db.prepare('INSERT OR REPLACE INTO creds (id, value, updated) VALUES (1, ?, ?)');

  const state = {
    creds,
    keys: {
      get: async (type, ids) => {
        const out = {};
        if (!open) return out;
        for (const id of ids) {
          try {
            const r = qGet.get(type, id);
            if (!r) continue;
            let v = JSON.parse(r.value, BJ.reviver);
            if (type === 'app-state-sync-key' && v) v = proto.Message.AppStateSyncKeyData.fromObject(v);
            out[id] = v;
          } catch {}
        }
        return out;
      },
      set: async (data) => {
        if (!open) return;
        const now = Date.now();
        try {
          db.exec('BEGIN IMMEDIATE');
          for (const type of Object.keys(data)) {
            for (const id of Object.keys(data[type])) {
              const v = data[type][id];
              if (v === null || v === undefined) qDel.run(type, id);
              else qPut.run(type, id, JSON.stringify(v, BJ.replacer), now);
            }
          }
          db.exec('COMMIT');
        } catch (e) {
          try { db.exec('ROLLBACK'); } catch {}
          if (open) throw e;
        }
      },
    },
  };

  // runs synchronously before its first await, so a caller that does not await it still gets a complete write
  const saveCreds = async () => {
    if (!open) return;
    const text = JSON.stringify(state.creds, BJ.replacer);
    qCreds.run(text, Date.now());
    writeMirror(dir, text);
  };

  const close = () => {
    if (!open) return;
    open = false;
    try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch {}
    try { db.close(); } catch {}
  };

  return { state, saveCreds, close, dbPath };
}

// ── Session ID transfer: the whole login as one plain JSON ──
// snapshot = { v: 1, creds: {...BufferJSON form...}, keys: [{ type, id, value: {...} }] }
export function exportSnapshot(dir) {
  const db = openAuthDb(dbFile(dir));
  try {
    const c = db.prepare('SELECT value FROM creds WHERE id = 1').get();
    if (!c) return null;
    const keys = db.prepare('SELECT type, id, value FROM keys').all()
      .map((r) => ({ type: r.type, id: r.id, value: JSON.parse(r.value) }));
    return { v: 1, creds: JSON.parse(c.value), keys };
  } finally { try { db.close(); } catch {} }
}

/** Accepts a snapshot OR a plain creds.json (old format). Returns number of keys written. Throws on bad input. */
export function importSnapshot(dir, snap) {
  const creds = snap?.creds ?? snap;
  if (!creds?.noiseKey || !creds?.signedIdentityKey) throw new Error('not a valid login');
  const keys = Array.isArray(snap?.keys) ? snap.keys : [];
  const db = openAuthDb(dbFile(dir));
  try {
    db.exec('BEGIN IMMEDIATE');
    db.exec('DELETE FROM keys');
    db.prepare('INSERT OR REPLACE INTO creds (id, value, updated) VALUES (1, ?, ?)').run(JSON.stringify(creds), Date.now());
    const put = db.prepare('INSERT OR REPLACE INTO keys (type, id, value, updated) VALUES (?, ?, ?, ?)');
    for (const k of keys) if (k?.type && k?.id !== undefined) put.run(String(k.type), String(k.id), JSON.stringify(k.value), Date.now());
    db.exec('COMMIT');
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
  finally { try { db.close(); } catch {} }
  writeMirror(dir, JSON.stringify(creds));
  return keys.length;
}

export function readCreds(dir) {
  try {
    const db = openAuthDb(dbFile(dir));
    try { const r = db.prepare('SELECT value FROM creds WHERE id = 1').get(); return r ? JSON.parse(r.value) : null; }
    finally { db.close(); }
  } catch { return null; }
}

// ── maintenance (.fixkeys / .clearsession) — run while the bot is stopped or between sessions ──
/** Deletes keys whose (type, id) match `pred`. Returns how many. */
export function deleteKeys(dir, pred) {
  const db = openAuthDb(dbFile(dir));
  try {
    const rows = db.prepare('SELECT type, id FROM keys').all().filter((r) => pred(r.type, r.id));
    const del = db.prepare('DELETE FROM keys WHERE type = ? AND id = ?');
    db.exec('BEGIN IMMEDIATE');
    for (const r of rows) del.run(r.type, r.id);
    db.exec('COMMIT');
    return rows.length;
  } catch (e) { try { db.exec('ROLLBACK'); } catch {} return 0; }
  finally { try { db.close(); } catch {} }
}

/** Stale re-creatable Signal keys older than `ms`. apply=false only counts. */
export function pruneStale(dir, ms, apply) {
  const db = openAuthDb(dbFile(dir));
  try {
    const cut = Date.now() - ms;
    const rows = db.prepare("SELECT type, id, length(value) AS n FROM keys WHERE type IN ('session','sender-key') AND updated < ?").all(cut);
    if (apply && rows.length) {
      const del = db.prepare('DELETE FROM keys WHERE type = ? AND id = ?');
      db.exec('BEGIN IMMEDIATE');
      for (const r of rows) del.run(r.type, r.id);
      db.exec('COMMIT');
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    }
    return { n: rows.length, bytes: rows.reduce((a, r) => a + (r.n || 0), 0) };
  } catch (e) { try { db.exec('ROLLBACK'); } catch {} return { n: 0, bytes: 0 }; }
  finally { try { db.close(); } catch {} }
}
