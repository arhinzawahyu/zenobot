import fs from 'fs';
import path from 'path';
import { pipeline } from 'stream/promises';
import {
    downloadContentFromMessage,
    generateWAMessageFromContent
} from '@whiskeysockets/baileys';

import { isOwner, ownerJid, digitsOf, isOwnerChat } from '../core/identity.js';
import { vaultPath, vaultMediaName, dropFromVault } from '../core/vault.js';
import { getBestUserJid } from '../core/jid-resolver.js';
import { sendInteractive, createQuickReply } from '../lib/buttons.js';
import { getPrefix } from '../core/settings.js';
import { inState, statePath } from '../core/paths.js';
import { perSession, forEachSession } from '../core/context.js';
import { findViewOnceMedia, isViewOnceStub, VO_WRAPPERS } from '../lib/viewonce.js';
import { claimOnce } from '../lib/capture.js';

const STATE = () => inState('peek.json');

const DEBUG = process.env.ZENO_DEBUG === '1';

// ─────────────────────────────────────────────
//  State file bootstrap
// ─────────────────────────────────────────────
function initPeekState() {
    statePath();
    const file = STATE();
    if (!fs.existsSync(file)) {
        fs.writeFileSync(file, JSON.stringify({
            v: 2,
            auto: true,
            dest: 'owner',
            watchQuoted: true
        }));
    }
}
initPeekState();

// ─────────────────────────────────────────────
//  State helpers
// ─────────────────────────────────────────────
function read() {
    try {
        const raw = JSON.parse(fs.readFileSync(STATE(), 'utf-8'));
        // Legacy state (v<2) was written when the default was auto:false; that was
        // never an explicit user choice (the .peek command is gated), so arm it.
        const legacy = raw.v !== 2;
        return {
            v: 2,
            auto: legacy ? true : raw.auto !== false,
            dest: raw.dest || 'owner',
            watchQuoted: raw.watchQuoted !== false
        };
    } catch {
        return { v: 2, auto: true, dest: 'owner', watchQuoted: true };
    }
}
function write(o) {
    try {
        statePath();
        fs.writeFileSync(STATE(), JSON.stringify(o, null, 2));
    } catch {}
}

// ─────────────────────────────────────────────
//  Dedupe — prevents the same view-once being
//  captured twice when multiple people reply to it.
// ─────────────────────────────────────────────
const seenQuoted = perSession(() => new Map()); // stanzaId → timestamp (one per session)

setInterval(() => forEachSession(() => {
    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const [id, ts] of seenQuoted.entries()) {
        if (ts < cutoff) seenQuoted.delete(id);
    }
}), 60 * 1000).unref?.();

// ─────────────────────────────────────────────
//  Helper — extract contextInfo from any message node
// ─────────────────────────────────────────────
function extractContextInfo(m) {
    if (!m) return null;
    let cur = m.message || m;

    for (let depth = 0; depth < 5 && cur; depth++) {
        if (cur.contextInfo) return cur.contextInfo;

        const next =
            cur.extendedTextMessage ||
            cur.imageMessage ||
            cur.videoMessage ||
            cur.audioMessage ||
            cur.documentMessage ||
            cur.stickerMessage ||
            cur.ptvMessage ||
            VO_WRAPPERS.map((k) => cur[k]?.message).find(Boolean) ||
            cur.ephemeralMessage?.message ||
            cur.documentWithCaptionMessage?.message;

        if (!next || next === cur) break;
        cur = next;
    }
    return null;
}

// ─────────────────────────────────────────────
//  View-once extractor
//  Works on any message envelope, returns:
//    { node, type, contentKey }
// ─────────────────────────────────────────────
function extractViewOnce(msg) {
    // robust: V1/V2/V2Ext/V3, ptvMessage, ephemeral + caption wrappers; null for empty stubs
    return findViewOnceMedia(msg, { onlyViewOnce: true });
}

// ─────────────────────────────────────────────
//  Any-media extractor (view-once OR normal)
//  Unwraps view-once / ephemeral / caption wrappers and returns
//    { node, type, contentKey, viewOnce }  for image, video, audio,
//  document or sticker. Returns null for plain text etc.
// ─────────────────────────────────────────────
const MEDIA_KEYS = [
    ['imageMessage', 'image'],
    ['videoMessage', 'video'],
    ['audioMessage', 'audio'],
    ['documentMessage', 'document'],
    ['stickerMessage', 'sticker']
];

function extractAnyMedia(msg) {
    const f = findViewOnceMedia(msg);
    return f ? { node: f.node, type: f.type, contentKey: f.contentKey, viewOnce: f.viewOnce } : null;
}

export { extractContextInfo, extractViewOnce, extractAnyMedia };

// ─────────────────────────────────────────────
//  Send strategies
// ─────────────────────────────────────────────

// Method 1 — Forward the media node with viewOnce flag stripped
async function forwardStripped(sock, targetChat, originalMsg, vo, opts = {}) {
    const { quotedMsg = null, mentionSender = null, prefix = '' } = opts;
    if (!vo || !vo.node) return false;
    // Quoted copy without media keys (WhatsApp stripped it) can't be relayed or downloaded
    if (!vo.node.mediaKey || !(vo.node.url || vo.node.directPath)) return false;

    try {
        const cleanNode = { ...vo.node };
        delete cleanNode.viewOnce;

        const cleanContent = { [vo.contentKey === 'ptvMessage' ? 'videoMessage' : vo.contentKey]: cleanNode };

        if (originalMsg?.message?.messageContextInfo) {
            cleanContent.messageContextInfo = originalMsg.message.messageContextInfo;
        }

        if (DEBUG) {
            console.log('[peek:forward] has URL:', !!cleanNode.url,
                '| has mediaKey:', !!cleanNode.mediaKey);
        }

        const waMsg = generateWAMessageFromContent(targetChat, cleanContent, {
            userJid: sock.user?.id,
            quoted: quotedMsg || originalMsg
        });

        // Caption goes as a separate message so it doesn't interfere
        if (prefix || mentionSender) {
            const bestSender = mentionSender ? await getBestUserJid(mentionSender, sock, targetChat) : null;
            const captionText = [
                prefix,
                bestSender ? `from @${digitsOf(bestSender)}` : ''
            ].filter(Boolean).join('\n').trim();
            const mentions = bestSender ? [bestSender] : [];

            try {
                await sock.sendMessage(targetChat, { text: captionText, mentions });
            } catch {}
        }

        await sock.relayMessage(targetChat, waMsg.message, {
            messageId: waMsg.key.id
        });

        if (DEBUG) console.log('[peek:forward] ✅ to', targetChat);
        return true;
    } catch (e) {
        if (DEBUG) console.log('[peek:forward] ❌', e.message);
        return false;
    }
}

// Method 2 — Download the media and re-upload it
async function downloadAndSend(sock, targetChat, vo, opts = {}) {
    const { quotedMsg = null, mentionSender = null, prefix = '' } = opts;
    if (!vo || !vo.node) return false;

    let fp = null;
    try {
        const bestSender = mentionSender ? await getBestUserJid(mentionSender, sock, targetChat) : null;
        const docExt = (vo.node.fileName || '').split('.').pop();
        const ext = vo.type === 'image' ? 'jpg'
            : vo.type === 'video' ? 'mp4'
            : vo.type === 'sticker' ? 'webp'
            : vo.type === 'document' ? (docExt && docExt.length <= 5 && docExt !== vo.node.fileName ? docExt : 'bin')
            : 'ogg';
        const fileName = vaultMediaName(bestSender || 'peek', 'peek', Date.now(), ext);
        fp = vaultPath(fileName);

        const stream = await downloadContentFromMessage(vo.node, vo.type);
        const writeStream = fs.createWriteStream(fp);
        await pipeline(stream, writeStream);

        const caption = [
            prefix,
            vo.node.caption || '',
            bestSender ? `from @${digitsOf(bestSender)}` : ''
        ].filter(Boolean).join('\n').trim();

        const mentions = bestSender ? [bestSender] : [];
        const sendOpts = { caption, mentions };
        if (quotedMsg) sendOpts.quoted = quotedMsg;

        if (vo.type === 'image') {
            await sock.sendMessage(targetChat, { image: { url: fp }, ...sendOpts });
        } else if (vo.type === 'video') {
            await sock.sendMessage(targetChat, { video: { url: fp }, ...sendOpts });
        } else if (vo.type === 'audio') {
            await sock.sendMessage(targetChat, {
                audio: { url: fp },
                mimetype: vo.node.mimetype || 'audio/mpeg',
                ptt: false,
                ...sendOpts
            });
        } else if (vo.type === 'sticker') {
            await sock.sendMessage(targetChat, { sticker: { url: fp }, ...(quotedMsg ? { quoted: quotedMsg } : {}) });
            if (caption) await sock.sendMessage(targetChat, { text: caption, mentions });
        } else if (vo.type === 'document') {
            await sock.sendMessage(targetChat, {
                document: { url: fp },
                mimetype: vo.node.mimetype || 'application/octet-stream',
                fileName: vo.node.fileName || fileName,
                ...sendOpts
            });
        } else {
            dropFromVault(fp);
            return false;
        }

        dropFromVault(fp);
        if (DEBUG) console.log('[peek:download] ✅ to', targetChat);
        return true;
    } catch (e) {
        if (fp) dropFromVault(fp);
        if (DEBUG) console.log('[peek:download] ❌', e.message);
        return false;
    }
}

// Try forward first, fall back to download
async function revealViewOnce(sock, targetChat, originalMsg, vo, opts = {}) {
    const forwarded = await forwardStripped(sock, targetChat, originalMsg, vo, opts);
    if (forwarded) return { method: 'forward', ok: true };

    if (DEBUG) console.log('[peek] falling back to download');
    const downloaded = await downloadAndSend(sock, targetChat, vo, opts);
    return { method: 'download', ok: downloaded };
}

// ─────────────────────────────────────────────
//  .peek command
// ─────────────────────────────────────────────

/**
 * Kartu menu peek (status + tombol). Dipakai saat `.peek` dibuka dan saat
 * auto-peek dinyalakan, supaya menunya juga dikirim ke nomor pribadi owner.
 */
async function sendPeekMenu(sock, chat, quotedMsg = null) {
    const s = read();
    const p = getPrefix();
    const payload = {
        body:
            `👁️ *peek*\n\n` +
            `auto-peek    ➜ ${s.auto ? 'ON' : 'OFF'}\n` +
            `quoted-watch ➜ ${s.watchQuoted ? 'ON' : 'OFF'}\n` +
            `destination  ➜ ${s.dest}\n`,
        footer: 'Provided by Zenobyza — pilih opsi di bawah',
        buttons: [
            createQuickReply(s.auto ? 'Auto-Peek OFF' : 'Auto-Peek ON', `${p}peek auto ${s.auto ? 'off' : 'on'}`),
            createQuickReply(s.watchQuoted ? 'Watch OFF' : 'Watch ON', `${p}peek watch ${s.watchQuoted ? 'off' : 'on'}`),
            createQuickReply(`Dest: ${s.dest === 'owner' ? 'same' : s.dest === 'same' ? 'both' : 'owner'}`, `${p}peek dest ${s.dest === 'owner' ? 'same' : s.dest === 'same' ? 'both' : 'owner'}`),
        ]
    };
    return sendInteractive(sock, chat, payload, quotedMsg ? { quoted: quotedMsg } : undefined);
}

/** Kirim menu peek ke chat pribadi owner (kalau perintah dipanggil dari chat lain). */
async function sendPeekMenuToOwner(sock, chat, msg) {
    const target = isOwnerChat(chat) ? chat : ownerJid();
    try {
        await sendPeekMenu(sock, target, target === chat ? msg : null);
    } catch (e) {
        console.error('[peek] gagal kirim menu ke nomor pribadi:', e?.message || e);
    }
}

export async function peekCommand(sock, chat, msg, args) {
    const from = msg.key.participant || msg.key.remoteJid;
    let a0 = (args?.[0] || '').toLowerCase();
    let a1 = (args?.[1] || '').toLowerCase();

    const ctx = extractContextInfo(msg);
    const quoted = ctx?.quotedMessage;
    const hasQuote = !!quoted;

    // ── Settings commands ──
    const isSettingsCmd = a0 === 'auto' || a0 === 'dest' || a0 === 'watch' ||
                          a0 === 'on' || a0 === 'off';

    if (isSettingsCmd || (!hasQuote && a0)) {
        if (!msg.key.fromMe && !isOwner(from)) {
            return sock.sendMessage(chat, { text: '⛔ Owner only.' }, { quoted: msg });
        }
        const s = read();

        if (a0 === 'toggle1') {
            a0 = 'auto';
            a1 = s.auto ? 'off' : 'on';
        } else if (a0 === 'toggle2') {
            a0 = 'watch';
            a1 = s.watchQuoted ? 'off' : 'on';
        } else if (a0 === 'toggle3') {
            a0 = 'dest';
            a1 = s.dest === 'owner' ? 'same' : (s.dest === 'same' ? 'both' : 'owner');
        }

        if (a0 === 'auto' || a0 === 'on' || a0 === 'off') {
            const wantOn = a0 === 'on' || a1 === 'on';
            if (a0 === 'auto' && a1 !== 'on' && a1 !== 'off') {
                return sock.sendMessage(chat, {
                    text: '👁️ use _.peek auto on_ or _.peek auto off_'
                }, { quoted: msg });
            }
            if (s.auto === wantOn) {
                await sock.sendMessage(chat, {
                    text: `ℹ️ auto-peek is already *${s.auto ? 'armed (ON)' : 'disarmed (OFF)'}*.`
                }, { quoted: msg });
                if (s.auto) await sendPeekMenuToOwner(sock, chat, msg);
                return;
            }
            s.auto = wantOn;
            write(s);
            await sock.sendMessage(chat, {
                text: s.auto ? '👁️ auto-peek armed.' : '👁️ auto-peek disarmed.'
            }, { quoted: msg });
            if (s.auto) await sendPeekMenuToOwner(sock, chat, msg);
            return;
        }

        if (a0 === 'watch') {
            if (a1 !== 'on' && a1 !== 'off') {
                return sock.sendMessage(chat, {
                    text: '👁️ use _.peek watch on_ or _.peek watch off_'
                }, { quoted: msg });
            }
            const wantOn = a1 === 'on';
            if (s.watchQuoted === wantOn) {
                return sock.sendMessage(chat, {
                    text: `ℹ️ quoted-watcher is already *${s.watchQuoted ? 'armed (ON)' : 'disarmed (OFF)'}*.`
                }, { quoted: msg });
            }
            s.watchQuoted = wantOn;
            write(s);
            return sock.sendMessage(chat, {
                text: s.watchQuoted
                    ? '👁️ quoted-watcher armed. Every quoted media (incl. view-once) goes to the bot DM.'
                    : '👁️ quoted-watcher disarmed.'
            }, { quoted: msg });
        }

        if (a0 === 'dest') {
            if (!['owner', 'same', 'both'].includes(a1)) {
                return sock.sendMessage(chat, {
                    text: '👁️ destination must be one of: owner, same, both'
                }, { quoted: msg });
            }
            s.dest = a1;
            write(s);
            return sock.sendMessage(chat, {
                text: `👁️ peek destination set to *${a1}*.`
            }, { quoted: msg });
        }

        return sock.sendMessage(chat, { text: `👁️ unknown option _${a0}_.` }, { quoted: msg });
    }

    // ── Status card ──
    if (!hasQuote) {
        const s = read();
        const p = getPrefix();
        return sendInteractive(sock, chat, {
            body:
                `👁️ *peek*\n\n` +
                `auto-peek    · ${s.auto ? 'ON' : 'OFF'}\n` +
                `quoted-watch · ${s.watchQuoted ? 'ON' : 'OFF'}\n` +
                `destination  · ${s.dest}\n`,
            footer: 'Provided by Zenobyza · Select an option below',
            buttons: [
                createQuickReply(s.auto ? 'Auto-Peek OFF' : 'Auto-Peek ON', `${p}peek auto ${s.auto ? 'off' : 'on'}`),
                createQuickReply(s.watchQuoted ? 'Watch OFF' : 'Watch ON', `${p}peek watch ${s.watchQuoted ? 'off' : 'on'}`),
                createQuickReply(`Dest: ${s.dest === 'owner' ? 'same' : s.dest === 'same' ? 'both' : 'owner'}`, `${p}peek dest ${s.dest === 'owner' ? 'same' : s.dest === 'same' ? 'both' : 'owner'}`),
            ]
        }, { quoted: msg });
    }

    // ── Manual reveal ──
    const pseudoMsg = { message: quoted };
    const vo = extractViewOnce(pseudoMsg) || extractAnyMedia(pseudoMsg);

    if (DEBUG) {
        console.log('[peek:cmd] quoted keys:', quoted ? Object.keys(quoted) : null);
        console.log('[peek:cmd] extract →', vo ? vo.type : 'null');
    }

    if (!vo) {
        return sock.sendMessage(chat, {
            text: '👁️ that message has no media (or content has expired).'
        }, { quoted: msg });
    }

    const originalMsg = { key: msg.key, message: quoted };
    const result = await revealViewOnce(sock, chat, originalMsg, vo, { quotedMsg: msg });

    if (!result.ok) {
        return sock.sendMessage(chat, {
            text: "👁️ couldn't retrieve that media — content may have expired."
        }, { quoted: msg });
    }

    if (DEBUG) console.log('[peek:cmd] succeeded via', result.method);
}

// ─────────────────────────────────────────────
//  Auto-peek — attempts to catch view-onces
//  as they arrive (usually only works for
//  direct/forwarded view-onces with content).
// ─────────────────────────────────────────────
export async function autoPeek(sock, msg) {
    const s = read();
    if (!s.auto) return;

    const chat = msg.key?.remoteJid;
    const sender = msg.key?.participant || chat;
    if (chat === 'status@broadcast') return; // status ditangani modul lurk (sekali lihat saja)
    if (chat?.endsWith('@newsletter') || sender?.endsWith('@newsletter')) return;

    // ── Skip owner DM — prevents spam loop ──
    if (isOwnerChat(msg.key?.remoteJid)) return;

    if (isViewOnceStub(msg)) {
        await sendViewOnceStubPlaceholder(sock, msg, s);
        return;
    }

    const vo = extractViewOnce({ message: msg.message });
    if (DEBUG) {
        console.log('[peek:auto] incoming', msg.key?.id,
            '| isViewOnce:', msg.key?.isViewOnce,
            '→', vo ? vo.type : 'not view-once');
    }
    if (!vo) return;

    // One delivery per view-once id: skip if capture/peek/stub already sent it.
    if (!claimOnce(msg.key.id)) return;

    const originChat = msg.key.remoteJid;
    const voSender = msg.key.participant || msg.key.remoteJid;
    const prefix = `👁️ *auto-peek · ${vo.type}*`;

    const targets = [];
    if (s.dest === 'owner' || s.dest === 'both') targets.push(ownerJid());
    if (s.dest === 'same'  || s.dest === 'both') targets.push(originChat);

    for (const target of targets) {
        const result = await revealViewOnce(sock, target, msg, vo, {
            mentionSender: voSender,
            prefix
        });
        if (DEBUG) console.log('[peek:auto]', target, '→', result.method, result.ok);
    }
}

// ─────────────────────────────────────────────
//  NEW — Passive quoted watcher
//
//  Runs on EVERY inbound message. If the message
//  quotes a view-once, their phone embedded the
//  real content in contextInfo.quotedMessage.
//  We extract it and send it straight to your DM.
//
//  This is the only way to reliably catch view-onces
//  on a linked device — the original stub never
//  reveals itself, but any reply to it does.
// ─────────────────────────────────────────────
export async function watchQuotedViewOnce(sock, msg) {
    const s = read();
    if (!s.watchQuoted) return;

    const chat = msg.key?.remoteJid;
    const sender = msg.key?.participant || chat;
    if (chat === 'status@broadcast') return; // status ditangani modul lurk (sekali lihat saja)
    if (chat?.endsWith('@newsletter') || sender?.endsWith('@newsletter')) return;

    // Skip owner DM — prevents loop when quoted view-once is forwarded/replied to in self-chat
    if (isOwnerChat(msg.key?.remoteJid)) return;

    // Skip commands — the user is handling it manually
    const body = (
        msg.message?.conversation ||
        msg.message?.extendedTextMessage?.text ||
        msg.message?.imageMessage?.caption ||
        msg.message?.videoMessage?.caption ||
        ''
    ).trim();
    if (body.startsWith('.')) return;

    // Look for quoted content in any media type using extractContextInfo
    const ctx = extractContextInfo(msg);

    if (!ctx?.quotedMessage) return;

    const quotedId = ctx.stanzaId;
    if (!quotedId) return;
    if (seenQuoted.has(quotedId)) return;

    // Extract ANY media from the quote (view-once, image, video, audio, document, sticker)
    const vo = extractViewOnce({ message: ctx.quotedMessage }) || extractAnyMedia({ message: ctx.quotedMessage });
    if (!vo) return;
    const isVO = vo.viewOnce !== false && (vo.viewOnce === true || !!extractViewOnce({ message: ctx.quotedMessage }));

    // One delivery per quoted id as well.
    if (!claimOnce(quotedId)) return;

    // Mark BEFORE the async work to avoid races
    seenQuoted.set(quotedId, Date.now());

    // Original sender of the quoted view-once
    const originalSender = ctx.participant || msg.key.participant || msg.key.remoteJid;

    // Always send to owner DM — the passive watcher is silent
    try {
        const result = await revealViewOnce(sock, ownerJid(), msg, vo, {
            mentionSender: originalSender,
            prefix: `👁️ *peek · quoted ${isVO ? 'view-once ' : ''}${vo.type}*`
        });

        console.log(
            `[peek:watch] captured ${quotedId} (${vo.type}) via ${result.method} → owner DM`
        );
    } catch (e) {
        if (DEBUG) console.log('[peek:watch] ❌', e.message);
    }
}


// ─────────────────────────────────────────────
//  Placeholder for view-once messages whose media never arrived
//  (empty stub / view_once_unavailable). Sent once per message id.
// ─────────────────────────────────────────────
export async function sendViewOnceStubPlaceholder(sock, msg, settings = read()) {
    try {
        const id = msg.key?.id;
        if (id && !claimOnce(`stub:${id}`)) return;
        const chat = msg.key?.remoteJid;
        if (!chat || chat.endsWith('@newsletter') || chat === 'status@broadcast' || isOwnerChat(chat)) return;
        if (!settings?.auto) return;
        const sender = msg.key.participant || chat;
        const best = await getBestUserJid(sender, sock, chat).catch(() => sender);
        const text = `👁️ *view-once received* — media unavailable\nfrom @${digitsOf(best || sender)}\n_WhatsApp did not deliver the media to this linked device, so there is nothing to reveal._`;
        const targets = [];
        if (settings.dest === 'owner' || settings.dest === 'both') targets.push(ownerJid());
        if (settings.dest === 'same' || settings.dest === 'both') targets.push(chat);
        for (const t of targets) {
            try { await sock.sendMessage(t, { text, mentions: [best || sender] }); } catch {}
        }
    } catch (e) { if (DEBUG) console.log('[peek:stub]', e.message); }
}
