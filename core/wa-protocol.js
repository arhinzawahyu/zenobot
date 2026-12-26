// ─────────────────────────────────────────────
// Zenobyza · core/wa-protocol.js
// Small, dependency-light readers for WhatsApp protocol envelopes:
// revoke/edit detection, wrapper unwrapping and plain text extraction.
// Shared by router (dispatch) and modules (ghost, logs) so no feature
// module has to import another feature module.
// ─────────────────────────────────────────────
import { proto } from '@whiskeysockets/baileys';

const TYPE_REVOKE       = proto.Message.ProtocolMessage.Type.REVOKE;
const TYPE_MESSAGE_EDIT = proto.Message.ProtocolMessage.Type.MESSAGE_EDIT;

const WRAPPER_KEYS = [
    'ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2',
    'viewOnceMessageV2Extension', 'viewOnceMessageV3', 'viewOnceMessageV3Extension',
    'documentWithCaptionMessage', 'associatedChildMessage', 'audioStickerMessage',
];

/** `{ pm, host }` — the protocolMessage inside any wrapper, or null. */
export function unwrapProtocol(msg) {
    if (!msg) return { pm: null, host: msg };
    let cur = msg.message;
    const seen = new Set();
    let depth = 0;
    while (cur && typeof cur === 'object' && depth < 6) {
        depth++;
        if (seen.has(cur)) break;
        seen.add(cur);
        if (cur.protocolMessage) return { pm: cur.protocolMessage, host: msg };
        let descended = false;
        for (const key of WRAPPER_KEYS) {
            const node = cur[key];
            if (!node) continue;
            if (node.protocolMessage) return { pm: node.protocolMessage, host: msg };
            if (node.message) { cur = node.message; descended = true; break; }
        }
        if (!descended) break;
    }
    return { pm: null, host: msg };
}

// every poll version, including V6 (end time / hidden voters)
const pollText = (m) => {
    const p = m.pollCreationMessage || m.pollCreationMessageV2 || m.pollCreationMessageV3
        || m.pollCreationMessageV5 || m.pollCreationMessageV6?.message?.pollCreationMessage || m.pollCreationMessageV6;
    return p?.name ? `📊 Poll: ${p.name}\n${(p.options || []).map((o) => `• ${o.optionName}`).join('\n')}` : '';
};

export function bodyText(m) {
    if (!m) return '';
    const poll = pollText(m);
    if (poll) return poll;
    if (m.message && !m.conversation && !m.extendedTextMessage && !m.imageMessage && !m.videoMessage && !m.documentMessage) {
        return bodyText(m.message);
    }
    return (m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption ||
            m.videoMessage?.caption || m.documentMessage?.caption || m.audioMessage?.caption || '').trim();
}

/** 'revoke' | 'edit' | 'secret_edit' | null */
export function classifyMessage(msg) {
    if (!msg?.message) return null;
    const { pm } = unwrapProtocol(msg);
    if (pm) {
        const t = pm.type;
        if (t === TYPE_REVOKE || t === 'REVOKE' || t === 0) return 'revoke';
        if (t === TYPE_MESSAGE_EDIT || t === 'MESSAGE_EDIT' || t === 14) return 'edit';
    }
    if (msg.message?.editedMessage) return 'edit';
    const sem = msg.message?.secretEncryptedMessage;
    if (sem) {
        const t = sem.secretEncType;
        if (t === 2 || t === 'MESSAGE_EDIT') return 'secret_edit';
        if (t === 1 || t === 'EVENT_EDIT') return 'secret_edit';
    }
    return null;
}
