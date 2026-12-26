// ─────────────────────────────────────────────
// Zenobyza · core/ledger.js
// Message ledger: one record per message id (text + optional view-once media),
// kept 24 h, capped and persisted per session. It is a SHARED primitive —
// ghost (anti-delete/edit) writes and reads it, router reads it for chat logs,
// and nothing else needs to import ghost.js to use it.
// ─────────────────────────────────────────────
import fs from 'fs';
import { pipeline } from 'stream/promises';
import { downloadContentFromMessage } from '@whiskeysockets/baileys';

import { vaultPath, vaultMediaName, dropFromVault } from './vault.js';
import { CONFIG } from '../config.js';
import { getBestUserJid } from './jid-resolver.js';
import { classifyCapture } from '../lib/capture.js';
import { inState, statePath } from './paths.js';
import { sessionLocal, forEachSession } from './context.js';
import { offinDmEnabled } from '../modules/offin.js';

const DEBUG = process.env.ZENO_DEBUG === '1';
const MAX_STORAGE_MEDIA_BYTES = 30 * 1024 * 1024; // 30 MB per file
const LEDGER_MAX = 400;      // max text entries
const MEDIA_QUEUE_MAX = 20;  // max media files on disk (FIFO)

const LEDGER_FILE = () => inState('ghost-ledger.json');

export { LEDGER_MAX, MEDIA_QUEUE_MAX };

// ─────────────────────────────────────────────
//  Persistent ledger + media FIFO queue (one per session)
// ─────────────────────────────────────────────
const G = sessionLocal(() => {   // loaded from disk the first time a session needs it
    const st = { ledger: new Map(), mediaQueue: [], saveTimer: null };
    loadLedger(st);
    return st;
});

function enqueueMedia(id, file) {
    if (!id || !file) return;
    // De-dup: if this id somehow already has a queue entry, drop the old file first
    const prior = G().mediaQueue.findIndex(x => x.id === id);
    if (prior !== -1) {
        try { dropFromVault(G().mediaQueue[prior].file); } catch {}
        G().mediaQueue.splice(prior, 1);
    }
    G().mediaQueue.push({ id, file });
    while (G().mediaQueue.length > MEDIA_QUEUE_MAX) {
        const old = G().mediaQueue.shift();
        try { dropFromVault(old.file); } catch {}
        const rec = G().ledger.get(old.id);
        if (rec && rec.file === old.file) {
            rec.file = null;  // keep text, drop attachment
            G().ledger.set(old.id, rec);
        }
        if (DEBUG) console.log(`[ledger] media cap: evicted file for ${old.id}`);
    }
}

function removeFromQueue(id) {
    const qi = G().mediaQueue.findIndex(x => x.id === id);
    if (qi !== -1) G().mediaQueue.splice(qi, 1);
}

function loadLedger(st) {
    try {
        const file = LEDGER_FILE();
        if (!fs.existsSync(file)) return;
        const raw = JSON.parse(fs.readFileSync(file, 'utf-8'));
        const cutoff = Date.now() - CONFIG.memoryTTL;
        for (const [id, rec] of Object.entries(raw)) {
            if (rec?.at >= cutoff) st.ledger.set(id, rec);
        }
        // Rebuild queue oldest→newest, enforce cap
        const withMedia = [...st.ledger.entries()].filter(([, r]) => r.file).sort((a, b) => a[1].at - b[1].at);
        const overflow = Math.max(0, withMedia.length - MEDIA_QUEUE_MAX);
        for (let i = 0; i < overflow; i++) {
            const [, r] = withMedia[i];
            dropFromVault(r.file);
            r.file = null;
        }
        for (let i = overflow; i < withMedia.length; i++) {
            const [id, r] = withMedia[i];
            st.mediaQueue.push({ id, file: r.file });
        }
        if (DEBUG) console.log(`[ledger] loaded ${st.ledger.size} entries, ${st.mediaQueue.length} media tracked`);
    } catch (e) {
        if (DEBUG) console.log('[ledger] load failed:', e.message);
    }
}

export function scheduleSave() {
    if (G().saveTimer) return;
    G().saveTimer = setTimeout(() => {
        G().saveTimer = null;
        try {
            statePath();
            const obj = Object.fromEntries(G().ledger);
            fs.writeFileSync(LEDGER_FILE(), JSON.stringify(obj));
        } catch (e) {
            if (DEBUG) console.log('[ledger] save failed:', e.message);
        }
    }, 3000);
}

// ─────────────────────────────────────────────
//  Public API
// ─────────────────────────────────────────────
export function getLedgerEntry(id) {
    if (!id) return null;
    return G().ledger.get(id) || null;
}

/** Read/modify a record in place (returns null when the id is not tracked). */
export function updateLedgerEntry(id, patch) {
    if (!id) return null;
    const rec = G().ledger.get(id);
    if (!rec) return null;
    Object.assign(rec, patch);
    G().ledger.set(id, rec);
    scheduleSave();
    return rec;
}

export function deleteLedgerEntry(id) {
    if (!id) return null;
    const rec = G().ledger.get(id);
    if (!rec) return null;
    if (rec.file) dropFromVault(rec.file);
    G().ledger.delete(id);
    removeFromQueue(id);
    scheduleSave();
    return rec;
}

export function ledgerSize() {
    return G().ledger.size;
}

export function mediaQueueSize() {
    return G().mediaQueue.length;
}

/** Store a message. Only view-once photo/video media is written to the vault. */
export function storeLedgerEntry(id, record) {
    if (!id || !record) return;
    G().ledger.set(id, record);
    if (record.file) enqueueMedia(id, record.file);
    while (G().ledger.size > LEDGER_MAX) {
        const firstKey = G().ledger.keys().next().value;
        const firstRec = G().ledger.get(firstKey);
        if (firstRec?.file) dropFromVault(firstRec.file);
        G().ledger.delete(firstKey);
        removeFromQueue(firstKey);
    }
    scheduleSave();
}

async function saveStreamToFile(node, kind, filePath) {
    const stream = await downloadContentFromMessage(node, kind);
    const writeStream = fs.createWriteStream(filePath);
    await pipeline(stream, writeStream);
}

function isDirectChat(msg) {
    const chat = msg.key?.remoteJid || '';
    return chat.endsWith('@s.whatsapp.net') || chat.endsWith('@lid');
}

/**
 * Capture one incoming message. Callers decide policy:
 * `mode: 'all'` (ghost watcher: respects .ghost/.offin switches) or `mode: 'plain'`
 * (always keep the text, used by chat logs).
 */
export async function remember(sock, msg, { mode = 'all', text = '' } = {}) {
    if (!msg || msg.key?.fromMe) return;
    const chat = msg.key?.remoteJid;
    const sender = msg.key?.participant || chat;
    if (!chat || chat === 'status@broadcast') return; // status is handled by lurk
    if (chat.endsWith('@newsletter') || String(sender).endsWith('@newsletter')) return;

    const id = msg.key?.id;
    if (!id) return;
    if (msg.message?.protocolMessage) return;
    if (msg.message?.secretEncryptedMessage) return;
    if (msg.message?.editedMessage) return;

    if (mode === 'all') {
        const isDm = isDirectChat(msg);
        const dmCapture = isDm && offinDmEnabled();
        if (isDm && !dmCapture) return;          // DM only while .offin dm is ON
        if (!isDm && !captureArmed()) return;    // groups only while ghost is armed
    }

    const rawFrom = msg.key.participant || msg.key.remoteJid;
    const groupJid = msg.key.remoteJid?.endsWith('@g.us') ? msg.key.remoteJid : null;
    const bestFrom = await getBestUserJid(rawFrom, sock, groupJid);

    const record = {
        from: bestFrom,
        scope: groupJid,
        text: '',
        media: null, file: null, at: Date.now(),
    };

    try {
        // Media is only stored when it is view-once photo/video.
        // Ordinary photos/videos/audio/stickers are never saved.
        const cap = classifyCapture(msg);
        if (cap) {
            record.media = cap.type;
            record.text = cap.node.caption || '';
            const ext = cap.type === 'image' ? 'jpg' : 'mp4';
            const fp = vaultPath(vaultMediaName(record.from, 'ledger', id, ext));
            await saveStreamToFile(cap.node, cap.type, fp);
            record.file = fp;
        } else if (text) {
            record.text = text;
        }

        if (record.file && fs.existsSync(record.file)) {
            const stat = fs.statSync(record.file);
            if (stat.size > MAX_STORAGE_MEDIA_BYTES) {
                if (DEBUG) console.log(`[ledger] media ${(stat.size / (1024 * 1024)).toFixed(1)} MB exceeds 30 MB, dropping`);
                dropFromVault(record.file);
                record.file = null;
            }
        }

        storeLedgerEntry(id, record);
        if (DEBUG) console.log(`[ledger] stored ${id} text="${record.text.slice(0, 40)}" media=${record.media || '-'}`);
    } catch (e) {
        if (DEBUG) console.log('[ledger] remember error:', e.message);
    }
}

// Whether the ghost watcher should keep group messages (set by modules/ghost.js).
let armed = null;
export function setGroupCaptureArmed(fn) { armed = typeof fn === 'function' ? fn : null; }
function captureArmed() {
    try { return armed ? !!armed() : false; } catch { return false; }
}

// ─────────────────────────────────────────────
//  Housekeeping — TTL sweep + orphan media GC
// ─────────────────────────────────────────────
setInterval(() => forEachSession(() => {
    try {
        const cutoff = Date.now() - CONFIG.memoryTTL;
        let changed = false;
        for (const [id, rec] of G().ledger.entries()) {
            if (rec.at < cutoff) {
                if (rec.file) dropFromVault(rec.file);
                G().ledger.delete(id);
                removeFromQueue(id);
                changed = true;
            }
        }
        for (let i = G().mediaQueue.length - 1; i >= 0; i--) {
            const q = G().mediaQueue[i];
            const rec = G().ledger.get(q.id);
            if (!rec || rec.file !== q.file) {
                try { dropFromVault(q.file); } catch {}
                G().mediaQueue.splice(i, 1);
            }
        }
        if (changed) scheduleSave();
    } catch (e) {
        if (DEBUG) console.log('[ledger] sweeper error:', e.message);
    }
}), 5 * 60 * 1000).unref?.();
