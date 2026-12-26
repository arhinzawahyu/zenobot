// ─────────────────────────────────────────────
// Zenobyza · modules/logger.js
// Buffered, non-blocking per-session message logger.
// Lines are queued in memory and flushed asynchronously.
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { logsPath } from '../core/paths.js';
import { getBestUserJid } from '../core/jid-resolver.js';
import { perSession, sessionLocal, registerFlusher } from '../core/context.js';
import { CONFIG } from '../config.js';

// All history timestamps are wall-clock time in the bot timezone (WIB / Asia/Jakarta),
// never the server's local time.
const wallParts = (d) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: CONFIG.timezone || 'Asia/Jakarta', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  return { y: get('year'), m: get('month'), day: get('day'), h: get('hour'), i: get('minute'), s: get('second') };
};

const FLUSH_MS = 2000;

// filePath → string[] (pending lines)
const buffers = perSession(() => new Map());   // each session logs to its own files
const LS = sessionLocal(() => ({ flushTimer: null }));
const loggedMsgIds = perSession(() => new Set());
function isDuplicateMsg(msgId) {
  if (!msgId) return false;
  if (loggedMsgIds.has(msgId)) return true;
  loggedMsgIds.add(msgId);
  if (loggedMsgIds.size > 2000) loggedMsgIds.delete(loggedMsgIds.values().next().value);
  return false;
}

function scheduleFlush() {
  if (LS().flushTimer) return;
  const t = LS().flushTimer = setTimeout(flushNow, FLUSH_MS);
  if (typeof t.unref === 'function') t.unref();
}

export function flushNow() {
  LS().flushTimer = null;
  for (const [filePath, lines] of buffers) {
    if (!lines.length) continue;
    const data = lines.join('');
    lines.length = 0;
    try {
      fs.appendFile(filePath, data, (err) => {
        if (err) console.error('[logger] append failed:', err.message);
      });
    } catch (e) {
      console.error('[logger] append threw:', e.message);
    }
  }
}

export function flushSync() {
  for (const [filePath, lines] of buffers) {
    if (!lines.length) continue;
    try { fs.appendFileSync(filePath, lines.join('')); lines.length = 0; } catch {}
  }
}
registerFlusher(flushSync);   // written on shutdown, for every session

async function formatIdentity(jid, sock = null, groupJid = null) {
  if (!jid) return 'N/A';
  const clean = String(jid).split(':')[0];
  const bestJid = await getBestUserJid(clean, sock, groupJid);
  const digits = bestJid.split('@')[0].replace(/\D/g, '');
  if (bestJid.endsWith('@s.whatsapp.net')) return digits ? `+${digits}` : bestJid;
  if (bestJid.endsWith('@lid')) return digits ? `+${digits}` : bestJid;
  if (bestJid.endsWith('@g.us')) return digits ? `Group(${digits})` : bestJid;
  if (digits.length >= 7) return `+${digits}`;
  return bestJid;
}

export async function logMessageHistory({
  sessionId = 'main',
  direction = 'INCOMING',
  chatJid = '',
  senderJid = '',
  messageText = '',
  mediaType = null,
  mediaPath = null,
  timestamp = null,
  msgId = null,
  sock = null,
}) {
  try {
    if (chatJid?.endsWith('@newsletter') || senderJid?.endsWith('@newsletter')) return;
    if (msgId && isDuplicateMsg(msgId)) return;

    const now = timestamp ? new Date(timestamp) : new Date();
    const w = wallParts(now);
    const dateStr = `${w.y}-${w.m}-${w.day}`;
    const hours = w.h;
    const minutes = w.i;
    const seconds = w.s;

    const logFileName = `messages_${sessionId}_${dateStr}.txt`;
    const logFilePath = path.join(logsPath(), logFileName);

    const groupJid = chatJid?.endsWith('@g.us') ? chatJid : null;
    const formattedSender = await formatIdentity(senderJid, sock, groupJid);
    const formattedChat = await formatIdentity(chatJid, sock, groupJid);

    let logLine = `[${dateStr}, ${hours}:${minutes}:${seconds}] ${formattedSender} -> ${formattedChat}`;
    if (direction) logLine += ` [${direction}]`;
    if (mediaType) logLine += ` <Media: ${mediaType}${mediaPath ? ` (${mediaPath})` : ''}>`;
    logLine += `: ${(messageText || '').replace(/\r?\n/g, ' ') || '(no text)'}\n`;

    let buf = buffers.get(logFilePath);
    if (!buf) { buf = []; buffers.set(logFilePath, buf); }
    buf.push(logLine);
    scheduleFlush();
  } catch (e) {
    try { console.error('[logger] Failed to write message log:', e?.message); } catch {}
  }
}
