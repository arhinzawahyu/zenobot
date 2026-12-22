// ─────────────────────────────────────────────
// Zenobyza · lib/viewonce.js
// Robust, never-throwing view-once parsing.
//  • every known wrapper: viewOnceMessage / V2 / V2Extension / V3 / V3Extension
//  • ptvMessage (round "video note" messages)
//  • empty stubs (media never delivered to a linked device) are detected, not crashed on
//  • best-effort hook for the `view_once_unavailable_fanout` event → synthetic stub message
// ─────────────────────────────────────────────

export const VO_WRAPPERS = [
  'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension',
  'viewOnceMessageV3', 'viewOnceMessageV3Extension'
];
const OTHER_WRAPPERS = [
  'ephemeralMessage', 'documentWithCaptionMessage', 'editedMessage',
  'deviceSentMessage', 'associatedChildMessage'
];
const MEDIA_KEYS = [
  ['imageMessage', 'image'], ['videoMessage', 'video'], ['audioMessage', 'audio'],
  ['ptvMessage', 'video'], ['documentMessage', 'document'], ['stickerMessage', 'sticker']
];
export const VIEW_ONCE_STUB_TEXT = 'view_once_unavailable';

const isObj = (x) => x && typeof x === 'object';

/**
 * Walk every wrapper layer. Returns the first media node, or null (never throws).
 *   { node, type, contentKey, viewOnce, ptv }
 */
export function findViewOnceMedia(input, { onlyViewOnce = false } = {}) {
  try {
    let m = input?.message || input;
    let wasVO = false;
    const seen = new Set();
    for (let depth = 0; depth < 8 && isObj(m) && !seen.has(m); depth++) {
      seen.add(m);
      for (const [key, type] of MEDIA_KEYS) {
        const node = m[key];
        if (!isObj(node)) continue;
        const ptv = key === 'ptvMessage';
        const viewOnce = wasVO || ptv || node.viewOnce === true;
        if (onlyViewOnce && !viewOnce) continue;
        return { node, type, contentKey: key, viewOnce, ptv };
      }
      let next = null;
      for (const k of VO_WRAPPERS) { if (isObj(m[k]?.message)) { next = m[k].message; wasVO = true; break; } }
      if (!next) for (const k of OTHER_WRAPPERS) { if (isObj(m[k]?.message)) { next = m[k].message; break; } }
      if (!next) return null;
      m = next;
    }
  } catch {}
  return null;
}

/**
 * Media for a "sekali lihat" status (status@broadcast).
 * A status can be wrapped in ephemeralMessage + viewOnceMessageV2, carry a plain
 * viewOnceMessage, or flag the media node itself with viewOnce:true. Delegate the
 * unwrapping to findViewOnceMedia, then fall back to key.isViewOnce / a bare
 * wrapper so none of those layouts are missed.
 */
export function findStatusViewOnceMedia(input) {
  const vo = findViewOnceMedia(input, { onlyViewOnce: true });
  if (vo) return vo;
  if (input?.key?.isViewOnce === true || hasViewOnceWrapper(input)) {
    return findViewOnceMedia(input);
  }
  return null;
}

/** true when the message carries a view-once wrapper (even an empty one). */
export function hasViewOnceWrapper(input) {
  try {
    let m = input?.message || input;
    for (let d = 0; d < 8 && isObj(m); d++) {
      // 1. Any wrapper key present → view-once
      if (VO_WRAPPERS.some((k) => m[k] !== undefined && m[k] !== null)) return true;
      // 2. Direct ptvMessage (round video notes are always view-once)
      if (isObj(m.ptvMessage)) return true;
      // 3. Direct media node with viewOnce: true — the CURRENT WhatsApp wire format
      //    (proven by forensic run: 55KB JPEG arrived as { imageMessage: { viewOnce: true } })
      for (const [key] of MEDIA_KEYS) {
        const node = m[key];
        if (isObj(node) && node.viewOnce === true) return true;
      }
      // Continue unwrapping non-VO wrappers
      const next = OTHER_WRAPPERS.map((k) => m[k]?.message).find(isObj);
      if (!next) return false;
      m = next;
    }
  } catch {}
  return false;
}

/** An "empty stub": a view-once whose media never arrived (nothing to download). */
export function isViewOnceStub(msg) {
  try {
    if (!msg) return false;
    const params = msg.messageStubParameters;
    if (Array.isArray(params) && params.some((p) => String(p).includes(VIEW_ONCE_STUB_TEXT))) return true;
    if (msg.key?.isViewOnce === true && !msg.message) return true;
    if (hasViewOnceWrapper(msg)) {
      const media = findViewOnceMedia(msg);
      // wrapper present but no media node, or media node without any way to fetch it
      if (!media) return true;
      const n = media.node;
      if (!n.mediaKey && !n.url && !n.directPath && !n.jpegThumbnail) return true;
    }
  } catch {}
  return false;
}

/**
 * Best-effort: WhatsApp announces "view-once media unavailable" fan-outs as a stanza the stock
 * Baileys build ignores. We listen on the raw websocket, wait a moment for the normal decode path,
 * and if nothing was upserted for that id we emit a stub message so the bot can show a placeholder.
 * Everything here is wrapped — a malformed stanza can never crash the socket.
 */
export function attachViewOnceFanoutHook(sock, { alreadySeen, log = () => {} } = {}) {
  const emitted = new Set();
  const hasMark = (n) => {
    const t = (x) => String(x ?? '');
    if (t(n?.attrs?.type).includes('view_once')) return true;
    const kids = Array.isArray(n?.content) ? n.content : [];
    return kids.some((c) => t(c?.tag).includes('view_once') || t(c?.attrs?.type).includes('view_once'));
  };
  const handle = (node) => {
    try {
      if (!node?.attrs || !hasMark(node)) return;
      const id = node.attrs.id || node.attrs.message_id || `VO${Date.now().toString(36)}`;
      if (emitted.has(id)) return;
      emitted.add(id);
      if (emitted.size > 500) emitted.delete(emitted.values().next().value);
      const from = node.attrs.from || node.attrs.chat || node.attrs.participant;
      if (!from) return;
      setTimeout(() => {
        try {
          if (alreadySeen?.(id)) return;
          const stub = {
            key: { remoteJid: from, id, fromMe: false, participant: node.attrs.participant || undefined, isViewOnce: true },
            messageTimestamp: Number(node.attrs.t) || Math.floor(Date.now() / 1000),
            messageStubType: 0,
            messageStubParameters: [VIEW_ONCE_STUB_TEXT],
            pushName: node.attrs.notify || undefined
          };
          sock.ev.emit('messages.upsert', { messages: [stub], type: 'notify' });
          log(`view-once fan-out stub emitted for ${id}`);
        } catch (e) { log(`stub emit failed: ${e?.message || e}`); }
      }, 1500);
    } catch {}
  };
  for (const ev of ['CB:notification', 'CB:ib', 'CB:message']) {
    try { sock.ws?.on?.(ev, handle); } catch {}
  }
}

// ─────────────────────────────────────────────
// Ask the PRIMARY PHONE to send the withheld view-once again (WhatsApp "placeholder resend" / PDO request).
// This is how the community (e.g. DamzD-V3, WhiskeySockets PR #2334) gets view-once on a normal linked
// device without pretending to be an Android companion. The phone only re-serves view-onces that have not
// been opened yet, and it must be online. The answer arrives as a normal `messages.upsert`.
// Never throws; one request per message id.
// ─────────────────────────────────────────────
const resendAsked = new Set();
export function requestViewOnceResend(sock, key, log = () => {}) {
  try {
    const id = key?.id;
    if (!sock || !id || !key?.remoteJid || resendAsked.has(id)) return Promise.resolve(false);
    resendAsked.add(id);
    if (resendAsked.size > 500) resendAsked.delete(resendAsked.values().next().value);
    const k = { remoteJid: key.remoteJid, id, fromMe: false, ...(key.participant ? { participant: key.participant } : {}) };
    const done = (how) => { log(`placeholder resend requested for ${id} (${how})`); return true; };
    if (typeof sock.requestPlaceholderResend === 'function') {
      return Promise.resolve(sock.requestPlaceholderResend(k)).then(() => done('requestPlaceholderResend'))
        .catch((e) => { log(`resend failed: ${e?.message || e}`); return false; });
    }
    if (typeof sock.sendPeerDataOperationMessage === 'function') {
      return Promise.resolve(sock.sendPeerDataOperationMessage({
        peerDataOperationRequestType: 4, // PLACEHOLDER_MESSAGE_RESEND
        placeholderMessageResendRequest: [{ messageKey: k }]
      })).then(() => done('peerDataOperation')).catch((e) => { log(`resend failed: ${e?.message || e}`); return false; });
    }
    log('this Baileys build has no placeholder-resend API');
  } catch (e) { try { log(`resend error: ${e?.message || e}`); } catch {} }
  return Promise.resolve(false);
}
