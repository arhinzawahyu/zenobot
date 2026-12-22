// ─────────────────────────────────────────────
//  Zenobyza · lib/i18n-commands.js — type commands in your own language
//  English commands ALWAYS keep working. Local names are created once, saved in
//  state/i18n/<lang>.commands.json and never changed (you may edit that file).
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'state', 'i18n');

// option words for settings commands (stored with a leading @)
const OPTIONS = ['on', 'off', 'list', 'reset', 'add', 'remove', 'delete', 'set', 'show', 'all', 'status', 'text', 'poll', 'buttons', 'public', 'private', 'commands'];
const SETTINGS = /^(lang|mode|replymode|anti\w+|ghost|welcome|goodbye|areact|pmblocker|filter|dnd|rejectcalls|presence|lurk|peek|statusalert|noaction|chatbot|imenu|prefix|cpulimit|ramlimit|warn|stalk|watch|pps|disappearing|privacy)$/;

// joined command names read badly in a translator, so give it the words
const WORDS = { lang: 'language', tagall: 'tag everyone', hidetag: 'hidden tag', antidelete: 'anti delete', antiword: 'anti word', replymode: 'reply mode', setpp: 'set profile picture', getpp: 'get profile picture', setabout: 'set about', kickall: 'remove everyone', clearchat: 'clear chat', tovid: 'to video', toimg: 'to image', rejectcalls: 'reject calls', chatstats: 'chat statistics', blocklist: 'block list' };

// checked by hand, so the most used names are natural
const SEEDS = {
  ur: { help: 'مدد', menu: 'مینو', lang: 'زبان', ping: 'پنگ', sticker: 'اسٹیکر', video: 'ویڈیو', play: 'چلاؤ', weather: 'موسم', owner: 'مالک', '@on': 'چالو', '@off': 'بند', '@list': 'فہرست', '@reset': 'ری_سیٹ' },
  hi: { help: 'मदद', menu: 'मेनू', lang: 'भाषा', ping: 'पिंग', sticker: 'स्टिकर', video: 'वीडियो', play: 'चलाओ', weather: 'मौसम', owner: 'मालिक', '@on': 'चालू', '@off': 'बंद', '@list': 'सूची', '@reset': 'रीसेट' },
  ar: { help: 'مساعدة', menu: 'القائمة', lang: 'لغة', sticker: 'ملصق', video: 'فيديو', play: 'تشغيل', weather: 'الطقس', owner: 'المالك', '@on': 'تشغيل_الوضع', '@off': 'إيقاف', '@list': 'قائمة', '@reset': 'إعادة' },
  es: { help: 'ayuda', menu: 'menú', lang: 'idioma', sticker: 'pegatina', video: 'vídeo', play: 'reproducir', weather: 'clima', owner: 'dueño', '@on': 'activar', '@off': 'desactivar', '@list': 'lista', '@reset': 'restablecer' },
};

// same word typed on different keyboards must match
const key = (s) => String(s).normalize('NFKC').toLowerCase()
  .replace(/[\u064B-\u065F\u0670\u200C\u200D\u200E\u200F]/g, '')
  .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
  .replace(/[\s_\-.'’]+/g, '');
const tidy = (s) => String(s || '').trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '').trim().replace(/[\s-]+/g, '_').slice(0, 30);

const tables = new Map();    // lang → { names: {english: local}, reverse: Map(local → english) }
const running = new Map();
const retryAt = new Map();

async function commandNames() {
  const names = new Set(['lang']);
  try {
    // read the menu file as text: the list stays in step with .help without loading anything
    const menu = fs.readFileSync(path.join(DIR, '..', '..', 'modules', 'help.js'), 'utf8');
    for (const m of menu.matchAll(/\bc\(\s*['"`]\.([a-z0-9]+)/g)) names.add(m[1]);
  } catch (e) { console.warn('[i18n] command list:', e.message); }
  return [...names];
}

function index(names) {
  const reverse = new Map();
  for (const [english, local] of Object.entries(names)) if (!reverse.has(key(local))) reverse.set(key(local), english);
  return { names, reverse };
}

async function build(lang, translator) {
  const file = path.join(DIR, `${lang}.commands.json`);
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const english = await commandNames();
  const names = { ...SEEDS[lang], ...saved };
  const used = new Set([...english, ...Object.values(names)].map(key));
  const todo = [...english, ...OPTIONS.map((o) => `@${o}`)].filter((n) => !names[n]);

  let complete = true;
  try {
    for (let i = 0; i < todo.length; i += 60) {
      const part = todo.slice(i, i + 60);
      const out = (await translator(part.map((n) => WORDS[n] || n.replace(/^@/, '')).join('\n'), lang)).split('\n');
      if (out.length !== part.length) { complete = false; continue; }
      part.forEach((n, j) => {
        const local = tidy(out[j]);
        // unchanged or already taken → that command simply stays English
        const taken = !local || used.has(key(local));
        names[n] = taken ? n.replace(/^@/, '') : local;
        used.add(key(names[n]));
      });
    }
  } catch (e) {
    complete = false;
    console.warn('[i18n] local command names not ready:', e.message);
  }
  try {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(names, null, 1));
  } catch (e) { console.warn('[i18n] save:', e.message); }
  tables.set(lang, index(names));
  if (!complete) retryAt.set(lang, Date.now() + 60_000); else retryAt.delete(lang);
}

export async function ensureCommands(lang, translator) {
  if (lang === 'en') return;
  if (tables.has(lang) && !(retryAt.get(lang) < Date.now())) return;
  if (!running.has(lang)) running.set(lang, build(lang, translator).catch((e) => console.warn('[i18n]', e.message)).finally(() => running.delete(lang)));
  // a retry runs in the background, so commands never wait on an unreachable translator
  if (!tables.has(lang)) await running.get(lang);
}

export const commandTable = (lang) => tables.get(lang)?.names || {};
export const englishCommand = (lang, word) => tables.get(lang)?.reverse.get(key(word)) || null;

/** ".مدد" → "help", ".زبان فہرست" → "lang list". Input without the prefix. Unknown text is returned unchanged. */
export function toEnglishInput(lang, input) {
  const table = tables.get(lang);
  if (!table) return input;
  const text = input.trimStart();
  const parts = text.split(/(\s+)/);                 // words and the gaps between them
  let verb = null; let used = 0;
  for (let words = 3; words > 0 && !verb; words--) { // names typed with spaces: longest first
    const slice = parts.slice(0, words * 2 - 1);
    if (slice.length !== words * 2 - 1 || /\n/.test(slice.join(''))) continue;
    const found = table.reverse.get(key(slice.join('')));
    if (found && !found.startsWith('@')) { verb = found; used = slice.length; }
  }
  if (!verb) { verb = parts[0].toLowerCase(); used = 1; }
  const tail = parts.slice(used);
  if (SETTINGS.test(verb)) {
    for (const i of [1, 3]) {                        // first two option words only
      const option = tail[i] && table.reverse.get(key(tail[i]));
      if (!option?.startsWith('@')) break;
      tail[i] = option.slice(1);
    }
  }
  return verb + tail.join('');
}

/** Shows ".help" as ".مدد" inside translated messages. */
export function localizeCommands(lang, text, prefix) {
  const names = tables.get(lang)?.names;
  if (!names) return text;
  const p = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}/:.])${p}([a-z0-9]+)`, 'gu'), (m, name) => (names[name] ? prefix + names[name] : m));
}
