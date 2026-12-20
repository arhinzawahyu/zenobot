// ─────────────────────────────────────────────
//  ZenoBot · lib/session-id.js
//  Connect with a short Session ID (ZenoBot + 8-10 letters/digits, e.g. ZenoBotk7x2mq4p9a) made by the
//  ZenoBot session site, instead of pairing again.
//
//  Two kinds of ID, both start with "ZenoBot":
//   • short (8-10 characters): the login lives in the session site's own SQLite file (needs SESSION_API).
//   • long  (25 characters):   the ID IS the address of an encrypted secret GitHub gist. This file reads it
//                              straight from GitHub, no token and no site needed (SESSION_API only as a fallback).
//  On start the login is downloaded ONCE and written to your local session file (instances/main/session/auth.db).
//
//  Settings (env / .env / panel variables / top of index.js):
//    SESSION_ID    ZenoBotk7x2mq4p9a                   (empty = normal pairing)
//    SESSION_API   https://your-session-site.example (the address of the ZenoBot session site)
//    SESSION_SYNC  off   → never upload refreshed login data back to the site
//                  on    → (long IDs only) also upload it, when SESSION_API is set. Long IDs do not upload by default.
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { importSnapshot } from './sqlite-auth.js';
import { ANY_ID_RE, isGistId, idToGist, decryptSnapshot } from './gist-id.js';

export const ID_RE = ANY_ID_RE;
const LEGACY_RE = /^JIN_/;
const DEFAULT_API = '';              // optional: put your site address here to skip SESSION_API
const MARKER = '.session-id';        // remembers WHICH session id the local files came from
const SYNC_DELAY_MS = 10 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readSafe = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

/** 'aLJINK7X2MQ4P9A' → 'ZenoBotk7x2mq4p9a'; null when it is not a valid ID. */
export function normalizeId(s) {
  const t = String(s || '').trim();
  return ID_RE.test(t) ? 'ZenoBot' + t.slice(5).toLowerCase() : null;
}

export function sessionConfig(env = process.env) {
  const raw = String(env.SESSION_ID || env.JIN_SESSION_ID || '').trim();
  if (!raw) return null;
  if (LEGACY_RE.test(raw)) return { id: raw, error: 'this is an old JIN_ Session ID — link again on the new ZenoBot session site to get an "ZenoBot…" ID' };
  const id = normalizeId(raw);
  if (!id) return { id: raw, error: 'SESSION_ID is not valid — it must be the whole Session ID, starting with ZenoBot (8 to 10 letters/digits after it, or 25 for a long ID) — check it was copied completely' };
  const api = String(env.SESSION_API || env.JIN_SESSION_API || DEFAULT_API).trim().replace(/\/+$/, '');
  if (isGistId(id)) return { id, api: /^https?:\/\//i.test(api) ? api : '', gist: idToGist(id) };   // site address optional
  if (!/^https?:\/\//i.test(api)) return { id, error: 'SESSION_API is missing — set it to the address of your ZenoBot session site' };
  return { id, api };
}

async function fetchGist(cfg) {
  let err = null;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`https://api.github.com/gists/${cfg.gist}`, { signal: AbortSignal.timeout(20000), headers: { accept: 'application/vnd.github+json', 'user-agent': 'zenobot-bot' } });
      if (r.status === 404) return { err: new Error('Session ID not found on GitHub — check it was copied completely, or the gist was deleted') };
      if (r.status === 403 || r.status === 429) return { err: new Error('GitHub is limiting lookups from this address (60 per hour) — wait a while and start again') };
      if (!r.ok) { err = new Error(`GitHub answered HTTP ${r.status}`); }
      else {
        const j = await r.json();
        const f = Object.values(j?.files || {})[0];
        let content = f?.content;
        if (f && (f.truncated || typeof content !== 'string') && f.raw_url) content = await (await fetch(f.raw_url, { signal: AbortSignal.timeout(30000) })).text();
        if (typeof content !== 'string') return { err: new Error('the gist has no session file') };
        try { return { text: decryptSnapshot(content, cfg.id) }; } catch (e) { return { err: e }; }
      }
    } catch (e) { err = new Error(`could not reach GitHub (${e?.message || e})`); }
    if (i < 2) await sleep(1500 * (i + 1));
  }
  return { err };
}

async function fetchLogin(cfg) {
  if (cfg.gist) {
    const g = await fetchGist(cfg);
    if (g.text || !cfg.api) return g;
    // GitHub did not work and a site address is known → ask the site
  }
  let err = null;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${cfg.api}/s/${cfg.id}`, { signal: AbortSignal.timeout(15000), headers: { accept: 'application/json' } });
      if (r.ok) return { text: await r.text() };
      if (r.status === 404) return { err: new Error('Session ID not found — check it was copied completely') };
      if (r.status === 429) return { err: new Error('too many tries from this address — wait a few minutes and start again') };
      err = new Error(`session site answered HTTP ${r.status}`);
    } catch (e) { err = new Error(`could not reach the session site (${e?.message || e})`); }
    if (i < 2) await sleep(1500 * (i + 1));
  }
  return { err };
}

/** true when the text is shaped like a Session ID (new "ZenoBot…" or the old "JIN_…"), valid or not. */
export const looksLikeSessionId = (t) => /^(zenobot|jin_)/i.test(String(t || '').trim());

/**
 * Downloads the login behind a Session ID WITHOUT touching this bot's own session (used by
 * .setsession / .addsession). Never throws.
 * → { ok:true, snapshot, number, id } | { ok:false, error }
 */
export async function fetchSessionSnapshot(raw, env = process.env) {
  try {
    const cfg = sessionConfig({ ...env, SESSION_ID: String(raw || '').trim(), JIN_SESSION_ID: '' });
    if (!cfg) return { ok: false, error: 'no Session ID given' };
    if (cfg.error) return { ok: false, error: cfg.error };
    const { text, err } = await fetchLogin(cfg);
    if (err) return { ok: false, error: err.message };
    let j = null; try { j = JSON.parse(text); } catch {}
    const creds = j?.creds || j;
    if (!creds?.noiseKey || !creds?.signedIdentityKey) return { ok: false, error: 'the stored login is not valid' };
    const number = String(creds?.me?.id || '').split(':')[0].split('@')[0].replace(/\D/g, '');
    return { ok: true, snapshot: j, number, id: cfg.id };
  } catch (e) { return { ok: false, error: e?.message || String(e) }; }
}

/**
 * Makes sure `dir` (…/instances/main/session) holds the login of SESSION_ID (as auth.db).
 * Never throws. Returns { skipped } | { ok, already } | { ok, restored } | { ok:false, error }.
 */
export async function restoreSession(dir, log = console.log) {
  const cfg = sessionConfig();
  if (!cfg) return { skipped: true };
  if (cfg.error) { log(`[session-id] ${cfg.error}`); return { ok: false, error: cfg.error }; }
  try {
    const creds = path.join(dir, 'creds.json');
    const have = fs.existsSync(creds);
    if (have && readSafe(path.join(dir, MARKER)) === cfg.id) return { ok: true, already: true };

    const { text, err } = await fetchLogin(cfg);
    if (err) { log(`[session-id] ${err.message}`); return { ok: false, error: err.message }; }
    let j = null; try { j = JSON.parse(text); } catch {}
    if (!(j?.creds || j)?.noiseKey) { const m = 'the stored login is not valid'; log(`[session-id] ${m}`); return { ok: false, error: m }; }

    if (have || fs.existsSync(path.join(dir, 'auth.db'))) {   // a different login is already here → keep it as a backup, never mix two logins
      try { fs.renameSync(dir, `${dir}.old-${Date.now()}`); } catch { fs.rmSync(dir, { recursive: true, force: true }); }
    }
    fs.mkdirSync(dir, { recursive: true });
    const n = importSnapshot(dir, j);
    fs.writeFileSync(path.join(dir, MARKER), cfg.id);
    log(`[session-id] login restored from your Session ID (${n} keys)`);
    return { ok: true, restored: true };
  } catch (e) {
    log(`[session-id] restore failed: ${e?.message || e}`);
    return { ok: false, error: e?.message || String(e) };
  }
}

/**
 * Wraps Baileys' saveCreds: refreshed login data is uploaded back to the site (at most once per
 * 10 minutes) so a host that wipes its disk on restart still comes back with fresh data.
 */
export function wrapSaveCreds(saveCreds, dir, log = () => {}) {
  const cfg = sessionConfig();
  if (!cfg || cfg.error || !cfg.api || /^(off|0|false|no)$/i.test(process.env.SESSION_SYNC || '')) return saveCreds;
  if (cfg.gist && !/^(on|1|true|yes)$/i.test(process.env.SESSION_SYNC || '')) return saveCreds;   // long IDs keep bots independent of the site
  let timer = null, last = null;
  const push = async () => {
    timer = null;
    try {
      if (readSafe(path.join(dir, MARKER)) !== cfg.id) return;
      const text = fs.readFileSync(path.join(dir, 'creds.json'), 'utf8');
      if (!JSON.parse(text)?.me?.id) return;
      const h = sha(text);
      if (h === last) return;
      const r = await fetch(`${cfg.api}/s/${cfg.id}`, {
        method: 'PUT', body: text, headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(15000),
      });
      if (r.ok) last = h; else log(`[session-id] sync skipped (HTTP ${r.status})`);
    } catch {}
  };
  return async (...a) => {
    const out = await saveCreds(...a);
    if (!timer) { timer = setTimeout(push, SYNC_DELAY_MS); timer.unref?.(); }
    return out;
  };
}
