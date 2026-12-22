#!/usr/bin/env node
// ─────────────────────────────────────────────
// ZenoBot · shared multi-session runtime (ESM)
// ONE process hosts every WhatsApp session. node start.js [--number <digits>]
// Code, libraries and queues are shared; keys, settings and history live per session in instances/<id>
// ─────────────────────────────────────────────

try {
  await import('dotenv/config');
} catch (err) {
  if (process.env.ZENO_DEBUG) {
    console.warn('[zenobot] dotenv not loaded:', err?.code || err?.message || err);
  }
}

// ZenoBot: legacy WRAITH_* variables are still accepted as aliases for ZENO_* names.
for (const k of Object.keys(process.env)) {
  if (k.startsWith('WRAITH_')) {
    const modern = 'ZENO_' + k.slice(7);
    if (process.env[modern] === undefined) process.env[modern] = process.env[k];
  }
}

import './core/bootstrap-env.js'; // MUST stay first: pins the main data folder for every launch method
import { DEVICE_BROWSER, checkIdentityDrift } from './core/wa-identity.js';
import { attachViewOnceFanoutHook, hasViewOnceWrapper, findViewOnceMedia } from './lib/viewonce.js';
import './core/limiter.js';        // CPU/RAM governor — must load before any module that spawns processes
import makeWASocketRaw, {
  makeCacheableSignalKeyStore,
  fetchLatestBaileysVersion,
  DisconnectReason,
  Browsers,
  BufferJSON,
  delay,
  jidNormalizedUser,
  downloadContentFromMessage,
  downloadMediaMessage,
} from '@whiskeysockets/baileys';

// ── THE NEW PATCH WIRING ──
import { applyAndroidCompanionPatch, forceAndroidPlatform, identityStatus } from './core/baileys-android-patch.js';
const makeWASocket = applyAndroidCompanionPatch(makeWASocketRaw);

import { Boom } from '@hapi/boom';
import NodeCache from '@cacheable/node-cache';
import pino from 'pino';
import fs from 'fs';
import path from 'path';
import parsePhoneNumber from 'awesome-phonenumber';
import qrcodeTerminal from 'qrcode-terminal';

import {
  createSession, registerSession, unregisterSession, getSession, allSessions,
  runInSession, bindToSession, disposeSession, flushSession, flushAllSessions,
  installTimerTracking,
} from './core/context.js';
import { CONFIG } from './config.js';
import { dispatch, dispatchStatus, dispatchUpdate } from './router.js';
import { logMessageHistory } from './modules/logger.js';
import { trace } from './modules/debug.js';
import { startScheduler, stopScheduler } from './modules/schedule.js';
import { startPresenceHeartbeat, stopPresenceHeartbeat } from './modules/presence.js';
import { revealDelete } from './modules/ghost.js';
import { startPpsSync, stopPpsSync } from './modules/pps.js';
import { sessionPath, statePath, inState, instancesRoot } from './core/paths.js';
import { repairIfRequested } from './core/session-repair.js';
import { hasPrimaryOwner, setPrimaryOwner, getOwnerDetails } from './core/identity.js';
import { newsletterContext } from './lib/buttons.js';
import { getPollMessage, handlePollUpdates, handlePollMessage, setPollRunner } from './lib/poll.js';
import { onMemoryPressure } from './core/limiter.js';
import { startAutoHeal } from './core/autoheal.js';
import { warmOwnIdentity, baileysPatchStatus } from './lib/own-warmup.js';
import { requestPairCode, pairCodeCandidates } from './lib/pair-codes.js';
import { restoreSession, wrapSaveCreds } from './lib/session-id.js';
import { useSqliteAuthState } from './lib/sqlite-auth.js';
import { installNativeButtons } from './lib/native-buttons.js';
import { translateContent, noteIncoming, markOwn } from './lib/i18n.js';

installTimerTracking();

// ── CLI ──
const argv = process.argv.slice(2);
const argVal = (name) => {
  const i = argv.indexOf(name);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : null;
};

// QR mode: `--qr` atau ZENO_LINK_MODE=qr. QR memakai endpoint berbeda dari pairing code,
// jadi tetap bisa dipakai saat pairing code kena `rate-overlimit`.
const QR_MODE = argv.includes('--qr') || /^qr$/i.test(String(process.env.ZENO_LINK_MODE || '').trim());

const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const MAIN_DATA_DIR = path.resolve(process.env.ZENO_DATA_DIR || process.cwd());

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];
const log = pino({ level: LOG_LEVELS.includes(process.env.ZENO_LOG_LEVEL) ? process.env.ZENO_LOG_LEVEL : 'silent' });

const dye    = (c, s) => `\x1b[${c}m${s}\x1b[0m`;
const grey   = s => dye(90, s);
const cyan   = s => dye(36, s);
const green  = s => dye(32, s);
const yellow = s => dye(33, s);
const red    = s => dye(31, s);
const violet = s => dye(35, s);
const bold   = s => dye(1, s);

const MESSAGE_STORE_MAX = Number(process.env.ZENO_MSG_STORE_MAX || 1200);
const MESSAGE_STORE_TTL_MS = Number(process.env.ZENO_MSG_STORE_TTL_H || 12) * 60 * 60 * 1000;
const VIEW_ONCE_CACHE_MAX = Number(process.env.ZENO_VIEW_ONCE_CACHE_MAX || 50);

let versionPromise = null;
function baileysVersion() {
  if (!versionPromise) {
    versionPromise = fetchLatestBaileysVersion().then((r) => r.version).catch((e) => { versionPromise = null; throw e; });
    setTimeout(() => { versionPromise = null; }, 6 * 3600 * 1000).unref?.();
  }
  return versionPromise;
}

// ── VIEW-ONCE pre-cache ─────────────────────────────────────────────────────────────────────────
async function cacheViewOnceBuffer(sock, msg, rt) {
  try {
    const media = findViewOnceMedia(msg.message, { onlyViewOnce: true });
    if (!media) return null;
    const { node, contentKey } = media;
    if (!node?.mediaKey || (!node?.url && !node?.directPath)) return null;

    let buffer = null;
    const t0 = Date.now();
    try {
      const st = { imageMessage: 'image', videoMessage: 'video', ptvMessage: 'video', audioMessage: 'audio', stickerMessage: 'sticker', documentMessage: 'document' }[contentKey];
      if (!st) throw new Error(`unsupported ${contentKey}`);
      const stream = await downloadContentFromMessage(node, st);
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      buffer = Buffer.concat(chunks);
      console.log(rt.tag, grey(`[view-once] stream ${msg.key.id} ${buffer.length}b in ${Date.now() - t0}ms`));
    } catch (e) {
      console.log(rt.tag, yellow(`[view-once] stream failed ${msg.key.id}: ${e.message}`));
    }

    if (!buffer && node.mediaKey) {
      try {
        buffer = await downloadMediaMessage(
          { key: msg.key, message: { [contentKey]: node } },
          'buffer', {},
          { reuploadRequest: sock.updateMediaMessage }
        );
      } catch (e) {
        console.log(rt.tag, red(`[view-once] fallback failed ${msg.key.id}: ${e.message}`));
      }
    }

    if (!buffer?.length) return null;
    const result = { buffer, mimetype: node.mimetype || 'application/octet-stream', nodeType: contentKey, caption: node.caption || '', at: Date.now() };
    console.log(rt.tag, green(`[view-once] ✓ cached ${msg.key.id} (${buffer.length}b ${result.mimetype})`));
    return result;
  } catch (e) {
    console.log(rt.tag, red(`[view-once] ${msg.key.id}: ${e.message}`));
    return null;
  }
}

// ── one runtime object per session ───────────────────────────────────────────
const runtimes = new Map();   // id → rt

function dataDirFor(id) {
  return id === 'main' ? MAIN_DATA_DIR : path.join(instancesRoot(), id);
}

function makeRuntime(id, number) {
  const session = createSession(id, dataDirFor(id));
  const rt = {
    id,
    session,
    number: number ? String(number).replace(/\D/g, '') : null,
    tag: grey(`[${id}]`),
    sock: null,
    saveCreds: null,
    store: new Map(),
    viewOnceCache: new Map(),   // ★ msgId → Promise<{buffer,mimetype,nodeType,caption}|null>
    storeDirty: false,
    groupCache: new NodeCache({ stdTTL: 5 * 60, checkperiod: 120, useClones: false }),
    retryCache: new NodeCache({ stdTTL: 10 * 60, checkperiod: 120, useClones: false }),
    isStarting: false,
    stopped: false,
    reconnectAttempts: 0,
    reconnectTimer: null,
    pairingRequested: false,
    notifiedLinked: false,
    startupSelfSent: false,
    ownWarmedOnce: false,
    patchReported: false,
    unsubPressure: null,
  };
  return rt;
}

function rememberById(rt, id, message) {
  if (!id || !message) return;
  rt.store.set(id, { msg: message, at: Date.now() });
  rt.storeDirty = true;
  while (rt.store.size > MESSAGE_STORE_MAX) rt.store.delete(rt.store.keys().next().value);
}
const rememberMessage = (rt, msg) => { if (msg?.key?.id && msg?.message) rememberById(rt, msg.key.id, msg.message); };
function getRemembered(rt, id) {
  const rec = rt.store.get(id);
  if (!rec) return undefined;
  if (Date.now() - rec.at > MESSAGE_STORE_TTL_MS) { rt.store.delete(id); return undefined; }
  return rec.msg;
}
function loadStore(rt) {
  try {
    const f = path.join(statePath(), 'msgstore.json');
    if (!fs.existsSync(f)) return;
    const saved = JSON.parse(fs.readFileSync(f, 'utf8'), BufferJSON.reviver);
    const cutoff = Date.now() - MESSAGE_STORE_TTL_MS;
    const entries = Object.entries(saved || {}).filter(([, r]) => r?.msg && r.at > cutoff).slice(-MESSAGE_STORE_MAX);
    for (const [id, rec] of entries) rt.store.set(id, rec);
  } catch (e) { try { console.error('[msgstore:load]', e?.message); } catch {} }
}
function flushStore(rt) {
  if (!rt.storeDirty || rt.session.destroyed) return;
  try {
    const file = path.join(statePath(), 'msgstore.json');
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(rt.store), BufferJSON.replacer));
    fs.renameSync(tmp, file);
    rt.storeDirty = false;
  } catch (e) { try { console.error('[msgstore:flush]', e?.message); } catch {} }
}

try { startAutoHeal(); } catch (e) { console.error('[autoheal]', e?.message || e); }

let maintTick = 0;
setInterval(() => {
  try {
    const cutoff = Date.now() - MESSAGE_STORE_TTL_MS;
    const doFlush = (++maintTick % 5) === 0;
    for (const rt of runtimes.values()) {
      if (rt.stopped) continue;
      for (const [id, rec] of rt.store) if (rec.at < cutoff) rt.store.delete(id);
      if (doFlush) runInSession(rt.session, () => flushStore(rt));
    }
    if (global.gc) global.gc();
  } catch {}
}, 60 * 1000).unref?.();

onMemoryPressure(() => {
  try {
    for (const rt of runtimes.values()) {
      const drop = Math.floor(rt.store.size / 2);
      let i = 0;
      for (const k of rt.store.keys()) { if (i++ >= drop) break; rt.store.delete(k); }
      rt.storeDirty = true;
      try { rt.groupCache.flushAll(); } catch {}
    }
  } catch {}
});

// ── pairing / owner helpers ──
let lastQrString = null;
function printQrBanner(rt, qr) {
  if (qr === lastQrString) return;
  lastQrString = qr;
  console.log();
  console.log(violet(` ── ${rt.id} · scan QR ini ──────────────────────────`));
  console.log(' WhatsApp → Perangkat tertaut → Tautkan perangkat → Scan QR');
  console.log();
  qrcodeTerminal.generate(qr, { small: true }, (out) => console.log(out));
  const file = path.resolve('logs', 'qr-terbaru.png');
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch {}
  import('qrcode').then((m) => m.default.toFile(file, qr, { width: 720, margin: 2 }))
    .then(() => console.log(grey(` gambar QR disimpan: ${file}`)))
    .catch(() => {});
  console.log(violet(' ──────────────────────────────────────────────────'));
  console.log();
}

function printPairBanner(rt, code, number) {
  console.log();
  console.log(violet(` ╭─ ${rt.id} · pairing code ───────────────╮`));
  console.log(violet(' │ ') + grey('number  ') + cyan('+' + number));
  console.log(violet(' │ ') + grey('code    ') + bold(green(code)));
  console.log(violet(' │ ') + grey('how     ') + 'WhatsApp → Linked Devices → Link a Device');
  console.log(violet(' │ ') + grey('        ') + '→ "Link with phone number instead"');
  console.log(violet(' ╰────────────────────────────────────────╯'));
  console.log();
}

async function requestPairingCode(rt, sock, number, attempt = 0) {
  if (rt.stopped || rt.sock !== sock) return;
  try {
    let { code, custom } = await requestPairCode(sock, number, attempt);
    code = code?.match(/.{1,4}/g)?.join('-') || code;
    printPairBanner(rt, code, number);
    try { rt.onPairCode?.(code, number); } catch (e) { try { console.error('[pair-code:notify]', e?.message); } catch {} }
    if (custom) console.log(rt.tag, grey('custom pairing code'));
  } catch (err) {
    const rateLimited = /rate[-_ ]?overlimit/i.test(String(err?.message || err));
    if (rateLimited) {
      // WhatsApp membatasi permintaan kode pairing. Jangan diulang: beralih ke QR (jalur berbeda).
      console.log(rt.tag, yellow('pairing code diblokir sementara (rate-overlimit) → beralih ke QR. Tunggu QR muncul di bawah.'));
      rt.useQr = true;
      rt.pairingRequested = false;
      return;
    }
    const randomAttempt = pairCodeCandidates().length;
    const nextAttempt = attempt < randomAttempt ? randomAttempt : attempt + 1;
    if (nextAttempt <= randomAttempt + 3 && !rt.stopped && rt.sock === sock) {
      console.log(rt.tag, yellow(`pairing not ready (${err?.message}) · retry in 3s${nextAttempt === randomAttempt ? ' with a random code' : ''}`));
      setTimeout(() => runInSession(rt.session, () => requestPairingCode(rt, sock, number, nextAttempt)), 3000);
    } else {
      console.log(rt.tag, red(`pairing failed (${err?.message}) · remove the session folder for "${rt.id}" and add it again`));
      try { rt.onPairFail?.(err); } catch {}
    }
  }
}

function notifyLinked(rt) {
  try { process.send?.({ type: 'zenobot:linked', sessionId: rt.id }); } catch (e) {
    try { console.error('[notifyLinked]', e?.message); } catch {}
  }
}

function reportOwnerBinding(rt, sock) {
  const linked = String(sock.user?.id || '').split(':')[0].split('@')[0].replace(/\D/g, '');
  console.log(rt.tag, grey(`data dir  : ${rt.session.dataDir}`));
  if (!hasPrimaryOwner() && linked) {
    const r = setPrimaryOwner(linked);
    if (r.ok) console.log(rt.tag, yellow(`no owner was set — using the linked number +${linked}`));
  }
  const { owner } = getOwnerDetails();
  console.log(rt.tag, grey(`alerts to : +${owner || '(none)'}`));
  if (owner && linked && owner !== linked) {
    console.log(rt.tag, yellow(`owner (+${owner}) is NOT the linked account (+${linked}). If that is not what you want, send  .setowner me  from the linked account.`));
  }
}

// Minimal mode: tidak ada auto-join grup, auto-follow channel, atau pesan/kontak
// yang dikirim saat startup. Bot hanya diam dan menjalankan fitur inti.
async function handleStartupTasks(rt, sock) {
  return;
}

/** Renames the session folder instead of deleting it; keeps the newest 3 backups. */
function backupSession(dir) {
  if (!fs.existsSync(dir)) return;
  const parent = path.dirname(dir);
  const stem = `${path.basename(dir)}.bak-`;
  fs.renameSync(dir, path.join(parent, `${stem}${Date.now()}`));
  const old = fs.readdirSync(parent).filter((f) => f.startsWith(stem)).sort().slice(0, -3);
  for (const f of old) fs.rmSync(path.join(parent, f), { recursive: true, force: true });
}

function teardownSock(rt, { saveCreds = true } = {}) {
  runInSession(rt.session, () => {
    try { stopPresenceHeartbeat(); } catch (e) { try { console.error('[teardownSock:presence]', e?.message); } catch {} }
    try { stopScheduler(); }         catch (e) { try { console.error('[teardownSock:scheduler]', e?.message); } catch {} }
    try { stopPpsSync(); }           catch (e) { try { console.error('[teardownSock:pps]', e?.message); } catch {} }
  });
  if (!rt.sock) return;
  const s = rt.sock;
  rt.sock = null;
  rt.session.sock = null;
  if (saveCreds) { try { Promise.resolve(rt.saveCreds?.()).catch(() => {}); } catch {} }
  for (const ev of ['connection.update','creds.update','messages.upsert','messages.update','messages.delete','status.update','groups.upsert','groups.update','group-participants.update','contacts.update','presence.update','call']) {
    try { s.ev.removeAllListeners(ev); } catch {}
  }
  try { s.end(new Error('teardown')); } catch (e) { try { console.error('[teardownSock:end]', e?.message); } catch {} }
  try { rt.closeAuth?.(); } catch {}
  rt.closeAuth = null;
}

async function ignite(rt) {
  if (rt.isStarting || rt.stopped) return;
  rt.isStarting = true;
  const { session, tag } = rt;
  const AUTH_DIR = sessionPath();
  const STATE_DIR = statePath();
  try { rt.closeAuth?.(); } catch {}
  rt.closeAuth = null;

  try {
    if (rt.id === 'main') await restoreSession(AUTH_DIR, (m) => console.log(tag, yellow(m)));
    repairIfRequested(AUTH_DIR, STATE_DIR, (m) => console.log(tag, yellow(m)));
    const { state, saveCreds: rawSaveCreds, close: closeAuth } = await useSqliteAuthState(AUTH_DIR, { log: (m) => console.log(tag, grey(m)) });
    rt.closeAuth = closeAuth;
    const saveCreds = rt.id === 'main' ? wrapSaveCreds(rawSaveCreds, AUTH_DIR, (m) => console.log(tag, grey(m))) : rawSaveCreds;
    if (rt.stopped) { rt.isStarting = false; return; }
    rt.saveCreds = saveCreds;
    if (!rt.patchReported) {
      rt.patchReported = true;
      const ps = baileysPatchStatus();
      console.log(tag, ps.patched ? grey(`baileys ${ps.version} · LID/PN retry patch applied`) : ps.needed ? yellow(`baileys ${ps.version} · LID/PN retry patch NOT applied (run: node scripts/apply-baileys-patch.js)`) : grey(`baileys ${ps.version} · stock upstream build (rc.14 patch not needed)`));
    }
    const version = await baileysVersion();
    if (rt.stopped) { rt.isStarting = false; return; }

    // ★ REMOVED `browser: DEVICE_BROWSER` — the patch handles it based on `registered`
    const sock = makeWASocket({
      version,
      logger: log,
      printQRInTerminal: false,
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, log) },
      getMessage: async (key) => getPollMessage(key?.id) || getRemembered(rt, key?.id),
      cachedGroupMetadata: async (jid) => rt.groupCache.get(jid),
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false,
      // opt-in via ZENO_SYNC_FULL_HISTORY=1: full history catch-up after long downtime
      syncFullHistory: process.env.ZENO_SYNC_FULL_HISTORY === '1',
      shouldSyncHistoryMessage: (m) => m?.syncType !== 2,
      msgRetryCounterCache: rt.retryCache,
      maxMsgRetryCount: 5,
      retryRequestDelayMs: 350,
      defaultQueryTimeoutMs: 60000,
      connectTimeoutMs: 60000,
      keepAliveIntervalMs: 30000
    });

    rt.sock = sock;
    session.sock = sock;
    try { attachViewOnceFanoutHook(sock, { alreadySeen: (id) => !!getRemembered(rt, id) || rt.voStubSeen?.has(id), log: (m) => console.log(tag, grey(`[view-once] ${m}`)) }); } catch (e) { console.error('[view-once hook]', e?.message || e); }
    session.recallMessage = (id) => getRemembered(rt, id);
    
    // ★ Attach view-once cache accessor
    session.recallViewOnce = async (id) => {
      const p = rt.viewOnceCache.get(id);
      if (!p) return null;
      try { return await p; } catch { return null; }
    };

    session.recallLatestDocument = (pred) => {
      const list = [...rt.store.entries()].reverse();
      for (const [id, rec] of list) {
        let m = rec?.msg;
        for (let i = 0; i < 6 && m; i++) { const k = ['ephemeralMessage','viewOnceMessage','viewOnceMessageV2','viewOnceMessageV3','documentWithCaptionMessage','deviceSentMessage','editedMessage'].find((w) => m[w]?.message); if (!k) break; m = m[k].message; }
        const d = m?.documentMessage;
        if (d && (!pred || pred(d))) return { id, doc: d };
      }
      return null;
    };
    installNativeButtons(sock);

    const origOn = sock.ev.on.bind(sock.ev);
    sock.ev.on = (event, fn) => origOn(event, bindToSession(session, fn));
    const on = (event, fn) => sock.ev.on(event, fn);

    const _origRelay = sock.relayMessage.bind(sock);
    sock.relayMessage = async (jid, message, opts = {}) => {
      const id = await _origRelay(jid, message, opts);
      try { rememberById(rt, opts?.messageId || id, message); } catch {}
      return id;
    };

    const NO_CTX = ['react', 'delete', 'edit', 'forward', 'poll', 'pin', 'disappearingMessagesInChat', 'groupInvite', 'listReply', 'buttonReply'];
    const _origSend = sock.sendMessage.bind(sock);
    sock.sendMessage = async (jid, content, options) => {
      return runInSession(session, async () => {
        let payload = content;
        const wantsCtx = options?.channelCtx !== false;
        if (options && 'channelCtx' in options) { const { channelCtx, ...rest } = options; options = rest; }
        if (
          wantsCtx && typeof payload === 'object' && payload !== null &&
          !NO_CTX.some(k => k in payload) &&
          jid !== 'status@broadcast' && !String(jid).endsWith('@newsletter')
        ) {
          payload = { ...payload, contextInfo: newsletterContext(payload.contextInfo) };
        }
        // Buttons are translated in lib/native-buttons.js, polls in lib/poll.js.
        const isButtons = payload?.interactiveButtons || payload?.buttons || payload?.sections;
        if (!isButtons && jid !== 'status@broadcast' && !String(jid).endsWith('@newsletter')) {
          payload = await translateContent(payload, options?.quoted);
        }
        const sent = await _origSend(jid, payload, options);
        markOwn(sent?.key?.id);
        try { rememberMessage(rt, sent); } catch {}
        try {
          if (sent?.key && jid && jid !== 'status@broadcast') {
            const text = typeof payload === 'string' ? payload : (payload?.text || payload?.caption || '');
            const mediaType = payload?.image ? 'image' : (payload?.video ? 'video' : (payload?.audio ? 'audio' : (payload?.sticker ? 'sticker' : (payload?.document ? 'document' : null))));
            const mediaPath = typeof payload?.image?.url === 'string' ? payload.image.url : (typeof payload?.video?.url === 'string' ? payload.video.url : null);
            logMessageHistory({
              sessionId: rt.id, direction: 'OUTGOING', chatJid: jid, senderJid: sock.user?.id || 'bot',
              messageText: text, mediaType, mediaPath, timestamp: Date.now(), msgId: sent.key.id, sock
            });
          }
        } catch (e) { try { console.error('[sendMessage:log]', e?.message); } catch {} }
        return sent;
      });
    };

    on('connection.update', async (u) => {
      if (rt.stopped) return;
      const { connection, lastDisconnect, qr } = u;

      if (qr && !sock.authState.creds.registered) {
        if (rt.useQr || QR_MODE) {
          printQrBanner(rt, qr);
        } else if (!rt.pairingRequested) {
          rt.pairingRequested = true;
          const number = rt.number || CONFIG.owner || null;
          if (number) setTimeout(() => runInSession(session, () => requestPairingCode(rt, sock, number)), 800);
          else console.log(tag, red('no phone number available for pairing'));
        }
      }

      if (connection === 'connecting') {
        console.log(tag, grey('connecting…'));
        if (!sock.authState.creds.registered && !QR_MODE && !rt.useQr) {
          setTimeout(() => {
            if (rt.stopped || rt.sock !== sock || rt.pairingRequested || sock.authState.creds.registered) return;
            const number = rt.number || CONFIG.owner || null;
            if (!number) return;
            rt.pairingRequested = true;
            console.log(tag, grey('requesting the pairing code (no QR needed)'));
            runInSession(session, () => requestPairingCode(rt, sock, number));
          }, 3000).unref?.();
        }
      }

      if (connection === 'open') {
        rt.isStarting = false;
        rt.reconnectAttempts = 0;
        console.log(tag, green(`online as +${sock.user?.id?.split(':')[0]}`));
        
        // ★ Log the identity status
        console.log(tag, grey(`[android-ua] status: ${JSON.stringify(identityStatus())}`));
        
        try { checkIdentityDrift((m) => console.log(tag, yellow(m))); } catch (e) { try { console.error('[identity:drift]', e?.message); } catch {} }

        if (rt.number && !rt.notifiedLinked) { rt.notifiedLinked = true; notifyLinked(rt); }

        try { reportOwnerBinding(rt, sock); }     catch (e) { try { console.error('[ignite:owner]', e?.message); } catch {} }
        // Minimal mode: scheduler, native extras, presence heartbeat, PPS sync, love ticker,
        // startup tasks (auto join/follow/contact card) all disabled.
        const forceOwn = !rt.ownWarmedOnce || process.env.ZENO_FORCE_OWN_SESSIONS === '1';
        rt.ownWarmedOnce = true;
        warmOwnIdentity(sock, { force: forceOwn, log: (m) => console.log(tag, grey(m)) })
          .then((r) => { if (r.devices) console.log(tag, grey(`own devices ready (${r.devices}${r.forced ? ', rebuilt' : ''})`)); })
          .catch(() => {});
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error instanceof Boom ? lastDisconnect.error.output?.statusCode : 0;

        if (statusCode === DisconnectReason.loggedOut || statusCode === 401) {
          console.log(tag, red('logged out · moving the session to a backup'));
          teardownSock(rt, { saveCreds: false });
          try { backupSession(AUTH_DIR); } catch (e) { try { console.error('[logout:backup]', e?.message); } catch {} }
          try { fs.mkdirSync(AUTH_DIR, { recursive: true }); }          catch (e) { try { console.error('[logout:mkdirSync]', e?.message); } catch {} }
          rt.pairingRequested = false;
          rt.notifiedLinked = false;
          rt.isStarting = false;
          rt.reconnectAttempts = 0;
          rt.reconnectTimer = setTimeout(() => runInSession(session, () => ignite(rt)), 1500);
          return;
        }

        const creds0 = sock.authState?.creds;
        const paired = !!(creds0?.account || creds0?.signalIdentities?.length);
        if (!creds0?.registered && !paired && statusCode !== DisconnectReason.restartRequired && (rt.freshDrops = (rt.freshDrops || 0) + 1) <= 5) {
          console.log(tag, yellow(`connection dropped before linking (${statusCode}) · issuing a new code (${rt.freshDrops}/5)`));
          teardownSock(rt, { saveCreds: false });
          try { fs.rmSync(AUTH_DIR, { recursive: true, force: true }); fs.mkdirSync(AUTH_DIR, { recursive: true }); } catch {}
          rt.pairingRequested = false;
          rt.isStarting = false;
          await delay(1200);
          if (!rt.stopped) ignite(rt);
          return;
        }
        rt.reconnectAttempts++;
        const base = CONFIG.reconnectDelay || 2000;
        // 440: another instance is using this login — do not fight it in a fast loop
        const waitMs = statusCode === DisconnectReason.connectionReplaced ? 5 * 60_000
          : (paired || statusCode === DisconnectReason.restartRequired) ? 800 : Math.min(base * Math.pow(2, rt.reconnectAttempts - 1), 60000);
        console.log(tag, yellow(`reconnecting (${statusCode}) in ${waitMs / 1000}s · attempt ${rt.reconnectAttempts}`));
        teardownSock(rt);
        await delay(waitMs);
        rt.isStarting = false;
        if (!rt.stopped) ignite(rt);
      }
    });

    // ★ THE CRITICAL CREDS UPDATE WIRING
    on('creds.update', (...args) => {
      if (rt.stopped) return;
      let payload = args[0];
      if (forceAndroidPlatform(state.creds)) {
        console.log(tag, grey('[android-ua] forced creds.platform = android'));
        payload = { ...payload, platform: 'android' }; 
      }
      return saveCreds(payload);
    });

    on('groups.upsert', (groups) => { for (const g of groups || []) if (g?.id) rt.groupCache.set(g.id, g); });
    on('groups.update', async (updates) => {
      for (const u of updates || []) {
        if (!u?.id) continue;
        try { rt.groupCache.del(u.id); rt.groupCache.set(u.id, await sock.groupMetadata(u.id)); }
        catch { rt.groupCache.del(u.id); }
      }
    });
    const _origGroupMeta = sock.groupMetadata.bind(sock);
    sock.groupMetadata = async (jid) => {
      const cached = rt.groupCache.get(jid);
      if (cached) return cached;
      const meta = await _origGroupMeta(jid);
      if (meta?.id) rt.groupCache.set(jid, meta);
      return meta;
    };

    on('messages.upsert', async (u) => {
      if (rt.stopped) return;
      trace('messages.upsert', { session: rt.id, type: u.type, count: u.messages?.length });
      for (const m of u.messages || []) rememberMessage(rt, m);

      // ★ Pre-cache view-once: unduh medianya saat pesan tiba, sebelum WhatsApp
      //   menahannya. Satu entri per id pesan, dibatasi VIEW_ONCE_CACHE_MAX.
      for (const m of u.messages || []) {
        try {
          if (m?.message && m?.key?.id && hasViewOnceWrapper(m.message) && !rt.viewOnceCache.has(m.key.id)) {
            rt.viewOnceCache.set(m.key.id, cacheViewOnceBuffer(sock, m, rt));
            while (rt.viewOnceCache.size > VIEW_ONCE_CACHE_MAX) {
              rt.viewOnceCache.delete(rt.viewOnceCache.keys().next().value);
            }
          }
        } catch (e) { console.error(rt.tag, yellow('[view-once:precache]'), e?.message); }
      }

      for (const m of u.messages || []) {
        noteIncoming(m);
        if (m?.message?.pollUpdateMessage) handlePollMessage(sock, m).catch((e) => console.error('[poll:upsert]', e.message));
      }
      try {
        if ((u.messages || []).some(m => m?.key?.remoteJid === 'status@broadcast')) await dispatchStatus(sock, u);
      } catch (e) { console.error('[dispatchStatus:upsert]', e); }
      try { await dispatch(sock, u, rt.id); } catch (e) { console.error('[dispatch]', e?.message || e); }
    });

    setPollRunner(async (s, chat, voterKey, commandText) => {
      const fake = {
        key: {
          remoteJid: chat,
          fromMe: voterKey.fromMe === true,
          participant: voterKey.participant || (chat.endsWith('@g.us') ? voterKey.participant : undefined),
          id: `ZENO${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`.toUpperCase(),
        },
        message: { conversation: commandText },
        messageTimestamp: Math.floor(Date.now() / 1000),
      };
      await dispatch(s, { type: 'notify', messages: [fake] }, rt.id);
    });
    on('messages.update', (upd) => {
      handlePollUpdates(sock, upd).catch((e) => console.error('[poll:update]', e.message));
      dispatchUpdate(sock, upd);
    });

    on('messages.delete', async (deletion) => {
      try {
        if ('keys' in deletion) {
          for (const key of deletion.keys || []) {
            await revealDelete(sock, { key, message: { protocolMessage: { type: 0, key } } });
          }
        }
      } catch (e) { console.error('[messages.delete]', e.message); }
    });

    on('group-participants.update', async (update) => {
      try { rt.groupCache.del(update.id); } catch {}
      // Minimal mode: no automatic welcome/goodbye/PDD messages in groups.
    });

    on('status.update', async (st) => {
      try { await dispatchStatus(sock, st); } catch (e) { console.error('[dispatchStatus:status.update]', e); }
    });
  } catch (err) {
    rt.isStarting = false;
    console.error(tag, red('start failed:'), err?.message || err);
    if (!rt.stopped) {
      rt.reconnectAttempts++;
      const waitMs = Math.min(5000 * rt.reconnectAttempts, 60000);
      rt.reconnectTimer = setTimeout(() => runInSession(session, () => ignite(rt)), waitMs);
    }
  }
}

// ── session host: start / stop / delete ──────────────────────────────────────
let startChain = Promise.resolve();

function prepareOwner(rt) {
  const OWNER_FILE = inState('owner.json');
  if (rt.number) {
    const parseFn = parsePhoneNumber.parsePhoneNumber || parsePhoneNumber;
    const pn = parseFn('+' + rt.number);
    if (!pn?.valid) throw new Error(`invalid number: ${rt.number}`);
    let prev = {};
    try { prev = JSON.parse(fs.readFileSync(OWNER_FILE, 'utf-8')) || {}; } catch {}
    fs.writeFileSync(OWNER_FILE, JSON.stringify({ ...prev, owner: rt.number }, null, 2));
    CONFIG.owner = rt.number;
  } else if (!CONFIG.owner && fs.existsSync(OWNER_FILE)) {
    try {
      const saved = JSON.parse(fs.readFileSync(OWNER_FILE, 'utf-8')).owner;
      if (saved) CONFIG.owner = saved;
    } catch (e) { try { console.error('[OWNER_FILE]', e?.message); } catch {} }
  }
}

async function startSession(id, number = null, opts = {}) {
  if (!SESSION_ID_RE.test(String(id))) throw new Error('invalid session id');
  const existing = runtimes.get(id);
  if (existing && !existing.stopped) return { id, already: true };

  // Tell the launcher about every session (also ones created at runtime by .addsession / .setsession),
  // otherwise a restart brings back only the sessions the launcher itself knew about.
  try { process.send?.({ type: 'host:started', sessionId: id, number: number || null }); } catch {}

  const rt = makeRuntime(id, number);
  rt.onPairFail = typeof opts.onPairFail === 'function' ? opts.onPairFail : null;
  rt.onPairCode = typeof opts.onPairCode === 'function' ? opts.onPairCode : null;
  runtimes.set(id, rt);
  registerSession(rt.session);

  const job = startChain.then(() => runInSession(rt.session, async () => {
    if (rt.stopped) return;
    statePath(); sessionPath();
    prepareOwner(rt);
    loadStore(rt);
    console.log(rt.tag, grey(`starting (${runtimes.size} session${runtimes.size === 1 ? '' : 's'} in this process)`));
    await ignite(rt);
    await delay(2500);
  })).catch((e) => {
    console.error(rt.tag, red('could not start:'), e?.message || e);
    runtimes.delete(id); unregisterSession(id);
    throw e;
  });
  startChain = job.catch(() => {});
  await job;
  return { id };
}

async function stopSession(id) {
  const rt = runtimes.get(id);
  if (!rt) return false;
  rt.stopped = true;
  clearTimeout(rt.reconnectTimer);
  await runInSession(rt.session, async () => {
    try { flushStore(rt); } catch {}
    try { await rt.saveCreds?.(); } catch {}
    await flushSession(rt.session);
  });
  teardownSock(rt, { saveCreds: false });
  await disposeSession(rt.session);
  runtimes.delete(id);
  unregisterSession(id);
  return true;
}

function removeDir(dir) {
  const opts = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 };
  try { fs.rmSync(dir, opts); } catch {}
  return !fs.existsSync(dir);
}

async function deleteSession(id) {
  if (!SESSION_ID_RE.test(String(id))) throw new Error('invalid session id');
  if (id === 'main') throw new Error('the main session cannot be deleted');
  const dir = dataDirFor(id);
  if (path.dirname(path.resolve(dir)) !== path.resolve(instancesRoot())) throw new Error('refusing to delete outside instances/');

  const rt = runtimes.get(id);
  let loggedOut = false;
  if (rt) {
    rt.stopped = true;
    clearTimeout(rt.reconnectTimer);
    const sock = rt.sock;
    if (sock?.user) {
      try {
        await Promise.race([
          runInSession(rt.session, () => sock.logout()),
          new Promise((_, rej) => setTimeout(() => rej(new Error('logout timeout')), 6000)),
        ]);
        loggedOut = true;
      } catch (e) { console.log(rt.tag, yellow(`remote logout skipped: ${e?.message}`)); }
    }
    teardownSock(rt, { saveCreds: false });
    try { rt.groupCache.close?.(); rt.retryCache.close?.(); } catch {}
    await disposeSession(rt.session);
    runtimes.delete(id);
    unregisterSession(id);
  }

  let removed = removeDir(dir);
  if (!removed) { await delay(800); removed = removeDir(dir); }
  await delay(600);
  if (fs.existsSync(dir)) removed = removeDir(dir);
  console.log(grey(`[${id}]`), removed ? green('session deleted') : red('session folder could not be removed'));
  return { removed, loggedOut };
}

const listSessions = () => [...runtimes.values()].map((rt) => ({ id: rt.id, online: !!rt.sock?.user, stopped: rt.stopped }));
const hasSession = (id) => runtimes.has(id);

globalThis.__zenobotHost = { startSession, stopSession, deleteSession, listSessions, hasSession };

process.on('unhandledRejection', (reason) => { console.error('[unhandledRejection]', reason); });
process.on('uncaughtException', (err) => { console.error('[uncaughtException]', err); });

globalThis.__zenobotFlush = async () => {
  for (const rt of runtimes.values()) {
    await runInSession(rt.session, async () => {
      try { flushStore(rt); } catch {}
      try { await rt.saveCreds?.(); } catch {}
    });
  }
  try { await flushAllSessions(); } catch {}
};

const realExit = process.exit.bind(process);
let exiting = false;
process.exit = (code = 0) => {
  if (exiting) return;
  exiting = true;
  Promise.race([globalThis.__zenobotFlush(), new Promise((r) => setTimeout(r, 2500))])
    .finally(() => { for (const rt of runtimes.values()) { try { teardownSock(rt, { saveCreds: false }); } catch {} } setTimeout(() => realExit(code), 300); });
};

function quiet(sig) {
  console.log(grey(`${sig} — shutting down all sessions`));
  process.exit(0);
}
process.on('SIGINT',  () => quiet('SIGINT'));
process.on('SIGTERM', () => quiet('SIGTERM'));

process.on('message', (m) => {
  if (!m || typeof m !== 'object') return;
  if (m.type === 'host:start') startSession(m.sessionId, m.number || null).catch((e) => console.error(`[${m.sessionId}]`, e?.message));
  if (m.type === 'host:delete') deleteSession(m.sessionId).then((r) => process.send?.({ type: 'host:deleted', sessionId: m.sessionId, ...r })).catch(() => {});
  if (m.type === 'host:stop') stopSession(m.sessionId).catch(() => {});
});

function bootDirect() {
  const ids = ['main'];
  try {
    for (const d of fs.readdirSync(instancesRoot(), { withFileTypes: true })) {
      if (d.isDirectory() && d.name !== 'main' && SESSION_ID_RE.test(d.name) && fs.existsSync(path.join(instancesRoot(), d.name, 'session', 'creds.json'))) ids.push(d.name);
    }
  } catch {}
  const num = argVal('--number');
  for (const id of ids) {
    startSession(id, id === 'main' ? num : null).catch((e) => console.error(`[${id}]`, e?.message));
  }
}

const legacySession = argVal('--session');
if (legacySession) {
  console.log(grey(`[${legacySession}] legacy launcher detected — running this one session (replace index.js to share one process)`));
  startSession(legacySession, argVal('--number')).catch((e) => console.error(`[${legacySession}]`, e?.message));
} else if (typeof process.send !== 'function') {
  bootDirect();
} else {
  setTimeout(() => { if (!runtimes.size) { console.log(grey('no start request from the launcher — starting sessions directly')); bootDirect(); } }, 15000).unref?.();
                    }
