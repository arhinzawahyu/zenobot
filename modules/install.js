// ─────────────────────────────────────────────
// Zenobyza · modules/install.js
// .install [name] · .uninstall <name> — add or remove optional feature packages (see lib/optional-pkgs.js)
// ─────────────────────────────────────────────
import {
  OPTIONAL, isInstalled, isBusy, installFeature, uninstallFeature,
} from '../lib/optional-pkgs.js';
import { getPrefix } from '../core/settings.js';

const ALIAS = {
  powerpoint: 'ppt', slides: 'ppt', pptx: 'ppt',
  movies: 'movie', series: 'movie', film: 'movie',
  readtext: 'ocr', tesseract: 'ocr',
  qr: 'barcode', bwip: 'barcode',
  ephoto: 'textfx', textmaker: 'textfx', mumaker: 'textfx', logo: 'textfx',
};
const keyOf = (s) => { const k = String(s || '').toLowerCase().replace(/^[.!/]/, ''); return ALIAS[k] || k; };
const mb = (n) => `${Math.round(n / 1048576)} MB`;
const P = () => { try { return getPrefix() || '.'; } catch { return '.'; } };

function listText() {
  const p = P();
  const lines = Object.entries(OPTIONAL).map(([k, f]) =>
    `${isInstalled(k) ? '✅' : '⬜'} *${k}* — ${f.title}\n     ${f.commands.join(', ')} · about ${f.ramMb} MB of RAM while it runs`);
  return `📦 *Optional features*\n_Not installed by default, to keep the bot light._\n\n${lines.join('\n\n')}\n\n` +
    `Add: \`${p}install <name>\`\nRemove: \`${p}uninstall <name>\`\n\n_Bot memory right now: ${mb(process.memoryUsage().rss)}_`;
}

export async function installCommand(sock, chat, msg, args = []) {
  const say = (text) => sock.sendMessage(chat, { text }, { quoted: msg }).catch(() => null);
  const wanted = [...new Set(args.map(keyOf).filter(Boolean))];
  if (!wanted.length) return say(listText());

  const bad = wanted.filter((k) => !OPTIONAL[k]);
  if (bad.length) return say(`❌ Unknown feature: ${bad.map((b) => `*${b}*`).join(', ')}\n\n${listText()}`);
  if (isBusy()) return say('⏳ Another install is already running — wait for it to finish.');

  for (const key of wanted) {
    const f = OPTIONAL[key];
    if (isInstalled(key)) { await say(`✅ *${f.title}* is already installed.`); continue; }
    await say(`⏳ Installing *${f.title}*…\n_Needs about 150 MB of free memory for a minute or two. Please wait._`);
    try {
      await installFeature(key);
      await say(`✅ *${f.title}* installed.\nUse: ${f.commands.join(', ')}\nIt uses about ${f.ramMb} MB of RAM while it runs. Remove it any time with \`${P()}uninstall ${key}\`.`);
    } catch (e) {
      await say(`❌ Could not install *${f.title}*: ${String(e?.message || e).slice(0, 300)}\n_Check the server has internet access and enough free memory, then try again._`);
    }
  }
}

export async function uninstallCommand(sock, chat, msg, args = []) {
  const say = (text) => sock.sendMessage(chat, { text }, { quoted: msg }).catch(() => null);
  const key = keyOf(args[0]);
  if (!key) return say(`Usage: \`${P()}uninstall <name>\`\n\n${listText()}`);
  const f = OPTIONAL[key];
  if (!f) return say(`❌ Unknown feature: *${key}*\n\n${listText()}`);
  if (!isInstalled(key)) return say(`⬜ *${f.title}* is not installed.`);
  if (isBusy()) return say('⏳ Another install is already running — wait for it to finish.');
  try {
    await uninstallFeature(key);
    await say(`🗑️ *${f.title}* removed.\n_If it was used since the last start, restart the bot (\`${P()}restart\`) to give its memory back._`);
  } catch (e) {
    await say(`❌ Could not remove *${f.title}*: ${String(e?.message || e).slice(0, 300)}`);
  }
}
