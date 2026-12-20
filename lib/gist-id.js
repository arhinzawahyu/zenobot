// ─────────────────────────────────────────────
//  ZenoBot · lib/gist-id.js   (same file on the session site and in the bot)
//  A "gist" Session ID is  ZenoBot + 25 letters/digits  (the secret GitHub gist address written in base 36).
//  The gist holds the login compressed + encrypted with a key made from the ID itself, so the host
//  only ever stores scrambled text, and the bot needs no token, no login and no server of yours.
// ─────────────────────────────────────────────
import crypto from 'node:crypto';
import zlib from 'node:zlib';

export const SHORT_RE = /^zenobot[a-z0-9]{8,10}$/i;     // id kept in the session site's own SQLite file
export const GIST_RE = /^zenobot[a-z0-9]{25}$/i;        // id that IS the address of a secret gist
export const ANY_ID_RE = /^zenobot(?:[a-z0-9]{8,10}|[a-z0-9]{25})$/i;
export const isGistId = (id) => GIST_RE.test(String(id || '').trim());
const HEX32 = /^[0-9a-f]{32}$/;
const MAX = 1n << 128n;

/** 32-hex gist id → 'ZenoBot' + 25 base-36 characters (lowercase). */
export function gistToId(hex) {
  const h = String(hex || '').toLowerCase();
  if (!HEX32.test(h)) throw new Error('unexpected gist id');
  return 'ZenoBot' + BigInt('0x' + h).toString(36).padStart(25, '0');
}
/** 'ZenoBot…' (25 chars) → 32-hex gist id, or null. */
export function idToGist(id) {
  const t = String(id || '').trim();
  if (!GIST_RE.test(t)) return null;
  let n = 0n;
  for (const c of t.slice(5).toLowerCase()) n = n * 36n + BigInt(parseInt(c, 36));
  return n < MAX ? n.toString(16).padStart(32, '0') : null;
}

const HEADER = 'ZENO1';
const keyFor = (id) => crypto.scryptSync(String(id).trim().toLowerCase(), 'zenobot-gist-v1', 32, { N: 1 << 14, r: 8, p: 1 });

/** snapshot object (or JSON string) → readable text block for the gist. */
export function encryptSnapshot(snapshot, id) {
  const json = typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyFor(id), iv);
  const body = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(json, 'utf8'), { level: 9 })), c.final()]);
  const b64 = Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
  return `${HEADER}\n${b64.match(/.{1,76}/g).join('\n')}\n`;
}
/** gist text → JSON string of the snapshot. Throws a plain-English error when the ID/key is wrong. */
export function decryptSnapshot(text, id) {
  const t = String(text || '').trim();
  if (!t.startsWith(HEADER)) throw new Error('the stored session is not ready yet');
  const raw = Buffer.from(t.slice(HEADER.length).replace(/\s+/g, ''), 'base64');
  if (raw.length < 29) throw new Error('the stored session is damaged');
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', keyFor(id), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return zlib.gunzipSync(Buffer.concat([d.update(raw.subarray(28)), d.final()])).toString('utf8');
  } catch { throw new Error('could not decrypt the session — the Session ID is wrong or incomplete'); }
}
