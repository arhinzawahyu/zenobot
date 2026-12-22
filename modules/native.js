// ─────────────────────────────────────────────
//  Zenobyza · modules/native.js   (Baileys 7.2.4 features)
//    .nschedule  native scheduled messages  (scheduledTimestamp + unscheduleMessage)
//    .stickerpack reply to an album → real WhatsApp sticker pack (≤ 60 stickers)
//    .username   own username / key, lookup, username in contacts.update
//  Every Baileys call is feature-detected, so an older/changed install replies with a clear message
//  instead of crashing. Run `.username api` once to see the exact method names on your install.
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { isOwner } from '../core/identity.js';
import { readJson, writeJsonAtomic } from '../core/state-io.js';
import { resolveTargetUniversal } from '../core/jid-resolver.js';
import { CONFIG } from '../config.js';
import { ffmpegPath } from '../lib/ffmpeg-resolver.js';
import { getTmpDir, cleanFile } from '../lib/ytdlp.js';
import { parseDateTime } from './schedule.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const NSCHED = path.join(here, '..', 'state', 'native-schedule.json');
const USERNAMES = path.join(here, '..', 'state', 'usernames.json');
const TZ = CONFIG.timezone || 'Asia/Karachi';
// WhatsApp scheduled time unit. Default ms; set NATIVE_SCHEDULE_UNIT=s if your install expects seconds.
const UNIT = (process.env.NATIVE_SCHEDULE_UNIT || 'ms').toLowerCase();
const toWire = (ms) => (UNIT === 's' ? Math.floor(ms / 1000) : ms);
const fmt = (ms) => new Date(ms).toLocaleString('en-GB', {
  hour12: true, timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const reply = (sock, chat, msg, text) => sock.sendMessage(chat, { text }, { quoted: msg });
const ownerOnly = (msg, from) => msg.key.fromMe || isOwner(from);

// ── background listeners (albums + usernames) ───────────────────────────────
const ALBUMS = new Map();                 // parent message id → [child messages]
const ALBUM_MAX = 200;
const attached = new WeakSet();

function assocParentId(m) {
  const inner = m?.message || {};
  const node = Object.values(inner).find((v) => v && typeof v === 'object' && v.contextInfo);
  const ctx = inner.messageContextInfo || node?.contextInfo;
  const a = inner.messageContextInfo?.messageAssociation || ctx?.messageAssociation;
  return a?.parentMessageKey?.id || null;
}

export function startNative(sock) {
  if (attached.has(sock)) return;
  attached.add(sock);

  sock.ev.on('messages.upsert', ({ messages }) => {
    for (const m of messages || []) {
      try {
        const pid = assocParentId(m);
        if (!pid || !(m.message?.imageMessage || m.message?.videoMessage)) continue;
        const list = ALBUMS.get(pid) || [];
        if (!list.some((x) => x.key.id === m.key.id)) list.push(m);
        ALBUMS.set(pid, list);
        while (ALBUMS.size > ALBUM_MAX) ALBUMS.delete(ALBUMS.keys().next().value);
      } catch {}
    }
  });

  // 7.2.4: contacts.update can carry a username
  sock.ev.on('contacts.update', (updates) => {
    try {
      const db = readJson(USERNAMES, {});
      let changed = false;
      for (const u of updates || []) {
        if (u?.username && u.id && db[u.id] !== u.username) { db[u.id] = u.username; changed = true; }
      }
      if (changed) writeJsonAtomic(USERNAMES, db);
    } catch {}
  });
}

// ── .nschedule — native scheduled messages ──────────────────────────────────
export async function nscheduleCommand(sock, chat, msg, args = []) {
  const from = msg.key.participant || msg.key.remoteJid;
  if (!ownerOnly(msg, from)) return reply(sock, chat, msg, '⛔ Owner only.');

  const a0 = (args[0] || '').toLowerCase();
  const db = readJson(NSCHED, []);

  if (a0 === 'list') {
    if (!db.length) return reply(sock, chat, msg, '📅 No native scheduled messages.');
    const lines = [`📅 *native scheduled* · ${db.length}`, ''];
    for (const e of db.slice(0, 20)) {
      lines.push(`• \`${e.id}\` → ${String(e.jid).split('@')[0]}`, `  at · ${fmt(e.at)}`, `  msg · ${String(e.text).slice(0, 60)}`);
    }
    return reply(sock, chat, msg, lines.join('\n'));
  }

  if (a0 === 'cancel' || a0 === 'del' || a0 === 'delete') {
    const id = (args[1] || '').trim();
    const e = db.find((x) => x.id === id);
    if (!e) return reply(sock, chat, msg, `❌ No native schedule \`${id}\`. Use _.nschedule list_`);
    if (typeof sock.unscheduleMessage !== 'function') return reply(sock, chat, msg, '❌ `sock.unscheduleMessage` not found — is Baileys 7.2.4 installed? (`npm run check:baileys`)');
    try { await sock.unscheduleMessage(e.key); }
    catch (err) { return reply(sock, chat, msg, `❌ Could not cancel: ${err.message}`); }
    writeJsonAtomic(NSCHED, db.filter((x) => x.id !== id));
    return reply(sock, chat, msg, `✅ Native schedule \`${id}\` cancelled.`);
  }

  if (!args.length) {
    return reply(sock, chat, msg,
      `📅 *nschedule* — WhatsApp-native scheduled message\n\n` +
      `_.nschedule <message> <target> dd,mm,yy hour minute am/pm_\n` +
      `_.nschedule <target> dd,mm,yy hour minute am/pm_  (reply to text)\n` +
      `_.nschedule list_ · _.nschedule cancel <id>_\n\n` +
      `Unlike _.schedule_, WhatsApp holds the message, so it is sent even if the bot is offline.\n*Timezone:* ${TZ}`);
  }

  const dt = parseDateTime(args);
  if (!dt.ok) return reply(sock, chat, msg, `❌ ${dt.error}\n\nType _.nschedule_ for help.`);

  const before = args.slice(0, dt.dateIdx);
  const qm = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
  let text, targetRaw;
  if (qm) {
    text = qm.conversation || qm.extendedTextMessage?.text || '';
    targetRaw = before.join(' ').trim();
  } else {
    targetRaw = before[before.length - 1] || '';
    text = before.slice(0, -1).join(' ');
  }
  if (!text?.trim()) return reply(sock, chat, msg, '❌ Missing message text.');
  if (!targetRaw) return reply(sock, chat, msg, '❌ Missing target (number, @username, JID).');

  const target = await resolveTargetUniversal(sock, targetRaw);
  if (!target) return reply(sock, chat, msg, `❌ Could not resolve target: \`${targetRaw}\``);

  let sent;
  try {
    sent = await sock.sendMessage(target.jid, { text: text.trim(), scheduledTimestamp: toWire(dt.date.getTime()) });
  } catch (err) {
    return reply(sock, chat, msg, `❌ Native scheduling failed: ${err.message}`);
  }
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  db.push({ id, jid: target.jid, text: text.trim(), at: dt.date.getTime(), key: sent?.key || null });
  writeJsonAtomic(NSCHED, db);
  return reply(sock, chat, msg,
    `📅 *natively scheduled*\n\n*to ·* ${target.jid.split('@')[0]}\n*when ·* ${fmt(dt.date.getTime())}\n\n_ID: ${id}_\n_Cancel: .nschedule cancel ${id}_`);
}

// ── .stickerpack — album → sticker pack ─────────────────────────────────────
function toWebp(input, output) {
  return new Promise((resolve, reject) => {
    const c = spawn(ffmpegPath, ['-y', '-v', 'error', '-i', input, '-frames:v', '1',
      '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba',
      '-c:v', 'libwebp', '-lossless', '0', '-q:v', '70', '-f', 'webp', output], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    const t = setTimeout(() => { try { c.kill('SIGKILL'); } catch {} reject(new Error('ffmpeg timeout')); }, 30000);
    c.stderr.on('data', (d) => { err = (err + d).slice(-300); });
    c.on('error', (e) => { clearTimeout(t); reject(e); });
    c.on('close', (code) => { clearTimeout(t); code === 0 ? resolve() : reject(new Error(err.trim().split('\n').pop() || `ffmpeg ${code}`)); });
  });
}

export async function stickerpackCommand(sock, chat, msg, args = []) {
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  const qm = ctx?.quotedMessage;
  if (!qm?.albumMessage) return reply(sock, chat, msg, '❌ Reply to an *album* (several photos sent together) with _.stickerpack [pack name]_');

  const kids = (ALBUMS.get(ctx.stanzaId) || []).filter((m) => m.message?.imageMessage);
  if (!kids.length) return reply(sock, chat, msg, '❌ I did not see that album arrive. Albums are only collected while the bot is online — send it again, then reply.');

  const name = args.join(' ').trim() || 'Zenobyza Pack';
  const picks = kids.slice(0, 60);
  const dir = getTmpDir();
  const stickers = [];
  const tmp = [];
  try {
    for (const [i, m] of picks.entries()) {
      const src = path.join(dir, `sp_${Date.now()}_${i}.img`);
      const out = path.join(dir, `sp_${Date.now()}_${i}.webp`);
      tmp.push(src, out);
      fs.writeFileSync(src, await downloadMediaMessage(m, 'buffer', {}));
      await toWebp(src, out);
      stickers.push({ data: fs.readFileSync(out), emojis: ['😀'], accessibilityLabel: `${name} ${i + 1}` });
    }
    if (!stickers.length) return reply(sock, chat, msg, '❌ No stickers could be built.');
    await sock.sendMessage(chat, {
      stickerPack: { name, publisher: 'Zenobyza', description: `${name} · made with Zenobyza`, cover: stickers[0].data, stickers },
    }, { quoted: msg });
  } catch (err) {
    return reply(sock, chat, msg, `❌ Sticker pack failed: ${err.message}`);
  } finally { tmp.forEach(cleanFile); }
}

// ── .username ───────────────────────────────────────────────────────────────
const pick = (sock, names) => names.find((n) => typeof sock[n] === 'function');

export async function usernameCommand(sock, chat, msg, args = []) {
  const from = msg.key.participant || msg.key.remoteJid;
  if (!ownerOnly(msg, from)) return reply(sock, chat, msg, '⛔ Owner only.');
  const a0 = (args[0] || '').toLowerCase();

  if (a0 === 'api') {
    const found = Object.keys(sock).filter((k) => /user.?name|handle/i.test(k) && typeof sock[k] === 'function');
    return reply(sock, chat, msg, `🔎 username methods on this install:\n${found.length ? found.map((k) => `• ${k}`).join('\n') : '• none — Baileys 7.2.4 not active?'}`);
  }

  if (a0 === 'seen') {
    const db = readJson(USERNAMES, {});
    const rows = Object.entries(db).slice(-25).map(([j, u]) => `• ${j.split('@')[0]} → @${u}`);
    return reply(sock, chat, msg, rows.length ? `👤 *usernames seen in contacts.update*\n${rows.join('\n')}` : '👤 None seen yet.');
  }

  if (a0 === 'set') {
    const fn = pick(sock, ['updateUsername', 'setUsername']);
    if (!fn || !args[1]) return reply(sock, chat, msg, fn ? '❌ Usage: _.username set <name>_' : '❌ No set-username method found. Run _.username api_');
    try { await sock[fn](args[1].replace(/^@/, '')); return reply(sock, chat, msg, `✅ Username set to @${args[1].replace(/^@/, '')}`); }
    catch (e) { return reply(sock, chat, msg, `❌ ${e.message}`); }
  }

  if (a0 === 'key') {
    const fn = pick(sock, ['getUsernameKey', 'updateUsernameKey', 'generateUsernameKey']);
    if (!fn) return reply(sock, chat, msg, '❌ No username-key method found. Run _.username api_');
    try { const r = await sock[fn](); return reply(sock, chat, msg, `🔑 ${typeof r === 'string' ? r : JSON.stringify(r)}`); }
    catch (e) { return reply(sock, chat, msg, `❌ ${e.message}`); }
  }

  if (a0 === 'lookup' || a0 === 'find') {
    const fn = pick(sock, ['lookupUsername', 'getUserByUsername', 'resolveUsername', 'usernameLookup']);
    const q = (args[1] || '').replace(/^@/, '');
    if (!fn || !q) return reply(sock, chat, msg, fn ? '❌ Usage: _.username lookup <name>_' : '❌ No lookup method found. Run _.username api_');
    try { const r = await sock[fn](q); return reply(sock, chat, msg, `👤 @${q}\n${typeof r === 'string' ? r : JSON.stringify(r, null, 1)}`); }
    catch (e) { return reply(sock, chat, msg, `❌ ${e.message}`); }
  }

  const fn = pick(sock, ['getUsername', 'fetchUsername']);
  if (fn) {
    try { const r = await sock[fn](); return reply(sock, chat, msg, `👤 Your username: ${r ? '@' + String(r.username || r).replace(/^@/, '') : 'not set'}`); }
    catch (e) { return reply(sock, chat, msg, `❌ ${e.message}`); }
  }
  return reply(sock, chat, msg,
    `👤 *username*\n_.username_ · _.username set <name>_ · _.username key_\n_.username lookup <name>_ · _.username seen_ · _.username api_`);
}
