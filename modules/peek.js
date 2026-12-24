// ─────────────────────────────────────────────
// Zenobyza · modules/peek.js
// .peek — manual reveal of a quoted view-once / media.
// Auto view-once capture lives in lib/capture.js; deleted/edited messages
// are handled by modules/ghost.js. Nothing here runs on its own.
// ─────────────────────────────────────────────
import {
    downloadContentFromMessage,
    generateWAMessageFromContent
} from '@whiskeysockets/baileys';

import { digitsOf } from '../core/identity.js';
import { vaultPath, vaultMediaName, dropFromVault } from '../core/vault.js';
import { getBestUserJid } from '../core/jid-resolver.js';
import { findViewOnceMedia, VO_WRAPPERS } from '../lib/viewonce.js';
import fs from 'fs';
import { pipeline } from 'stream/promises';

const DEBUG = process.env.ZENO_DEBUG === '1';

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

// Robust extraction of the first media node (view-once or plain).
function extractAnyMedia(msg) {
    const f = findViewOnceMedia(msg);
    return f ? { node: f.node, type: f.type, contentKey: f.contentKey, viewOnce: f.viewOnce, ptv: f.ptv } : null;
}

export { extractContextInfo, extractAnyMedia };
export const extractViewOnce = (msg) => findViewOnceMedia(msg, { onlyViewOnce: true });

// ─────────────────────────────────────────────
//  Send strategies
// ─────────────────────────────────────────────
async function forwardStripped(sock, targetChat, originalMsg, vo, opts = {}) {
    const { quotedMsg = null, mentionSender = null, prefix = '' } = opts;
    if (!vo || !vo.node) return false;
    if (!vo.node.mediaKey || !(vo.node.url || vo.node.directPath)) return false;

    try {
        const cleanNode = { ...vo.node };
        delete cleanNode.viewOnce;

        const key = vo.contentKey === 'ptvMessage' ? 'videoMessage' : vo.contentKey;
        const cleanContent = { [key]: cleanNode };

        if (originalMsg?.message?.messageContextInfo) {
            cleanContent.messageContextInfo = originalMsg.message.messageContextInfo;
        }

        const waMsg = generateWAMessageFromContent(targetChat, cleanContent, {
            userJid: sock.user?.id,
            quoted: quotedMsg || originalMsg
        });

        if (prefix || mentionSender) {
            const bestSender = mentionSender ? await getBestUserJid(mentionSender, sock, targetChat) : null;
            const captionText = [
                prefix,
                bestSender ? `from @${digitsOf(bestSender)}` : ''
            ].filter(Boolean).join('\n').trim();
            try {
                await sock.sendMessage(targetChat, { text: captionText, mentions: bestSender ? [bestSender] : [] });
            } catch {}
        }

        await sock.relayMessage(targetChat, waMsg.message, { messageId: waMsg.key.id });
        return true;
    } catch (e) {
        if (DEBUG) console.log('[peek:forward] ❌', e.message);
        return false;
    }
}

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
        fp = vaultPath(vaultMediaName(bestSender || 'peek', 'peek', Date.now(), ext));

        const stream = await downloadContentFromMessage(vo.node, vo.type);
        await pipeline(stream, fs.createWriteStream(fp));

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
                ptt: vo.node.ptt === true,
                ...sendOpts
            });
        } else if (vo.type === 'sticker') {
            await sock.sendMessage(targetChat, { sticker: { url: fp }, ...(quotedMsg ? { quoted: quotedMsg } : {}) });
            if (caption) await sock.sendMessage(targetChat, { text: caption, mentions });
        } else if (vo.type === 'document') {
            await sock.sendMessage(targetChat, {
                document: { url: fp },
                mimetype: vo.node.mimetype || 'application/octet-stream',
                fileName: vo.node.fileName || fp.split(/[\\/]/).pop(),
                ...sendOpts
            });
        } else {
            return false;
        }

        return true;
    } catch (e) {
        if (DEBUG) console.log('[peek:download] ❌', e.message);
        return false;
    } finally {
        if (fp) dropFromVault(fp);
    }
}

async function revealViewOnce(sock, targetChat, originalMsg, vo, opts = {}) {
    const forwarded = await forwardStripped(sock, targetChat, originalMsg, vo, opts);
    if (forwarded) return { method: 'forward', ok: true };
    const downloaded = await downloadAndSend(sock, targetChat, vo, opts);
    return { method: 'download', ok: downloaded };
}

// ─────────────────────────────────────────────
//  .peek command — quote a message and run it
// ─────────────────────────────────────────────
export async function peekCommand(sock, chat, msg, args) {
    const ctx = extractContextInfo(msg);
    const quoted = ctx?.quotedMessage;

    if (!quoted) {
        return sock.sendMessage(chat, {
            text: '👁️ *.peek* — reply to a view-once / media message to reveal it.'
        }, { quoted: msg });
    }

    const pseudoMsg = { message: quoted };
    const vo = extractAnyMedia(pseudoMsg);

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
}
