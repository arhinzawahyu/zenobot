// ─────────────────────────────────────────────
// Zenobyza · lib/sound-sticker.js
// Native WhatsApp SOUND STICKERS (one message: animated sticker + its own audio).
//
// Wire format (cross-checked against several working forks / bots):
//   Message.audioStickerMessage (field 134, FutureProofMessage)
//     └─ message: Message
//          └─ stickerMessage (26)  — the WebP sticker, full 512×512
//               └─ field 26 = AudioMessage (Ogg/Opus)   ← "sticker with sound"
//   • sticker uploaded with "WhatsApp Image Keys", audio with "WhatsApp Audio Keys"
//   • both carry a contextInfo (field 17) with media-domain info; the sticker one also has marker 13001
//   • the outer Message carries a messageSecret
// The fields are written as raw protobuf, so this works whether or not the installed Baileys proto
// knows them. Nothing in node_modules is edited. Turn off with WA_SOUND_STICKER=0.
//
// Also: resendSoundSticker() — send a RECEIVED sound sticker back (same media binaries, re-uploaded).
// ─────────────────────────────────────────────
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as BaileysNS from '@whiskeysockets/baileys';
import { markOwn } from './i18n.js';

const B = (n) => BaileysNS[n] ?? BaileysNS.default?.[n];
const RAW = Symbol.for('zenobot.rawProtoFields');
const HKDF = { audio: 'WhatsApp Audio Keys', sticker: 'WhatsApp Image Keys' };

const varint = (n) => { const o = []; n = Number(n); while (n > 127) { o.push((n % 128) | 128); n = Math.floor(n / 128); } o.push(n); return Buffer.from(o); };
const ld = (field, body) => Buffer.concat([varint(field * 8 + 2), varint(body.length), body]);
const sha256 = (b) => crypto.createHash('sha256').update(b).digest();

export const soundStickersEnabled = () => process.env.WA_SOUND_STICKER !== '0' && typeof B('proto')?.Message?.encode === 'function';

/** One-time, permanent wrapper: Message.encode also writes fields stored on message[RAW] (no restore → no race). */
function installRawEncoder(proto) {
  const M = proto.Message;
  if (M.encode[RAW]) return;
  const orig = M.encode;
  const wrapped = function (msg, w) {
    const out = orig.call(this, msg, w);
    if (msg && msg[RAW]) for (const [f, body] of msg[RAW]) out.uint32(f * 8 + 2).bytes(body);
    return out;
  };
  wrapped[RAW] = true;
  M.encode = wrapped;
}

function encryptMedia(plain, kind) {
  const mediaKey = crypto.randomBytes(32);
  const k = Buffer.from(crypto.hkdfSync('sha256', mediaKey, Buffer.alloc(32), HKDF[kind], 112));
  const iv = k.subarray(0, 16);
  const cipher = crypto.createCipheriv('aes-256-cbc', k.subarray(16, 48), iv);
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const mac = crypto.createHmac('sha256', k.subarray(48, 80)).update(iv).update(enc).digest().subarray(0, 10);
  const file = Buffer.concat([enc, mac]);
  return { mediaKey, file, fileSha256: sha256(plain), fileEncSha256: sha256(file), fileLength: plain.length };
}

async function uploadMedia(sock, plain, kind) {
  const e = encryptMedia(plain, kind);
  const tmp = path.join(os.tmpdir(), `zenobot-ss-${kind}-${crypto.randomBytes(6).toString('hex')}.enc`);
  fs.writeFileSync(tmp, e.file);
  try {
    const res = await sock.waUploadToServer(tmp, { fileEncSha256B64: e.fileEncSha256.toString('base64'), mediaType: kind });
    if (!res?.directPath && !res?.mediaUrl) throw new Error(`${kind} upload returned no path`);
    return {
      url: res.mediaUrl || `https://mmg.whatsapp.net${res.directPath}`,
      directPath: res.directPath,
      mediaKey: e.mediaKey, fileSha256: e.fileSha256, fileEncSha256: e.fileEncSha256, fileLength: e.fileLength,
      mediaKeyTimestamp: Math.floor(Date.now() / 1000),
    };
  } finally { try { fs.unlinkSync(tmp); } catch {} }
}

/** The raw protobuf for the whole sound-sticker message (exported for tests). */
export function buildSoundStickerPayload(proto, { audio, sticker, seconds, isAnimated, width = 512, height = 512, thumbnail }) {
  const mediaDomainInfo = (key) => ld(74, Buffer.concat([Buffer.from([0x08, 0x01]), ld(2, key)]));
  const Msg = proto.Message;

  const audioBytes = Buffer.concat([
    Buffer.from(Msg.AudioMessage.encode(Msg.AudioMessage.create({
      url: audio.url, mimetype: 'audio/ogg; codecs=opus', fileSha256: audio.fileSha256, fileEncSha256: audio.fileEncSha256,
      fileLength: audio.fileLength, mediaKey: audio.mediaKey, directPath: audio.directPath,
      mediaKeyTimestamp: audio.mediaKeyTimestamp, ...(seconds ? { seconds: Math.max(1, Math.round(seconds)) } : {}),
    })).finish()),
    ld(17, mediaDomainInfo(audio.mediaKey)),
  ]);

  const stickerBase = Buffer.concat([
    Buffer.from(Msg.StickerMessage.encode(Msg.StickerMessage.create({
      url: sticker.url, fileSha256: sticker.fileSha256, fileEncSha256: sticker.fileEncSha256, mediaKey: sticker.mediaKey,
      mimetype: 'image/webp', height, width, directPath: sticker.directPath, fileLength: sticker.fileLength,
      mediaKeyTimestamp: sticker.mediaKeyTimestamp, isAnimated: !!isAnimated, stickerSentTs: Date.now(),
      ...(thumbnail?.length ? { pngThumbnail: thumbnail } : {}),
    })).finish()),
    ld(17, Buffer.concat([mediaDomainInfo(sticker.mediaKey), ld(82, varint(13001))])),
  ]);

  // FutureProofMessage { message(1) = Message { stickerMessage(26) = sticker + audio(26) } }
  const futureProofBody = ld(1, ld(26, Buffer.concat([stickerBase, ld(26, audioBytes)])));
  const payload = Msg.create({ messageContextInfo: { messageSecret: crypto.randomBytes(32) } });
  payload[RAW] = [[134, futureProofBody]];
  return payload;
}

/**
 * Sends ONE sticker that plays its own sound. Throws when it cannot (the caller falls back).
 * { stickerPath: animated WebP (512×512, full square), audioPath: Ogg/Opus, seconds, isAnimated, thumbnail?: PNG Buffer }
 * No quote / newsletter context is attached: inside the wrapper WhatsApp does not resolve it and the bubble turns empty.
 */
export async function sendSoundSticker(sock, chat, { stickerPath, audioPath, seconds, isAnimated, thumbnail }) {
  const proto = B('proto');
  if (!soundStickersEnabled()) throw new Error('sound stickers are disabled or unsupported here');
  if (typeof sock.waUploadToServer !== 'function' || typeof sock.relayMessage !== 'function') throw new Error('socket cannot upload/relay media');
  installRawEncoder(proto);

  const [audio, sticker] = await Promise.all([
    uploadMedia(sock, fs.readFileSync(audioPath), 'audio'),
    uploadMedia(sock, fs.readFileSync(stickerPath), 'sticker'),
  ]);
  const payload = buildSoundStickerPayload(proto, { audio, sticker, seconds, isAnimated, thumbnail });
  const messageId = B('generateMessageIDV2')(sock.user?.id);
  markOwn(messageId);
  await sock.relayMessage(chat, payload, { messageId });
  return messageId;
}

// ── send a RECEIVED sound sticker back ───────────────────────────────────────────────────────
/** The audioStickerMessage inside a (possibly wrapped) message, or null. */
export function findSoundSticker(m) {
  return m?.audioStickerMessage || m?.ephemeralMessage?.message?.audioStickerMessage
    || m?.viewOnceMessage?.message?.audioStickerMessage || m?.documentWithCaptionMessage?.message?.audioStickerMessage || null;
}

/**
 * Re-sends a sound sticker someone sent: downloads its two binaries (WebP + Opus) and sends them again
 * as a fresh sound sticker. If that fails, the original message object is relayed as it was received.
 */
export async function resendSoundSticker(sock, chat, quotedMessage) {
  const node = findSoundSticker(quotedMessage);
  const st = node?.message?.stickerMessage;
  const au = st?.audioMessage;
  if (!st) throw new Error('that is not a sound sticker');
  const dl = B('downloadContentFromMessage');
  const tmp = (ext) => path.join(os.tmpdir(), `zenobot-rs-${crypto.randomBytes(6).toString('hex')}.${ext}`);
  const files = [];
  const read = async (n, t) => { const chunks = []; for await (const c of await dl(n, t)) chunks.push(c); return Buffer.concat(chunks); };
  try {
    if (!au) throw new Error('the sticker carries no sound');
    const [webp, opus] = await Promise.all([read(st, 'sticker'), read(au, 'audio')]);
    const sp = tmp('webp'); const ap = tmp('ogg'); files.push(sp, ap);
    fs.writeFileSync(sp, webp); fs.writeFileSync(ap, opus);
    return await sendSoundSticker(sock, chat, { stickerPath: sp, audioPath: ap, seconds: Number(au.seconds) || undefined, isAnimated: !!st.isAnimated, thumbnail: st.pngThumbnail?.length ? Buffer.from(st.pngThumbnail) : undefined });
  } catch (e) {
    // last resort: relay the very same message object (same media keys/paths), without quote data
    const proto = B('proto');
    const copy = proto.Message.decode(proto.Message.encode(proto.Message.fromObject({ audioStickerMessage: node })).finish());
    const inner = copy.audioStickerMessage?.message?.stickerMessage;
    if (!inner) throw e;
    for (const n of [inner, inner.audioMessage]) if (n?.contextInfo) for (const k of ['stanzaId', 'participant', 'quotedMessage', 'remoteJid', 'mentionedJid', 'isForwarded', 'forwardingScore']) n.contextInfo[k] = undefined;
    const messageId = B('generateMessageIDV2')(sock.user?.id);
    markOwn(messageId);
    await sock.relayMessage(chat, copy, { messageId });
    return messageId;
  } finally { for (const f of files) { try { fs.unlinkSync(f); } catch {} } }
}
