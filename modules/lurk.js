import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pipeline } from 'stream/promises';
import { downloadContentFromMessage } from '@whiskeysockets/baileys';
import { isOwner, ownerJid, digitsOf } from '../core/identity.js';
import { vaultPath, vaultMediaName, dropFromVault } from '../core/vault.js';
import { getBestUserJid } from '../core/jid-resolver.js';
import { sendInteractive, createQuickReply } from '../lib/buttons.js';
import { getPrefix } from '../core/settings.js';
import { perSession, forEachSession } from '../core/context.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const STATE = path.join(here, '..', 'state', 'lurk.json');

const DEBUG = process.env.WRAITH_DEBUG === '1';

// ─────────────────────────────────────────────
//  State
// ─────────────────────────────────────────────
fs.mkdirSync(path.dirname(STATE), { recursive: true });
// Stealth by default: statuses are NOT marked as seen and NOT reacted to.
// (Silent status saving stays on - it sends no "seen" signal.)
// `v: 2` marks the stealth defaults; older state files are switched once.
try {
    let raw = null;
    try { raw = JSON.parse(fs.readFileSync(STATE, 'utf-8')); } catch {}
    if (!raw || raw.v !== 2) {
        fs.writeFileSync(STATE, JSON.stringify({
            on: false,
            react: false,
            emoji: raw?.emoji || '❤️',
            download: raw ? raw.download !== false : true,
            v: 2
        }, null, 2));
    }
} catch {}

function read() {
    try {
        const raw = JSON.parse(fs.readFileSync(STATE, 'utf-8'));
        return {
            on: raw.on === true,
            react: raw.react === true,
            emoji: raw.emoji || '❤️',
            download: raw.download !== false,
            v: 2
        };
    } catch {
        return { on: false, react: false, emoji: '❤️', download: true, v: 2 };
    }
}

function write(o) {
    try { fs.writeFileSync(STATE, JSON.stringify(o, null, 2)); } catch {}
}

// Shared with `.offin status on|off` — one source of truth for status forwarding.
export function statusCaptureEnabled() { return read().download === true; }
export function setStatusCapture(on) {
    const s = read();
    s.download = on === true;
    write(s);
}

export function isLurking() { return read().on === true; }
function isReacting()     { return read().react === true; }
function isDownloading()  { return read().download === true; }
function emoji()          { return read().emoji || '❤️'; }

const RANDOM_POOL = ['❤️','🔥','👍','😮','😂','😍','🥰','😎','🙌','✨','💯','🎉','🍀','⚡','🌙'];

function pickEmoji() {
    const e = emoji();
    if (e === 'random') return RANDOM_POOL[Math.floor(Math.random() * RANDOM_POOL.length)];
    return e;
}

// ─────────────────────────────────────────────
//  .lurk — command
// ─────────────────────────────────────────────
export async function lurkCommand(sock, chat, msg, args) {
    const from = msg.key.participant || msg.key.remoteJid;

    if (!msg.key.fromMe && !isOwner(from)) {
        return sock.sendMessage(chat, { text: '⛔ Owner only.' }, { quoted: msg });
    }

    const s = read();
    let a0 = (args?.[0] || '').toLowerCase();
    let a1 = (args?.[1] || '').toLowerCase();

    const p = getPrefix();
    if (!a0) {
        return sendInteractive(sock, chat, {
            body:
                `🌒 *lurk* — status watcher\n\n` +
                `auto-view  · ${s.on ? 'ON' : 'OFF'}\n` +
                `auto-react · ${s.react ? 'ON' : 'OFF'}\n` +
                `download   · ${s.download ? 'ON' : 'OFF'}\n` +
                `emoji      · ${s.emoji}\n`,
            footer: 'Provided by ZenoBot · Select an option below',
            buttons: [
                createQuickReply(s.on ? 'Auto-View OFF' : 'Auto-View ON', `${p}lurk ${s.on ? 'off' : 'on'}`),
                createQuickReply(s.react ? 'Auto-React OFF' : 'Auto-React ON', `${p}lurk react ${s.react ? 'off' : 'on'}`),
                createQuickReply(s.download ? 'Download OFF' : 'Download ON', `${p}lurk download ${s.download ? 'off' : 'on'}`),
            ]
        }, { quoted: msg });
    }

    if (a0 === 'toggle1') {
        a0 = s.on ? 'off' : 'on';
    } else if (a0 === 'toggle2') {
        a0 = 'react';
        a1 = s.react ? 'off' : 'on';
    } else if (a0 === 'toggle3') {
        a0 = 'download';
        a1 = s.download ? 'off' : 'on';
    }

    if (a0 === 'on' || a0 === 'off') {
        const targetState = a0 === 'on';
        if (s.on === targetState) {
            return sendInteractive(sock, chat, {
                body: `ℹ️ Lurk auto-view is already *${s.on ? 'ENGAGED (ON)' : 'DISENGAGED (OFF)'}*.\n\n` +
                      `auto-view  · ${s.on ? 'ON' : 'OFF'}\n` +
                      `auto-react · ${s.react ? 'ON' : 'OFF'}\n` +
                      `download   · ${s.download ? 'ON' : 'OFF'}\n` +
                      `emoji      · ${s.emoji}\n`,
                footer: 'Provided by ZenoBot · Select an option below',
                buttons: [
                    createQuickReply(s.on ? 'Auto-View OFF' : 'Auto-View ON', `${p}lurk ${s.on ? 'off' : 'on'}`),
                    createQuickReply(s.react ? 'Auto-React OFF' : 'Auto-React ON', `${p}lurk react ${s.react ? 'off' : 'on'}`),
                    createQuickReply(s.download ? 'Download OFF' : 'Download ON', `${p}lurk download ${s.download ? 'off' : 'on'}`),
                ]
            }, { quoted: msg });
        }
        s.on = targetState;
        write(s);
        return sendInteractive(sock, chat, {
            body: `🌒 Lurk auto-view is now *${s.on ? 'ENGAGED (ON)' : 'DISENGAGED (OFF)'}*.\n\n` +
                  `auto-view  · ${s.on ? 'ON' : 'OFF'}\n` +
                  `auto-react · ${s.react ? 'ON' : 'OFF'}\n` +
                  `download   · ${s.download ? 'ON' : 'OFF'}\n` +
                  `emoji      · ${s.emoji}\n`,
            footer: 'Provided by ZenoBot · Select an option below',
            buttons: [
                createQuickReply(s.on ? 'Auto-View OFF' : 'Auto-View ON', `${p}lurk ${s.on ? 'off' : 'on'}`),
                createQuickReply(s.react ? 'Auto-React OFF' : 'Auto-React ON', `${p}lurk react ${s.react ? 'off' : 'on'}`),
                createQuickReply(s.download ? 'Download OFF' : 'Download ON', `${p}lurk download ${s.download ? 'off' : 'on'}`),
            ]
        }, { quoted: msg });
    }

    if (a0 === 'react') {
        if (a1 !== 'on' && a1 !== 'off') {
            return sock.sendMessage(chat, { text: '🌒 use _.lurk react on|off_' }, { quoted: msg });
        }
        const targetState = a1 === 'on';
        if (s.react === targetState) {
            return sendInteractive(sock, chat, {
                body: `ℹ️ Lurk auto-react is already *${s.react ? 'ENABLED (ON)' : 'DISABLED (OFF)'}*.\n\n` +
                      `auto-view  · ${s.on ? 'ON' : 'OFF'}\n` +
                      `auto-react · ${s.react ? 'ON' : 'OFF'}\n` +
                      `download   · ${s.download ? 'ON' : 'OFF'}\n` +
                      `emoji      · ${s.emoji}\n`,
                footer: 'Provided by ZenoBot · Select an option below',
                buttons: [
                    createQuickReply(s.on ? 'Auto-View OFF' : 'Auto-View ON', `${p}lurk ${s.on ? 'off' : 'on'}`),
                    createQuickReply(s.react ? 'Auto-React OFF' : 'Auto-React ON', `${p}lurk react ${s.react ? 'off' : 'on'}`),
                    createQuickReply(s.download ? 'Download OFF' : 'Download ON', `${p}lurk download ${s.download ? 'off' : 'on'}`),
                ]
            }, { quoted: msg });
        }
        s.react = targetState;
        write(s);
        return sendInteractive(sock, chat, {
            body: `🌒 Lurk auto-react is now *${s.react ? 'ENABLED (ON)' : 'DISABLED (OFF)'}*.\n\n` +
                  `auto-view  · ${s.on ? 'ON' : 'OFF'}\n` +
                  `auto-react · ${s.react ? 'ON' : 'OFF'}\n` +
                  `download   · ${s.download ? 'ON' : 'OFF'}\n` +
                  `emoji      · ${s.emoji}\n`,
            footer: 'Provided by ZenoBot · Select an option below',
            buttons: [
                createQuickReply(s.on ? 'Auto-View OFF' : 'Auto-View ON', `${p}lurk ${s.on ? 'off' : 'on'}`),
                createQuickReply(s.react ? 'Auto-React OFF' : 'Auto-React ON', `${p}lurk react ${s.react ? 'off' : 'on'}`),
                createQuickReply(s.download ? 'Download OFF' : 'Download ON', `${p}lurk download ${s.download ? 'off' : 'on'}`),
            ]
        }, { quoted: msg });
    }

    if (a0 === 'download') {
        if (a1 !== 'on' && a1 !== 'off') {
            return sock.sendMessage(chat, { text: '🌒 use _.lurk download on|off_' }, { quoted: msg });
        }
        const targetState = a1 === 'on';
        if (s.download === targetState) {
            return sendInteractive(sock, chat, {
                body: `ℹ️ Status download is already *${s.download ? 'ENABLED (ON)' : 'DISABLED (OFF)'}*.\n\n` +
                      `auto-view  · ${s.on ? 'ON' : 'OFF'}\n` +
                      `auto-react · ${s.react ? 'ON' : 'OFF'}\n` +
                      `download   · ${s.download ? 'ON' : 'OFF'}\n` +
                      `emoji      · ${s.emoji}\n`,
                footer: 'Provided by ZenoBot · Select an option below',
                buttons: [
                    createQuickReply(s.on ? 'Auto-View OFF' : 'Auto-View ON', `${p}lurk ${s.on ? 'off' : 'on'}`),
                    createQuickReply(s.react ? 'Auto-React OFF' : 'Auto-React ON', `${p}lurk react ${s.react ? 'off' : 'on'}`),
                    createQuickReply(s.download ? 'Download OFF' : 'Download ON', `${p}lurk download ${s.download ? 'off' : 'on'}`),
                ]
            }, { quoted: msg });
        }
        s.download = targetState;
        write(s);
        return sendInteractive(sock, chat, {
            body: `🌒 Status download is now *${s.download ? 'ENABLED (ON)' : 'DISABLED (OFF)'}*.\n\n` +
                  `auto-view  · ${s.on ? 'ON' : 'OFF'}\n` +
                  `auto-react · ${s.react ? 'ON' : 'OFF'}\n` +
                  `download   · ${s.download ? 'ON' : 'OFF'}\n` +
                  `emoji      · ${s.emoji}\n`,
            footer: 'Provided by ZenoBot · Select an option below',
            buttons: [
                createQuickReply(s.on ? 'Auto-View OFF' : 'Auto-View ON', `${p}lurk ${s.on ? 'off' : 'on'}`),
                createQuickReply(s.react ? 'Auto-React OFF' : 'Auto-React ON', `${p}lurk react ${s.react ? 'off' : 'on'}`),
                createQuickReply(s.download ? 'Download OFF' : 'Download ON', `${p}lurk download ${s.download ? 'off' : 'on'}`),
            ]
        }, { quoted: msg });
    }

    if (a0 === 'emoji') {
        if (!a1) {
            return sock.sendMessage(chat, { text: '🌒 use _.lurk emoji ❤️_' }, { quoted: msg });
        }

        if (a1 === 'random') {
            s.emoji = 'random';
            write(s);
            return sock.sendMessage(chat, { text: '🌒 each status will get a random emoji.' }, { quoted: msg });
        }

        if (a1 === 'none' || a1 === 'off') {
            s.emoji = '';
            write(s);
            return sock.sendMessage(chat, { text: '🌒 reactions will be empty (silent).' }, { quoted: msg });
        }

        const chosen = args[1];
        s.emoji = chosen;
        write(s);
        return sock.sendMessage(chat, { text: `🌒 reaction emoji set to ${chosen}` }, { quoted: msg });
    }

    return sock.sendMessage(chat, { text: '🌒 unknown option.' }, { quoted: msg });
}

// ─────────────────────────────────────────────
//  Reaction attach
// ─────────────────────────────────────────────
async function attach(sock, key) {
    if (!isReacting()) return;

    const chosen = pickEmoji();

    try {
        await sock.relayMessage('status@broadcast', {
            reactionMessage: {
                key: {
                    remoteJid: 'status@broadcast',
                    id: key.id,
                    participant: key.participant || key.remoteJid,
                    fromMe: false
                },
                text: chosen
            }
        }, {
            messageId: key.id,
            statusJidList: [key.participant || key.remoteJid]
        });
    } catch {}
}

// ─────────────────────────────────────────────
//  Download / forward status without seen/reaction
//  (media + text statuses from other people)
// ─────────────────────────────────────────────
const sentStatuses = perSession(() => new Map()); // status id → timestamp

setInterval(() => forEachSession(() => {
    const cutoff = Date.now() - 60 * 60 * 1000;
    for (const [id, ts] of sentStatuses.entries()) {
        if (ts < cutoff) sentStatuses.delete(id);
    }
}), 10 * 60 * 1000).unref?.();

async function downloadStatus(sock, key, statusMsg) {
    if (!isDownloading()) return;

    try {
        const m = statusMsg?.message;
        if (!m) return;
        if (!key?.id || key.fromMe) return;

        const rawSender = key.participant || key.remoteJid;
        if (!rawSender || rawSender === 'status@broadcast') return;

        // Hanya status SEKALI LIHAT (view-once) yang diambil.
        // Status foto/video/teks biasa diabaikan.
        const viewOnceWrap =
            m.viewOnceMessageV3?.message ||
            m.viewOnceMessageV2?.message ||
            m.viewOnceMessageV2Extension?.message ||
            m.viewOnceMessage?.message ||
            null;
        const ephemeralWrap = m.ephemeralMessage?.message || m;
        const isViewOnce = !!viewOnceWrap ||
            !!(ephemeralWrap.viewOnceMessageV3 || ephemeralWrap.viewOnceMessageV2 ||
               ephemeralWrap.viewOnceMessageV2Extension || ephemeralWrap.viewOnceMessage);
        if (!isViewOnce) return;

        // Extract media node from view-once wrapper
        let node = null;
        let type = null;
        const wrapped = viewOnceWrap || ephemeralWrap;

        if (wrapped.imageMessage)       { node = wrapped.imageMessage;       type = 'image'; }
        else if (wrapped.videoMessage)  { node = wrapped.videoMessage;       type = 'video'; }
        else if (wrapped.audioMessage)  { node = wrapped.audioMessage;       type = 'audio'; }
        if (!node || !type) return;
        if (!isViewOnce && node.viewOnce !== true) return;

        // 1 status id = 1 kali kirim (tidak berulang)
        if (sentStatuses.has(key.id)) return;
        sentStatuses.set(key.id, Date.now());

        const bestSender = await getBestUserJid(rawSender, sock);
        const selfDigits = digitsOf(sock.user?.id || '');
        const ownerDigits = digitsOf(ownerJid());
        const senderDigits = digitsOf(bestSender);
        // "dari orang lain" — skip status milik owner/bot sendiri
        if (
            isOwner(bestSender) ||
            isOwner(rawSender) ||
            (senderDigits && (senderDigits === selfDigits || senderDigits === ownerDigits))
        ) {
            return;
        }

        // Save to vault via stream
        const ext = type === 'image' ? 'jpg' : (type === 'video' ? 'mp4' : 'ogg');
        const fp = vaultPath(vaultMediaName(bestSender, 'status', key.id, ext));
        const stream = await downloadContentFromMessage(node, type);
        const writeStream = fs.createWriteStream(fp);
        await pipeline(stream, writeStream);

        // Forward to owner DM
        const extra = node.caption ? `\n${node.caption}` : '';
        const caption = `🌒 *status captured* · ${type}\nfrom @${digitsOf(bestSender)}${extra}`;

        const sendOpts = { caption, mentions: [bestSender] };

        if (type === 'image') {
            await sock.sendMessage(ownerJid(), { image: { url: fp }, ...sendOpts });
        } else if (type === 'video') {
            await sock.sendMessage(ownerJid(), { video: { url: fp }, ...sendOpts });
        } else if (type === 'audio') {
            await sock.sendMessage(ownerJid(), {
                audio: { url: fp },
                mimetype: node.mimetype || 'audio/mpeg',
                ptt: false,
                ...sendOpts
            });
        }

        dropFromVault(fp);
        if (DEBUG) console.log(`[lurk:download] captured ${type} from ${bestSender}`);
    } catch (e) {
        if (DEBUG) console.log('[lurk:download] error:', e.message);
    }
}

// ─────────────────────────────────────────────
//  View with retry
// ─────────────────────────────────────────────
async function viewWithRetry(sock, key) {
    try {
        await sock.readMessages([key]);
    } catch (e) {
        if (String(e.message).includes('rate-overlimit')) {
            await new Promise(r => setTimeout(r, 2500));
            try { await sock.readMessages([key]); } catch {}
        }
    }
}

// ─────────────────────────────────────────────
//  Payload normalizer — accepts every shape
//  the socket can throw at us:
//    · messages.upsert        → { messages: [WAMessage] }
//    · status.update          → WAMessageKey[]          (array!)
//    · messages.delete        → { keys: [WAMessageKey] }
//    · single key / reaction  → { key } / { reaction: { key } }
// ─────────────────────────────────────────────
function collectCandidates(payload) {
    const out = [];
    const seen = new Set();

    function push(key, msg) {
        if (!key?.id) return;
        if (key.remoteJid !== 'status@broadcast') return;
        if (seen.has(key.id)) return;
        seen.add(key.id);
        out.push({ key, msg: msg || null });
    }

    // status.update → bare array of keys
    if (Array.isArray(payload)) {
        for (const k of payload) push(k, null);
    }

    // messages.upsert → full messages (needed for download)
    if (Array.isArray(payload?.messages)) {
        for (const m of payload.messages) push(m?.key, m);
    }

    // messages.delete → { keys: [...] }
    if (Array.isArray(payload?.keys)) {
        for (const k of payload.keys) push(k, null);
    }

    // single message / single key
    if (payload?.key?.remoteJid === 'status@broadcast') {
        push(payload.key, payload.message ? payload : null);
    }

    // reaction events
    if (payload?.reaction?.key?.remoteJid === 'status@broadcast') {
        push(payload.reaction.key, null);
    }

    return out;
}

// ─────────────────────────────────────────────
//  Handler — called by router on status events
// ─────────────────────────────────────────────
export async function lurkTick(sock, payload) {
    const s = read();
    // Hanya mode diam: tidak pernah melihat (read), tidak pernah bereaksi.
    if (!s.download) return;

    const candidates = collectCandidates(payload);
    if (!candidates.length) return;

    await new Promise(r => setTimeout(r, 800));

    for (const { key, msg } of candidates) {
        await downloadStatus(sock, key, msg);
    }
}
