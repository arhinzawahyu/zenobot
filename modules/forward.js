// ─────────────────────────────────────────────
// Zenobyza · modules/forward.js
// .forward <custom text / JID> — forwards text, quoted media (incl. view-once,
// sticker, document, audio) or quoted text to a JID.
// ─────────────────────────────────────────────
import fs from 'fs';
import { getBestUserJid } from '../core/jid-resolver.js';
import { sendWithCta } from '../lib/buttons.js';
import { vaultPath, vaultMediaName, dropFromVault } from '../core/vault.js';
import { findViewOnceMedia } from '../lib/viewonce.js';
import { downloadContentFromMessage } from '@whiskeysockets/baileys';
import { pipeline } from 'stream/promises';

// Accepts a full JID (…@s.whatsapp.net / @g.us / @lid) or a phone number; returns a JID or null.
function resolveJid(raw) {
  const t = String(raw || '').trim();
  if (!t) return null;
  if (/^[^\s@]+@(s\.whatsapp\.net|g\.us|lid)$/.test(t)) return t;
  if (/^[+\d\s()-]+$/.test(t)) {
    const d = t.replace(/\D/g, '');
    if (d.length >= 8 && d.length <= 15) return `${d}@s.whatsapp.net`;
  }
  return null;
}

// Quoted node from ANY message type, not just extendedText.
function extractQuotedMessageNode(msg) {
  return findQuotedContext(msg)?.quotedMessage || null;
}

function findQuotedContext(msg) {
  const m = msg?.message;
  if (!m) return null;
  for (const k of ['extendedTextMessage', 'imageMessage', 'videoMessage', 'audioMessage',
    'documentMessage', 'stickerMessage', 'ptvMessage', 'buttonsMessage', 'templateMessage']) {
    if (m[k]?.contextInfo?.quotedMessage) return m[k].contextInfo;
  }
  if (m.contextInfo?.quotedMessage) return m.contextInfo;
  for (const k of ['ephemeralMessage', 'documentWithCaptionMessage', 'viewOnceMessage',
    'viewOnceMessageV2', 'viewOnceMessageV2Extension']) {
    if (m[k]?.message) {
      const inner = findQuotedContext({ message: m[k].message });
      if (inner) return inner;
    }
  }
  return null;
}

const EXT = { image: 'jpg', video: 'mp4', sticker: 'webp', audio: 'ogg', document: 'bin' };

function pickExt(vo, node) {
  const name = node?.fileName || '';
  const docExt = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  if (vo.type === 'document' && docExt && docExt.length <= 5) return docExt;
  if (vo.type === 'audio') {
    const mime = node?.mimetype || '';
    if (mime.includes('ogg') || node?.ptt) return 'ogg';
    if (mime.includes('wav')) return 'wav';
    return 'mp3';
  }
  return EXT[vo.type] || 'bin';
}

async function downloadTo(vo, filePath) {
  const stream = await downloadContentFromMessage(vo.node, vo.type);
  await pipeline(stream, fs.createWriteStream(filePath));
}

export async function forwardCommand(sock, chat, msg, args) {
  const fullArgs = (args || []).join(' ').trim();

  if (!fullArgs) {
    return sendWithCta(sock, chat, `⏩ *Forward Command*\n\nUsage:\n• \`.forward <JID or Phone>\` (while quoting a message)\n• \`.forward <custom text> <JID or Phone>\`\n\nExamples:\n• \`.forward 6281234567890\`\n• \`.forward Hello 6281234567890@s.whatsapp.net\``, { quoted: msg });
  }

  // Parse arguments: target JID/Phone is usually the last token
  const tokens = fullArgs.split(/\s+/);
  const targetRaw = tokens[tokens.length - 1];
  let customText = tokens.length > 1 ? tokens.slice(0, -1).join(' ') : '';

  let targetJid = resolveJid(targetRaw);

  if (targetJid && targetJid.endsWith('@lid')) {
    const best = await getBestUserJid(targetJid, sock);
    if (best) targetJid = best;
  }

  if (!targetJid) {
    // If last token was not a valid target, maybe whole input is target
    const resolvedWhole = resolveJid(fullArgs);
    if (resolvedWhole) {
      targetJid = resolvedWhole;
      customText = '';
    } else {
      return sendWithCta(sock, chat, `❌ *Invalid Recipient JID / Phone:* \`${targetRaw}\``, { quoted: msg });
    }
  }

  const quotedMsg = extractQuotedMessageNode(msg);
  const statusMsg = await sock.sendMessage(chat, { text: `⏩ *Forwarding message to ${targetJid}…*` }, { quoted: msg });

  let fp = null;
  try {
    if (quotedMsg) {
      // finds view-once / ptv / plain media anywhere in the wrapper stack
      const vo = findViewOnceMedia({ message: quotedMsg });

      if (vo) {
        if (!vo.node.mediaKey || !(vo.node.url || vo.node.directPath)) {
          throw new Error('Media expired — WhatsApp did not include the download keys.');
        }
        const ext = pickExt(vo, vo.node);
        fp = vaultPath(vaultMediaName('fwd', 'forward', Date.now(), ext));
        await downloadTo(vo, fp);

        const caption = customText || vo.node.caption || '';
        const base = { mimetype: vo.node.mimetype };

        if (vo.type === 'image') {
          await sock.sendMessage(targetJid, { image: { url: fp }, caption }, { channelCtx: false });
        } else if (vo.type === 'video') {
          await sock.sendMessage(targetJid, {
            video: { url: fp }, caption,
            ...(vo.ptv ? { ptv: true } : {}),
            ...(vo.node.seconds ? { seconds: vo.node.seconds } : {}),
          }, { channelCtx: false });
        } else if (vo.type === 'audio') {
          await sock.sendMessage(targetJid, {
            audio: { url: fp },
            mimetype: base.mimetype || (ext === 'ogg' ? 'audio/ogg; codecs=opus' : 'audio/mpeg'),
            ptt: vo.node.ptt === true,
          }, { channelCtx: false });
          if (caption) await sock.sendMessage(targetJid, { text: caption }, { channelCtx: false });
        } else if (vo.type === 'sticker') {
          await sock.sendMessage(targetJid, { sticker: { url: fp } }, { channelCtx: false });
          if (caption) await sock.sendMessage(targetJid, { text: caption }, { channelCtx: false });
        } else {
          await sock.sendMessage(targetJid, {
            document: { url: fp },
            mimetype: base.mimetype || 'application/octet-stream',
            fileName: vo.node.fileName || `forward.${ext}`,
            caption,
          }, { channelCtx: false });
        }
      } else {
        const textToForward = customText ||
          quotedMsg.conversation ||
          quotedMsg.extendedTextMessage?.text ||
          '';
        if (!textToForward) throw new Error('Unable to extract content from quoted message.');
        await sock.sendMessage(targetJid, { text: textToForward }, { channelCtx: false });
      }
    } else {
      if (!customText) throw new Error('No text or quoted message provided to forward.');
      await sock.sendMessage(targetJid, { text: customText }, { channelCtx: false });
    }

    await sock.sendMessage(chat, {
      text: `✅ *Message successfully forwarded to ${targetJid}!*`,
      edit: statusMsg.key
    }).catch(() => {});

  } catch (err) {
    console.error('[forwardCommand]', err);
    await sock.sendMessage(chat, {
      text: `❌ *Forward failed:* ${err.message}`,
      edit: statusMsg.key
    }).catch(() => {});
  } finally {
    if (fp) dropFromVault(fp);
  }
}
