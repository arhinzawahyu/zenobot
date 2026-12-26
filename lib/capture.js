// ─────────────────────────────────────────────
// Zenobyza · lib/capture.js
// Capture is limited to view-once photo/video:
//   • viewOnceMessage / V2 / V2Extension / V3 / V3Extension wrappers
//   • ptvMessage (round video note, always view-once)
//   • a media node carrying viewOnce:true (current WhatsApp wire format)
// Everything else is ignored — ordinary image/video/audio/sticker messages,
// media inside an ephemeralMessage envelope, and every status@broadcast item
// (WhatsApp Story/Status is never captured).
// Set ZENO_VO_CAPTURE=0 to turn the whole feature off.
// ─────────────────────────────────────────────
import fs from 'node:fs';
import { findViewOnceMedia } from './viewonce.js';
import { getBestUserJid } from '../core/jid-resolver.js';
import { digitsOf, ownerJid } from '../core/identity.js';
import { inState } from '../core/paths.js';
import { vaultPath, vaultMediaName, dropFromVault } from '../core/vault.js';
import { perSession } from '../core/context.js';
import { CONFIG } from '../config.js';

const DEBUG = process.env.ZENO_DEBUG === '1';
const enabled = () => process.env.ZENO_VO_CAPTURE !== '0';

/** Status only — autoview (view-once capture) is armed or not. Never toggled at runtime. */
export const autoViewEnabled = enabled;
const MAX_LOG = 500;
const MAX_BYTES = 30 * 1024 * 1024;

const TYPE_OF = {
  imageMessage: 'image', videoMessage: 'video', ptvMessage: 'video',
};
const EXT_OF = { image: 'jpg', video: 'mp4' };

const seen = perSession(() => new Set());
const logFile = () => inState('capture-log.json');
const seenFile = () => inState('capture-seen.json');
const MAX_SEEN = 2000;

// Persistent claim: one view-once id is processed exactly once, even across
// restarts/reconnects and repeated upserts of the same message.
let diskSeen = null;
function loadSeen() {
  if (diskSeen) return diskSeen;
  try { diskSeen = new Set(JSON.parse(fs.readFileSync(seenFile(), 'utf-8')) || []); }
  catch { diskSeen = new Set(); }
  return diskSeen;
}
function claim(id) {
  if (!id || seen.has(id) || loadSeen().has(id)) return false;
  const arr = [...loadSeen(), id];
  while (arr.length > MAX_SEEN) arr.shift();
  diskSeen = new Set(arr);
  seen.add(id);
  if (seen.size > 500) seen.delete(seen.values().next().value);
  try { fs.writeFileSync(seenFile(), JSON.stringify(arr)); }
  catch (e) { if (DEBUG) console.log('[capture] seen write failed:', e.message); }
  return true;
}

const stamp = (ms) => new Date(ms).toLocaleString('en-GB', {
  hour12: false, timeZone: CONFIG.timezone || 'Asia/Jakarta',
});

/**
 * Decide whether a message is a view-once photo/video. Pure and never throws.
 * Returns { node, type, contentKey, source: 'viewonce' } or null.
 * Only photo and video are accepted — view-once audio/document/sticker is not.
 */
export function classifyCapture(msg) {
  try {
    if (!msg?.message || !msg?.key?.id) return null;
    if (msg.key.fromMe) return null;
    // Story/Status is never captured, under any setting.
    if (msg.key.remoteJid === 'status@broadcast') return null;
    if (msg.message.protocolMessage || msg.message.senderKeyDistributionMessage) return null;

    const vo = findViewOnceMedia(msg.message, { onlyViewOnce: true });
    if (!vo) return null;
    if (vo.type !== 'image' && vo.type !== 'video') return null;
    return { ...vo, source: 'viewonce' };
  } catch {
    return null;
  }
}

function readLog() {
  try { return JSON.parse(fs.readFileSync(logFile(), 'utf-8')) || []; } catch { return []; }
}
function appendLog(rec) {
  try {
    const all = readLog();
    all.push(rec);
    while (all.length > MAX_LOG) all.shift();
    fs.writeFileSync(logFile(), JSON.stringify(all));
  } catch (e) { if (DEBUG) console.log('[capture] log write failed:', e.message); }
}

async function fetchBuffer(sock, msg, node, contentKey, cached) {
  if (cached) {
    try {
      const hit = await cached;
      if (hit?.buffer?.length) return hit.buffer;
    } catch {}
  }
  const { downloadContentFromMessage, downloadMediaMessage } = await import('@whiskeysockets/baileys');
  const type = TYPE_OF[contentKey];
  try {
    const stream = await downloadContentFromMessage(node, type);
    const chunks = [];
    for await (const c of stream) chunks.push(c);
    const buf = Buffer.concat(chunks);
    if (buf.length) return buf;
  } catch (e) { if (DEBUG) console.log('[capture] stream failed:', e.message); }
  try {
    return await downloadMediaMessage(
      { key: msg.key, message: { [contentKey]: node } },
      'buffer', {}, { reuploadRequest: sock.updateMediaMessage },
    );
  } catch (e) { if (DEBUG) console.log('[capture] fallback failed:', e.message); }
  return null;
}

/**
 * Cross-module claim: whichever path sees a view-once id first owns it, so the
 * owner gets exactly one delivery (capture OR auto-peek OR quoted peek OR stub).
 */
export function claimOnce(id) {
  return claim(id);
}

/** Read-only check: has this view-once id already been delivered? */
export function alreadyClaimed(id) {
  return !id ? false : (seen.has(id) || loadSeen().has(id));
}

/** Persist + forward one capturable message. */
export async function captureMedia(sock, msg, rt = null) {
  if (!enabled()) return null;
  const found = classifyCapture(msg);
  if (!found) return null;
  const { node, contentKey, source } = found;
  const type = TYPE_OF[contentKey];
  if (!type) return null;
  if (!claim(msg.key.id)) return null;

  const rawFrom = msg.key.participant || msg.key.remoteJid;
  if (!rawFrom || rawFrom === 'status@broadcast') return null;
  const bestJid = await getBestUserJid(rawFrom, sock, msg.key.remoteJid?.endsWith('@g.us') ? msg.key.remoteJid : null);
  const digits = digitsOf(bestJid) || digitsOf(rawFrom);
  if (!digits) return null;
  const self = digitsOf(sock.user?.id || '');
  if (digits === self || digits === digitsOf(ownerJid())) return null;

  const profileName = msg.pushName || msg.verifiedBizName || '';
  const at = Number(msg.messageTimestamp) > 0 ? Number(msg.messageTimestamp) * 1000 : Date.now();

  const cached = rt?.viewOnceCache?.get(msg.key.id) || null;
  const buffer = await fetchBuffer(sock, msg, node, contentKey, cached);
  let file = null;
  if (buffer?.length && buffer.length <= MAX_BYTES) {
    try {
      file = vaultPath(vaultMediaName(bestJid, 'vo', msg.key.id, EXT_OF[type]));
      fs.writeFileSync(file, buffer);
    } catch (e) { if (DEBUG) console.log('[capture] save failed:', e.message); file = null; }
  }

  const record = {
    id: msg.key.id, jid: bestJid, number: digits || null, pushName: profileName || null,
    type, source, at, chat: msg.key.remoteJid, file,
    caption: String(node.caption || '').slice(0, 500),
  };
  appendLog({ ...record, file: undefined });

  const who = digits ? `+${digits}` : (profileName || 'tidak diketahui');
  const lines = [
    `📎 *media sekali lihat (view once)*`, '',
    `*pengirim ·* ${who}${digits && profileName ? ` (${profileName})` : ''}`,
    `*jenis ·* ${type}`,
    `*waktu ·* ${stamp(at)}`,
  ];
  if (record.caption) lines.push('', record.caption);

  const owner = ownerJid();
  try {
    const opts = { caption: lines.join('\n'), mentions: [bestJid] };
    if (!file) await sock.sendMessage(owner, { text: `${lines.join('\n')}\n\n_(media tidak dapat diunduh dari WhatsApp)_` });
    else if (type === 'image') await sock.sendMessage(owner, { image: { url: file }, ...opts });
    else await sock.sendMessage(owner, { video: { url: file }, ...opts });
  } catch (e) {
    if (DEBUG) console.log('[capture] forward failed:', e.message);
  } finally {
    if (file) dropFromVault(file);
  }
  return record;
}

/** Report that a captured view-once message was revoked by its sender. */
export async function noteMediaDelete(sock, keys) {
  if (!enabled()) return;
  for (const key of keys || []) {
    if (!key?.id) continue;
    const rec = readLog().find((r) => r.id === key.id);
    if (!rec) continue;
    try {
      await sock.sendMessage(ownerJid(), {
        text: `🗑️ *media sekali lihat dihapus pengirim*\n\n` +
          `*pengirim ·* ${rec.number ? `+${rec.number}` : (rec.pushName || 'tidak diketahui')}\n` +
          `*jenis ·* ${rec.type}\n` +
          `*diterima ·* ${stamp(rec.at)}\n` +
          `*dihapus ·* ${stamp(Date.now())}`,
      });
    } catch (e) { if (DEBUG) console.log('[capture] delete notice failed:', e.message); }
  }
}

const attached = new WeakSet();
/** Optional single-call wiring: capture upserts + revocations for one socket. */
export function startCapture(sock, rt = null) {
  if (!enabled() || !sock?.ev || attached.has(sock)) return;
  attached.add(sock);
  sock.ev.on('messages.upsert', async (u) => {
    for (const m of u?.messages || []) {
      if (!m?.message) continue;
      if (m.key?.remoteJid === 'status@broadcast') continue;
      try {
        const pm = m.message.protocolMessage;
        if (pm?.type === 0 && pm.key?.id) await noteMediaDelete(sock, [pm.key]);
        else await captureMedia(sock, m, rt);
      } catch (e) { if (DEBUG) console.log('[capture] upsert error:', e.message); }
    }
  });
  sock.ev.on('messages.delete', async (d) => {
    if (d && 'keys' in d) await noteMediaDelete(sock, d.keys).catch(() => {});
  });
}
