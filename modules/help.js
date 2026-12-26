// Mini menu (.menu/.help): autoview status, runtime, prefix, WIB clock, .sticker usage.
import { getPrefixes } from '../core/settings.js';
import { CONFIG } from '../config.js';
import { uptimeText } from '../lib/sysinfo.js';
import { autoViewEnabled } from '../lib/capture.js';

// Tiny registry so .commandcount keeps working (the full menu list was removed).
export const REGISTRY = [
  {
    id: 'core',
    title: 'CORE',
    commands: [
      { cmd: '.menu' },
      { cmd: '.sticker <bawah>|<atas>' },
    ],
  },
];

const SMALL_CAPS = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ',
  j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ꞯ', r: 'ʀ',
  s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ'
};

function toSmallCaps(str) {
  return str.toLowerCase().split('').map((ch) => SMALL_CAPS[ch] || ch).join('');
}

function clockParts() {
  const tz = CONFIG?.timezone || 'Asia/Jakarta';
  const now = new Date();
  const f = (opts) => {
    try { return new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...opts }).format(now); }
    catch { return new Intl.DateTimeFormat('en-GB', opts).format(now); }
  };
  return { time: f({ hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) };
}

export async function helpCommand(sock, chat, msg) {
  try {
    const from = msg.key.participant || msg.key.remoteJid;
    const senderJid = String(msg.key.fromMe ? (sock.user?.id || from) : from).replace(/:\d+(?=@)/, '');
    const who = senderJid.split('@')[0] || 'user';
    const { time } = clockParts();

    const box = [
      '      〘 ᴢᴇɴᴏʙʏᴢᴀ 〙',
      '┌─────────────────┈⚝',
      `│ ${toSmallCaps('user')} · @${who}`,
      `│ ${toSmallCaps('autoview')} · ${autoViewEnabled() ? 'ON' : 'OFF'}`,
      `│ ${toSmallCaps('runtime')} · ${uptimeText()}`,
      `│ ${toSmallCaps('prefix')} · ${getPrefixes().join(' / ')}`,
      `│ ${toSmallCaps('wib')} · ${time}`,
      '└─────────────────┈⚝',
      '┌─────────────────┈⚝',
      '│ · .sticker — kirim/reply foto/video (dengan/tanpa caption) → stiker',
      '│ · .sticker teks bawah|teks atas → stiker meme',
      '└─────────────────┈⚝',
    ].join('\n');

    return await sock.sendMessage(chat, { text: box, mentions: [senderJid] }, { quoted: msg });
  } catch (e) {
    try {
      await sock.sendMessage(chat, { text: `⚠️ menu failed: ${e.message}` }, { quoted: msg });
    } catch {}
  }
}
