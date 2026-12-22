// ─────────────────────────────────────────────
// Zenobyza · modules/offin.js
// Menu on/off: ambil status & ambil pesan direct dari orang lain.
// Pesan direct disimpan diam-diam dan baru dikirim ke owner setelah
// pengirimnya menghapus pesan (lihat modules/ghost.js).
// ─────────────────────────────────────────────
import fs from 'fs';
import { isOwner } from '../core/identity.js';
import { sendInteractive, createQuickReply } from '../lib/buttons.js';
import { getPrefix } from '../core/settings.js';
import { inState, statePath } from '../core/paths.js';
import { statusCaptureEnabled, setStatusCapture } from './lurk.js';

const STATE = () => inState('offin.json');

export function readOffin() {
    try {
        const raw = JSON.parse(fs.readFileSync(STATE(), 'utf-8'));
        return { dm: raw?.dm !== false };
    } catch {
        return { dm: true };
    }
}

function writeOffin(o) {
    try {
        statePath();
        fs.writeFileSync(STATE(), JSON.stringify({ dm: o.dm !== false }, null, 2));
    } catch {}
}

/** Ambil pesan direct dari orang lain (dikirim hanya setelah dihapus pengirim). */
export function offinDmEnabled() {
    return readOffin().dm === true;
}

/** Ambil status dari orang lain (memakai flag download milik lurk). */
export function offinStatusEnabled() {
    return statusCaptureEnabled();
}

export async function offinCommand(sock, chat, msg, args) {
    const from = msg.key.participant || msg.key.remoteJid;
    if (!msg.key.fromMe && !isOwner(from)) {
        return sock.sendMessage(chat, { text: '⛔ Owner only.' }, { quoted: msg });
    }

    let a0 = (args?.[0] || '').toLowerCase();
    let a1 = (args?.[1] || '').toLowerCase();
    const p = getPrefix();

    const snapshot = () => ({ status: offinStatusEnabled(), dm: offinDmEnabled() });

    const menu = (note = '') => {
        const st = snapshot();
        const body =
            (note ? `${note}\n\n` : '') +
            `📩 *offin* — menu on/off\n\n` +
            `ambil status        ➜ ${st.status ? 'ON' : 'OFF'}\n` +
            `ambil pesan direct  ➜ ${st.dm ? 'ON' : 'OFF'}\n\n` +
            `_Status dari orang lain dikirim ke chat pribadi owner._\n` +
            `_Pesan direct dari orang lain disimpan diam-diam dan baru dikirim setelah pengirimnya menghapus pesan._`;
        return {
            body,
            footer: 'Provided by Zenobyza — pilih opsi di bawah',
            buttons: [
                createQuickReply(st.status ? 'Status OFF' : 'Status ON', `${p}offin status ${st.status ? 'off' : 'on'}`),
                createQuickReply(st.dm ? 'DM OFF' : 'DM ON', `${p}offin dm ${st.dm ? 'off' : 'on'}`),
            ],
        };
    };

    if (!a0) {
        return sendInteractive(sock, chat, menu(), { quoted: msg });
    }

    if (a0 === 'on' || a0 === 'off') {
        const want = a0 === 'on';
        setStatusCapture(want);
        writeOffin({ dm: want });
        return sendInteractive(sock, chat, menu(`✅ offin ➜ *${want ? 'ON' : 'OFF'}*`), { quoted: msg });
    }

    if (a0 === 'toggle1') {
        a0 = 'status';
        a1 = offinStatusEnabled() ? 'off' : 'on';
    } else if (a0 === 'toggle2') {
        a0 = 'dm';
        a1 = offinDmEnabled() ? 'off' : 'on';
    }

    if (a0 === 'status') {
        if (a1 !== 'on' && a1 !== 'off') {
            return sock.sendMessage(chat, { text: `📩 use _${p}offin status on_ or _${p}offin status off_` }, { quoted: msg });
        }
        const want = a1 === 'on';
        setStatusCapture(want);
        return sendInteractive(sock, chat, menu(`✅ ambil status ➜ *${want ? 'ON' : 'OFF'}*`), { quoted: msg });
    }

    if (a0 === 'dm') {
        if (a1 !== 'on' && a1 !== 'off') {
            return sock.sendMessage(chat, { text: `📩 use _${p}offin dm on_ or _${p}offin dm off_` }, { quoted: msg });
        }
        const want = a1 === 'on';
        writeOffin({ dm: want });
        return sendInteractive(sock, chat, menu(`✅ ambil pesan direct ➜ *${want ? 'ON' : 'OFF'}*`), { quoted: msg });
    }

    return sock.sendMessage(chat, { text: `📩 unknown option. use _${p}offin_` }, { quoted: msg });
}
