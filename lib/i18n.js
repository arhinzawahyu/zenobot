// ─────────────────────────────────────────────
//  Zenobyza · lib/i18n.js — multi-language replies
//  English = no work at all. Other languages: each new line is translated once
//  (Google, then MyMemory as fallback) and cached on disk. Zero dependencies.
//  Any failure sends the original English, so the bot never breaks.
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSetting, setSetting, getPrefix } from '../core/settings.js';
import { ensureCommands, commandTable, englishCommand, toEnglishInput, localizeCommands } from './i18n-commands.js';

const LIST = 'en:English,ur:Urdu,hi:Hindi,ar:Arabic,fa:Persian,ps:Pashto,sd:Sindhi,pa:Punjabi,bn:Bengali,ne:Nepali,si:Sinhala,ta:Tamil,te:Telugu,ml:Malayalam,kn:Kannada,mr:Marathi,gu:Gujarati,or:Odia,as:Assamese,sa:Sanskrit,dv:Dhivehi,ks:Kashmiri,' +
  'es:Spanish,fr:French,de:German,it:Italian,pt:Portuguese,ru:Russian,nl:Dutch,pl:Polish,uk:Ukrainian,be:Belarusian,cs:Czech,sk:Slovak,sl:Slovenian,hr:Croatian,sr:Serbian,bs:Bosnian,mk:Macedonian,bg:Bulgarian,ro:Romanian,hu:Hungarian,el:Greek,sq:Albanian,lt:Lithuanian,lv:Latvian,et:Estonian,fi:Finnish,sv:Swedish,no:Norwegian,da:Danish,is:Icelandic,ga:Irish,cy:Welsh,gd:Scottish Gaelic,mt:Maltese,lb:Luxembourgish,ca:Catalan,gl:Galician,eu:Basque,co:Corsican,fy:Frisian,br:Breton,oc:Occitan,la:Latin,eo:Esperanto,yi:Yiddish,he:Hebrew,' +
  'tr:Turkish,az:Azerbaijani,kk:Kazakh,ky:Kyrgyz,uz:Uzbek,tg:Tajik,tk:Turkmen,tt:Tatar,ba:Bashkir,ug:Uyghur,mn:Mongolian,ku:Kurdish,ckb:Sorani,hy:Armenian,ka:Georgian,' +
  'zh-CN:Chinese,zh-TW:Chinese Traditional,ja:Japanese,ko:Korean,vi:Vietnamese,th:Thai,lo:Lao,km:Khmer,my:Burmese,id:Indonesian,ms:Malay,tl:Filipino,jv:Javanese,su:Sundanese,ceb:Cebuano,bo:Tibetan,dz:Dzongkha,' +
  'sw:Swahili,am:Amharic,ti:Tigrinya,om:Oromo,so:Somali,ha:Hausa,yo:Yoruba,ig:Igbo,zu:Zulu,xh:Xhosa,st:Sesotho,tn:Tswana,sn:Shona,ny:Chichewa,rw:Kinyarwanda,rn:Kirundi,lg:Luganda,ln:Lingala,wo:Wolof,ff:Fula,ak:Twi,ee:Ewe,bm:Bambara,mg:Malagasy,af:Afrikaans,' +
  'ht:Haitian Creole,haw:Hawaiian,sm:Samoan,to:Tongan,mi:Maori,fj:Fijian,ty:Tahitian,qu:Quechua,gn:Guarani,ay:Aymara';

export const LANGUAGES = new Map(LIST.split(',').map((p) => p.split(':')));

const NATIVE = { 'اردو': 'ur', 'हिन्दी': 'hi', 'हिंदी': 'hi', 'العربية': 'ar', 'عربي': 'ar', 'فارسی': 'fa', 'پښتو': 'ps', 'سنڌي': 'sd', 'ਪੰਜਾਬੀ': 'pa', 'বাংলা': 'bn', 'español': 'es', 'français': 'fr', 'deutsch': 'de', 'português': 'pt', 'русский': 'ru', 'türkçe': 'tr', '中文': 'zh-CN', '日本語': 'ja', '한국어': 'ko', 'mandarin': 'zh-CN', 'farsi': 'fa', 'bangla': 'bn', 'tagalog': 'tl', 'pashtu': 'ps' };

export function resolveLang(input) {
  const q = String(input || '').trim().toLowerCase();
  if (!q) return null;
  if (NATIVE[q]) return NATIVE[q];
  for (const [code, name] of LANGUAGES) if (code.toLowerCase() === q || name.toLowerCase() === q) return code;
  return null;
}

/** .lang command > .env BOT_LANGUAGE > index.js BOT_LANGUAGE > English */
export function getLang() {
  try {
    return resolveLang(getSetting('language'))
      || resolveLang(process.env.BOT_LANGUAGE)
      || resolveLang(process.env.BOT_LANGUAGE_DEFAULT)
      || 'en';
  } catch { return 'en'; }
}
export function setLang(code) { setSetting('language', code || ''); }

// ── never translate what people typed ────────────────────────────────────────
// (deleted/edited message recovery, saved filters, welcome texts, forwards …)
const userLines = new Set();
const ownIds = new Set();
const cap = (set, max) => { while (set.size > max) set.delete(set.values().next().value); };

export function markOwn(id) { if (id) { ownIds.add(id); cap(ownIds, 500); } }

export function noteIncoming(msg) {
  try {
    if (getLang() === 'en' || ownIds.has(msg?.key?.id)) return;
    let m = msg?.message;
    m = m?.ephemeralMessage?.message || m?.viewOnceMessage?.message || m;
    const text = m?.conversation || m?.extendedTextMessage?.text || m?.imageMessage?.caption || m?.videoMessage?.caption || '';
    for (const line of String(text).split('\n')) {
      const core = split(line).core;
      if (core) userLines.add(core);
    }
    cap(userLines, 2000);
  } catch {}
}

// Commands whose answer is content (lyrics, AI, scripture, articles) — sent as is.
const RAW = /^(lyrics|gemini|gpt|claude|grok|deepseek|kimi|esmai|quran|sora|para|muslim|bukhari|hadith|quransearch|qs|hadeessearch|hs|islamsearch|is|news|hackernews|hn|wiki|wikipedia|ocr|readtext|fetch|unroll|forward|fancy|vv|viewonce|peek|getvar|readmail|urban|slang|gali)$/;

function isRawReply(quoted) {
  const m = quoted?.message;
  const t = m?.conversation || m?.extendedTextMessage?.text || '';
  const p = getPrefix();
  if (!t.startsWith(p)) return false;
  const word = t.slice(p.length).split(/\s+/)[0].toLowerCase();
  return RAW.test(englishCommand(getLang(), word) || word);
}

// ── line handling ────────────────────────────────────────────────────────────
const SMALL = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ';
const plain = (s) => s.replace(/[ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ]/g, (c) => String.fromCharCode(97 + SMALL.indexOf(c)));

// decoration (box lines, bullets, emoji, "1.", *bold*) stays outside the translation
function split(line) {
  const head = line.match(/^(?:[^\p{L}\p{N}`@.!#/$<[(]|\d{1,3}[.)]\s)*/u)[0];
  const rest = line.slice(head.length);
  const tail = rest.match(/[*_~\s|┈⚝】]*$/u)[0];
  return { head, core: rest.slice(0, rest.length - tail.length), tail };
}

// ── FIXED WORDS: always stay in English. Add your own names to this list. ─────
const FIXED = [
  'Zenobyza', 'Zenobyza', 'WhatsApp', 'YouTube', 'Instagram', 'TikTok', 'Facebook', 'Telegram', 'Spotify', 'Google', 'GitHub', 'Gemini', 'MediaFire', 'Pinterest', 'Twitter',
  'Anti-Delete', 'AntiDelete', 'Anti-Edit', 'Anti-Link', 'Anti-Call', 'View-Once', 'View Once', 'Ghost Mode', 'NoAction', 'Session ID', 'Pairing Code',
];
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Everything that is a command, value or changing data is taken out before translating,
// so "Uptime: 5m" and "Uptime: 9m" share ONE saved translation.
function protect(core) {
  const kept = [];
  const source = [
    '```[^`]*```', '`[^`]*`', 'https?://\\S+', 'wa\\.me/\\S+', '@\\S+', '<[^>\\n]*>',
    `(?<![\\p{L}\\p{N}])${escapeRe(getPrefix())}[a-z0-9]+`,
    '\\*(?:on|off|text|poll|list|buttons|public|private|reset)\\*',        // settings values
    '(?<![\\p{L}])(?:ON|OFF)(?![\\p{L}])',
    `(?<![\\p{L}])(?:${FIXED.map(escapeRe).join('|')})(?![\\p{L}])`,
    '\\+?\\d+(?:[.,:/-]\\d+)*',                                           // numbers, times, dates
  ].join('|');
  const masked = plain(core).replace(new RegExp(source, 'gu'), (m) => `[[${kept.push(m) - 1}]]`);
  return { masked, kept };
}
const PLACE = /\[\s*\[\s*(\d+)\s*\]\s*\]/g;
// a translation is accepted only if every protected item came back exactly once
function valid(out, count) {
  const found = [...out.matchAll(PLACE)].map((m) => Number(m[1])).sort((a, b) => a - b);
  return found.length === count && found.every((n, i) => n === i);
}
const restore = (out, kept) => out.replace(PLACE, (m, i) => kept[i] ?? m);

// ── permanent translation memory: state/i18n/<lang>.json ─────────────────────
// { "English": "translation" } — once saved it is never changed. You may edit it by hand
// (restart the bot afterwards).
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'state', 'i18n');
const stores = new Map();
const dirty = new Set();
let timer = null;

function save() {
  clearTimeout(timer); timer = null;
  for (const lang of dirty) {
    try {
      fs.mkdirSync(DIR, { recursive: true });
      const file = path.join(DIR, `${lang}.json`);
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(stores.get(lang)), null, 1));
      fs.renameSync(`${file}.tmp`, file);          // never leaves a half-written file
      dirty.delete(lang);
    } catch (e) { console.warn('[i18n] save:', e.message); }
  }
}
process.on('exit', save);

function cacheFor(lang) {
  let store = stores.get(lang);
  if (store) return store;
  const file = path.join(DIR, `${lang}.json`);
  try { store = new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))); }
  catch (e) {
    if (e.code !== 'ENOENT') {                     // damaged file: keep a copy, start again
      console.warn(`[i18n] ${lang}.json is not valid, kept as ${lang}.json.bad`);
      try { fs.renameSync(file, `${file}.bad`); } catch {}
    }
    store = new Map();
  }
  stores.set(lang, store);
  return store;
}

/** A translated option typed by a user → its English original (so menus keep working). */
export function toEnglish(text) {
  const lang = getLang();
  if (lang === 'en') return null;
  const n = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  const want = n(text);
  if (!want) return null;
  for (const [english, translated] of cacheFor(lang)) {
    if (!english.includes('[[') && n(translated) === want) return english;
  }
  return null;
}

// ── provider: Google only (two addresses), so the wording style never mixes ───
const HOSTS = ['https://translate.googleapis.com', 'https://translate.google.com'];
async function google(text, lang) {
  let last;
  for (const host of HOSTS) {
    try {
      const res = await fetch(`${host}/translate_a/single?client=gtx&sl=en&dt=t&tl=${lang}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ q: text }),
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return data[0].map((p) => p[0] || '').join('');
    } catch (e) { last = e; }
  }
  throw last;
}

let pausedUntil = 0;

async function fetchMissing(items, lang) {
  if (Date.now() < pausedUntil) return;
  const store = cacheFor(lang);
  const remember = (it, out) => {
    const t = out?.trim();
    if (!t || !valid(t, it.kept.length)) return false;
    if (!store.has(it.masked)) { store.set(it.masked, t); dirty.add(lang); }   // first one wins, forever
    return true;
  };
  const batches = [[]]; let size = 0;
  for (const it of items) {
    if (size + it.masked.length > 3000 && batches.at(-1).length) { batches.push([]); size = 0; }
    batches.at(-1).push(it); size += it.masked.length + 1;
  }
  try {
    for (const batch of batches) {
      let out = (await google(batch.map((b) => b.masked).join('\n'), lang)).split('\n');
      if (out.length !== batch.length) out = [];
      for (let i = 0; i < batch.length; i++) {
        if (!remember(batch[i], out[i])) remember(batch[i], await google(batch[i].masked, lang));
      }
    }
  } catch (e) {
    pausedUntil = Date.now() + 60_000;
    console.warn('[i18n] translator unreachable, replying in English:', e.message);
  }
  if (dirty.size && !timer) { timer = setTimeout(save, 2000); timer.unref?.(); }
}

// A message is either fully translated or left fully in English — never half and half.
async function translateMany(texts, lang) {
  await ensureCommands(lang, google);
  const store = cacheFor(lang);
  let inCode = false;
  const missing = new Map();
  const parsed = texts.map((text) => String(text).split('\n').map((line) => {
    const fence = (line.match(/```/g) || []).length;
    const skip = inCode || fence > 0;
    if (fence % 2) inCode = !inCode;
    const p = split(line);
    if (skip || !/\p{L}{2}/u.test(plain(p.core))) return { line };
    const m = protect(p.core);
    if (!/\p{L}{2}/u.test(m.masked.replace(PLACE, ''))) return { line };
    if (!store.has(m.masked)) {
      if (userLines.has(p.core)) return { line };
      missing.set(m.masked, m);
    }
    return { line, ...p, ...m };
  }));
  if (missing.size) await fetchMissing([...missing.values()], lang);
  if (parsed.some((lines) => lines.some((l) => l.masked && !store.has(l.masked)))) return texts;
  const prefix = getPrefix();
  return parsed.map((lines) => localizeCommands(lang, lines.map((l) => (l.masked ? l.head + restore(store.get(l.masked), l.kept) + l.tail : l.line)).join('\n'), prefix));
}

/** Turns a command typed in the chosen language into the English one (input without prefix). */
export async function commandInput(input) {
  try {
    const lang = getLang();
    if (lang === 'en') return input;
    await ensureCommands(lang, google);
    return toEnglishInput(lang, input);
  } catch { return input; }
}

/** { englishName: localName } for the chosen language. */
export async function localCommands() {
  const lang = getLang();
  await ensureCommands(lang, google);
  return commandTable(lang);
}

export async function translate(text, lang = getLang()) {
  if (lang === 'en' || !text) return text;
  try { return (await translateMany([text], lang))[0]; } catch { return text; }
}

// every visible string of a message / button spec, as [object, key]
function slots(obj, out, limits = {}) {
  for (const k of ['text', 'caption', 'footer', 'title', 'header', 'subtitle', 'body', 'buttonText', 'description', 'display_text', 'highlight_label']) {
    if (typeof obj?.[k] === 'string' && obj[k]) out.push([obj, k, limits[k]]);
  }
}

/** Returns a translated COPY of an outgoing message; the original is never changed. */
export async function translateContent(content, quoted) {
  const lang = getLang();
  if (lang === 'en' || !content || typeof content !== 'object') return content;
  try {
    if (content.forward || content.poll || isRawReply(quoted)) return content;
    const copy = { ...content };
    const found = [];
    slots(copy, found);
    const json = [];
    if (Array.isArray(copy.buttons)) {
      copy.buttons = copy.buttons.map((b) => {
        if (!b?.buttonParamsJson) return b;
        const params = JSON.parse(b.buttonParamsJson);
        slots(params, found, { title: 20, display_text: 25 });
        for (const s of params.sections || []) {
          slots(s, found, { title: 24 });
          for (const r of s.rows || []) {
            const menuRow = String(r.id).startsWith('help ');   // its description is a list of command names
            slots(r, found, { title: 24, description: 72, highlight_label: 20 });
            if (menuRow && r.description) found.splice(found.findIndex(([o, k]) => o === r && k === 'description'), 1);
          }
        }
        const next = { ...b };
        json.push([next, params]);
        return next;
      });
    }
    const done = await translateMany(found.map(([o, k]) => o[k]), lang);
    found.forEach(([o, k, max], i) => {
      // WhatsApp limits list/button labels, so long translations are clipped
      o[k] = max && done[i].length > max ? `${done[i].slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')}…` : done[i];
    });
    for (const [b, params] of json) b.buttonParamsJson = JSON.stringify(params);
    return copy;
  } catch (e) {
    try { console.warn('[i18n]', e?.message || e); } catch {}
    return content;
  }
}
