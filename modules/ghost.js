// ─────────────────────────────────────────────
// Zenobyza · modules/ghost.js
// Anti-delete / anti-edit watcher (one feature module).
//   .ghost                 status
//   .ghost on|off          arm / disarm anti-delete
//   .ghost edit on|off     arm / disarm anti-edit
//
// State lives in core/ledger.js (message capture + storage) and
// core/wa-protocol.js (envelope parsing). This file only holds the
// policy: what to reveal, to whom, and when.
// ─────────────────────────────────────────────
import fs from 'fs';

import { isOwner, ownerJid, digitsOf } from '../core/identity.js';
import { CONFIG } from '../config.js';
import { getBestUserJid } from '../core/jid-resolver.js';
import { sendInteractive, createQuickReply } from '../lib/buttons.js';
import { getPrefix } from '../core/settings.js';
import { inState, statePath } from '../core/paths.js';
import { perSession } from '../core/context.js';
import { offinDmEnabled } from './offin.js';
import { unwrapProtocol, bodyText } from '../core/wa-protocol.js';
import {
    remember as captureMessage,
    getLedgerEntry,
    updateLedgerEntry,
    deleteLedgerEntry,
    setGroupCaptureArmed,
    LEDGER_MAX,
    MEDIA_QUEUE_MAX,
    ledgerSize,
    mediaQueueSize,
} from '../core/ledger.js';

const STATE = () => inState('ghost.json');
const DEBUG = process.env.ZENO_DEBUG === '1';

// ─────────────────────────────────────────────
//  State
// ─────────────────────────────────────────────
function read() {
    try {
        const raw = JSON.parse(fs.readFileSync(STATE(), 'utf-8'));
        return { on: raw.on !== false, edit: raw.edit !== false };
    } catch { return { on: true, edit: true }; }
}
function write(o) {
    try { statePath(); fs.writeFileSync(STATE(), JSON.stringify(o, null, 2)); } catch {}
}

// The ledger keeps group messages only while anti-delete or anti-edit is armed.
setGroupCaptureArmed(() => { const s = read(); return s.on || s.edit; });

const stampNow = () => new Date().toLocaleString('en-GB', {
    hour12: true, timeZone: CONFIG.timezone || 'Asia/Jakarta',
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
});

// ─────────────────────────────────────────────
//  .ghost command
// ─────────────────────────────────────────────
export async function ghostCommand(sock, chat, msg, args) {
    const from = msg.key.participant || msg.key.remoteJid;
    if (!msg.key.fromMe && !isOwner(from)) {
        return sock.sendMessage(chat, { text: '⛔ Owner only.' }, { quoted: msg });
    }
    const s = read();
    let a0 = (args?.[0] || '').toLowerCase();
    let a1 = (args?.[1] || '').toLowerCase();
    const p = getPrefix();

    const statusBody = () =>
        `antidelete · ${s.on ? 'ON' : 'OFF'}\n` +
        `antiedit   · ${s.edit ? 'ON' : 'OFF'}\n` +
        `ledger     · ${ledgerSize()}/${LEDGER_MAX}\n` +
        `media      · ${mediaQueueSize()}/${MEDIA_QUEUE_MAX} files\n`;

    const buttons = () => [
        createQuickReply(s.on ? 'Antidelete OFF' : 'Antidelete ON', `${p}ghost ${s.on ? 'off' : 'on'}`),
        createQuickReply(s.edit ? 'Antiedit OFF' : 'Antiedit ON', `${p}ghost edit ${s.edit ? 'off' : 'on'}`),
    ];

    if (!a0) {
        return sendInteractive(sock, chat, {
            body: `👻 *ghost* — watcher status\n\n${statusBody()}`,
            footer: 'Provided by Zenobyza',
            buttons: buttons(),
        }, { quoted: msg });
    }

    if (a0 === 'toggle1') {
        a0 = s.on ? 'off' : 'on';
    } else if (a0 === 'toggle2') {
        a0 = 'edit';
        a1 = s.edit ? 'off' : 'on';
    }

    if (a0 === 'on' || a0 === 'off') {
        const targetState = a0 === 'on';
        if (s.on === targetState) {
            return sendInteractive(sock, chat, {
                body: `ℹ️ Antidelete is already *${s.on ? 'ARMED (ON)' : 'DISARMED (OFF)'}*.\n\n${statusBody()}`,
                footer: 'Provided by Zenobyza',
                buttons: buttons(),
            }, { quoted: msg });
        }
        s.on = targetState; write(s);
        return sendInteractive(sock, chat, {
            body: `👻 Antidelete is now *${s.on ? 'ARMED (ON)' : 'DISARMED (OFF)'}*.\n\n${statusBody()}`,
            footer: 'Provided by Zenobyza',
            buttons: buttons(),
        }, { quoted: msg });
    }

    if (a0 === 'edit') {
        if (a1 !== 'on' && a1 !== 'off') {
            return sock.sendMessage(chat, { text: '👻 use _.ghost edit on_ or _.ghost edit off_' }, { quoted: msg });
        }
        const targetState = a1 === 'on';
        if (s.edit === targetState) {
            return sendInteractive(sock, chat, {
                body: `ℹ️ Antiedit is already *${s.edit ? 'ARMED (ON)' : 'DISARMED (OFF)'}*.\n\n${statusBody()}`,
                footer: 'Provided by Zenobyza',
                buttons: buttons(),
            }, { quoted: msg });
        }
        s.edit = targetState; write(s);
        return sendInteractive(sock, chat, {
            body: `👻 Antiedit is now *${s.edit ? 'ARMED (ON)' : 'DISARMED (OFF)'}*.\n\n${statusBody()}`,
            footer: 'Provided by Zenobyza',
            buttons: buttons(),
        }, { quoted: msg });
    }

    return sock.sendMessage(chat, { text: '👻 unknown option.' }, { quoted: msg });
}

function ledgerCount() {
    try { return ledgerSize(); } catch { return 0; }
}


// ─────────────────────────────────────────────
//  REMEMBER — capture through the shared ledger
// ─────────────────────────────────────────────
export async function remember(sock, msg) {
    const { text } = { text: bodyText(msg?.message) };
    try { await captureMessage(sock, msg, { mode: 'all', text }); }
    catch (e) { if (DEBUG) console.log('[ghost] remember error:', e.message); }
}

// ─────────────────────────────────────────────
//  De-dup caches
// ─────────────────────────────────────────────
const processedDeletes = perSession(() => new Set());
const processedEdits = perSession(() => new Set());

function markProcessed(set, key, max = 500) {
    set.add(key);
    if (set.size > max) set.delete(set.values().next().value);
}

// ─────────────────────────────────────────────
//  REVEAL — delete
// ─────────────────────────────────────────────
export async function revealDelete(sock, msg) {
    if (msg.key?.fromMe) return;
    const s = read();
    const dmEnabled = offinDmEnabled();
    if (!s.on && !dmEnabled) return;

    const { pm } = unwrapProtocol(msg);
    if (!pm?.key?.id) return;

    const targetId = pm.key.id;
    if (processedDeletes.has(targetId)) return;
    markProcessed(processedDeletes, targetId);

    const culprit = msg.participant || msg.key?.participant || msg.key?.remoteJid;
    const selfNum = digitsOf(sock.user?.id || '');

    const rec = getLedgerEntry(targetId);
    if (!rec) return;

    // DM is controlled by `.offin dm on|off`; groups by `.ghost on|off`.
    const isDm = !rec.scope;
    if (isDm ? !dmEnabled : !s.on) return;

    const scopeJid = rec.scope || (msg.key?.remoteJid?.endsWith('@g.us') ? msg.key.remoteJid : null);
    const bestCulprit = await getBestUserJid(culprit, sock, scopeJid);
    const bestSender = await getBestUserJid(rec.from, sock, scopeJid);

    if (bestCulprit && digitsOf(bestCulprit) === selfNum) return;
    if (bestSender && digitsOf(bestSender) === selfNum) return;

    const owner = ownerJid();
    const stamp = stampNow();

    let scope = '';
    if (rec.scope) { try { scope = (await sock.groupMetadata(rec.scope)).subject; } catch {} }

    const lines = isDm
        ? [
            `📩 *direct message · dihapus pengirim*`, ``,
            `*dari ·* @${digitsOf(bestSender)}`,
            `*dihapus oleh ·* @${digitsOf(bestCulprit)}`,
            `*waktu ·* ${stamp}`,
            ...(rec.text ? [``, `*isi pesan*`, rec.text] : []),
        ]
        : [
            `👻 *ghost ledger · erased*`, ``,
            `*erased by ·* @${digitsOf(bestCulprit)}`,
            `*original sender ·* @${digitsOf(bestSender)}`,
            `*when ·* ${stamp}`,
        ];
    if (!isDm) {
        if (scope) lines.push(`*chat ·* ${scope}`);
        if (rec.text) lines.push(``, `*what was said*`, rec.text);
    }

    try {
        await sock.sendMessage(owner, { text: lines.join('\n'), mentions: [bestCulprit, bestSender] });
    } catch (e) { if (DEBUG) console.log('[ghost] reveal text failed:', e.message); }

    if (rec.media && rec.file && fs.existsSync(rec.file)) {
        const cap = isDm
            ? `📩 ${rec.media} dihapus · dari @${digitsOf(bestSender)}`
            : `👻 erased ${rec.media} · from @${digitsOf(bestSender)}`;
        const opts = { caption: cap, mentions: [bestSender] };
        try {
            if (rec.media === 'image') await sock.sendMessage(owner, { image: { url: rec.file }, ...opts });
            else if (rec.media === 'video') await sock.sendMessage(owner, { video: { url: rec.file }, ...opts });
            else if (rec.media === 'sticker') await sock.sendMessage(owner, { sticker: { url: rec.file } });
            else if (rec.media === 'audio') await sock.sendMessage(owner, { audio: { url: rec.file }, mimetype: 'audio/mpeg', ...opts });
        } catch (e) { if (DEBUG) console.log('[ghost] reveal media failed:', e.message); }
    }

    deleteLedgerEntry(targetId);
}

// ─────────────────────────────────────────────
//  REVEAL — edit
// ─────────────────────────────────────────────
export async function revealEdit(sock, msg) {
    if (msg.key?.fromMe) return;
    const s = read();
    if (!s.edit) return;

    let pm = unwrapProtocol(msg).pm;
    if (!pm && msg.message?.editedMessage) {
        const em = msg.message.editedMessage;
        pm = { type: 14, key: em.key || msg.key, editedMessage: em.message || em };
    }
    if (!pm) return;

    const targetId = pm.key?.id || msg.key?.id;
    const afterText =
        bodyText(pm.editedMessage) ||
        bodyText(pm.editedMessage?.message) ||
        bodyText(pm.editedMessage?.extendedTextMessage) || '';

    const editDedupeKey = `${targetId || ''}:${afterText}`;
    if (processedEdits.has(editDedupeKey)) return;
    markProcessed(processedEdits, editDedupeKey);

    const rec = targetId ? getLedgerEntry(targetId) : null;
    const originalText = rec?.text || '';
    const editor = msg.participant || msg.key?.participant || msg.key?.remoteJid;
    const scopeJid = rec?.scope || (msg.key?.remoteJid?.endsWith('@g.us') ? msg.key.remoteJid : null);
    const bestEditor = await getBestUserJid(editor, sock, scopeJid);
    const bestOriginalSender = await getBestUserJid(rec?.from || editor, sock, scopeJid);

    const selfNum = digitsOf(sock.user?.id || '');
    if (bestEditor && digitsOf(bestEditor) === selfNum) return;
    if (bestOriginalSender && digitsOf(bestOriginalSender) === selfNum) return;

    if (targetId) updateLedgerEntry(targetId, { text: afterText || originalText, editedAt: Date.now() });

    const stamp = stampNow();

    let scope = '';
    if (rec?.scope) { try { scope = (await sock.groupMetadata(rec.scope)).subject; } catch {} }

    const lines = [
        `👻 *ghost ledger · edited*`, ``,
        `*edited by ·* @${digitsOf(bestEditor)}`,
        `*original sender ·* @${digitsOf(bestOriginalSender)}`,
        `*when ·* ${stamp}`,
    ];
    if (scope) lines.push(`*chat ·* ${scope}`);
    lines.push(``, `*before*`, originalText || '_…not captured (antiedit was armed after)_');
    lines.push(``, `*after*`, afterText || '_…empty (could not extract new content)_');

    try {
        await sock.sendMessage(ownerJid(), { text: lines.join('\n'), mentions: [bestEditor, bestOriginalSender] });
    } catch (e) { if (DEBUG) console.log('[ghost] reveal edit failed:', e.message); }
}

// ─────────────────────────────────────────────
//  REVEAL — secret encrypted edit
// ─────────────────────────────────────────────
export async function revealSecretEdit(sock, msg) {
    if (msg.key?.fromMe) return;
    const s = read();
    if (!s.edit) return;

    const sem = msg.message?.secretEncryptedMessage;
    if (!sem) return;

    const targetId = sem.targetMessageKey?.id || msg.key?.id;
    const editor = msg.key?.participant || msg.key?.remoteJid;
    const rec = targetId ? getLedgerEntry(targetId) : null;
    const scopeJid = rec?.scope || (msg.key?.remoteJid?.endsWith('@g.us') ? msg.key.remoteJid : null);
    const bestEditor = await getBestUserJid(editor, sock, scopeJid);
    const bestOriginalSender = await getBestUserJid(rec?.from || editor, sock, scopeJid);

    const originalText = rec?.text || '';

    const selfNum = digitsOf(sock.user?.id || '');
    if (bestEditor && digitsOf(bestEditor) === selfNum) return;
    if (bestOriginalSender && digitsOf(bestOriginalSender) === selfNum) return;

    const stamp = stampNow();

    let scope = '';
    if (rec?.scope) { try { scope = (await sock.groupMetadata(rec.scope)).subject; } catch {} }

    const lines = [
        `👻 *ghost ledger · edited*`, ``,
        `*edited by ·* @${digitsOf(bestEditor)}`,
        `*original sender ·* @${digitsOf(bestOriginalSender)}`,
        `*when ·* ${stamp}`,
    ];
    if (scope) lines.push(`*chat ·* ${scope}`);
    lines.push(``, `*before*`, originalText || '_…not captured_');
    lines.push(``, `*after*`, '_…new text is encrypted by WhatsApp and cannot be read on linked devices_');

    try {
        await sock.sendMessage(ownerJid(), { text: lines.join('\n'), mentions: [bestEditor, bestOriginalSender] });
    } catch (e) { if (DEBUG) console.log('[ghost] reveal secret failed:', e.message); }

    if (targetId) updateLedgerEntry(targetId, { editedAt: Date.now() });
}
