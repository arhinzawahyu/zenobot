// ─────────────────────────────────────────────
// ZenoBot · lib/bot-manual.js
// The bot's own manual for the AI assistant: every command's details + the docs/ folder, searchable.
// Only the few entries that match a question go into the prompt (small, fast, cheap) — plus the full
// list of command names so the AI never invents a command.
// ─────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const SKIP_DOCS = new Set(['zenobot-vs-other-whatsapp-bots.md', 'contributing.md', 'support.md', 'README.md']);

const STOP = new Set(('the and for you your with that this from have has can how what when where which who why does not are was were will would '
  + 'please plz kya kaise hai hain ka ki ke ko se mein main hum aap tum mujhe bata batao batana kar kro karo karna chahiye '
  + 'bot command commands use using work works way make want need get give show tell about into onto also just very more some any').split(/\s+/));

const stem = (w) => (w.length > 5 && w.endsWith('ing') ? w.slice(0, -3) : w.length > 4 && w.endsWith('es') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
export const tokens = (text) => [...new Set((String(text || '').toLowerCase().match(/[a-z0-9+#]{2,}/g) || []).filter((w) => !STOP.has(w)).map(stem))];

/** details: { name: { title, description, usage[], notes? } }  docs: [{ file, text }] */
export function buildIndex({ details = {}, docs = [] } = {}) {
  const byObj = new Map();
  for (const [name, d] of Object.entries(details)) {
    if (!d || typeof d !== 'object') continue;
    if (!byObj.has(d)) byObj.set(d, { d, names: [] });
    byObj.get(d).names.push(name);
  }
  const cmds = [...byObj.values()].map(({ d, names }) => ({
    names,
    title: String(d.title || ''),
    text: `${d.title || names[0]} — ${d.description || ''}${d.usage?.length ? `\nUsage: ${d.usage.join('  |  ')}` : ''}${d.notes ? `\nNote: ${d.notes}` : ''}`,
    nameSet: new Set(names.map((n) => n.toLowerCase())),
    titleTok: new Set(tokens(d.title)),
    bodyTok: new Set(tokens(`${d.description || ''} ${(d.usage || []).join(' ')} ${d.notes || ''}`)),
  }));

  const chunks = [];
  for (const { file, text } of docs) {
    const parts = String(text).split(/\n(?=#{1,3} )/);
    for (const part of parts) {
      const body = part.trim();
      if (body.length < 60) continue;
      const heading = (/^#{1,3}\s+(.+)/.exec(body) || [])[1] || file;
      for (let i = 0; i < body.length; i += 1400) {          // long sections are cut so one chunk stays small
        const piece = body.slice(i, i + 1400);
        chunks.push({ file, heading, text: piece, headTok: new Set(tokens(heading)), tok: new Set(tokens(piece)) });
      }
    }
  }
  const df = new Map();
  for (const c of chunks) for (const t of c.tok) df.set(t, (df.get(t) || 0) + 1);
  const names = Object.keys(details).map((n) => n.toLowerCase()).sort();
  return { cmds, chunks, df, names, nChunks: chunks.length };
}

export function retrieve(index, query, { cmdK = 7, docK = 3 } = {}) {
  const q = tokens(query);
  const raw = new Set(String(query || '').toLowerCase().match(/[a-z0-9]+/g) || []);
  if (!q.length && !raw.size) return { cmds: [], docs: [] };

  const cmdScores = index.cmds.map((c) => {
    let s = 0;
    for (const n of c.nameSet) if (raw.has(n)) s += 12;
    for (const t of q) { if (c.titleTok.has(t)) s += 3; if (c.bodyTok.has(t)) s += 1; }
    return { c, s };
  }).filter((x) => x.s >= 3).sort((a, b) => b.s - a.s).slice(0, cmdK).map((x) => x.c);

  const N = Math.max(1, index.nChunks);
  const docScores = index.chunks.map((c) => {
    let s = 0;
    for (const t of q) {
      if (!c.tok.has(t)) continue;
      s += Math.log(1 + N / (index.df.get(t) || 1)) + (c.headTok.has(t) ? 2 : 0);
    }
    return { c, s };
  }).filter((x) => x.s >= 4).sort((a, b) => b.s - a.s).slice(0, docK).map((x) => x.c);

  return { cmds: cmdScores, docs: docScores };
}

/** The text block that goes into the system prompt. `prefix` replaces the "." used in the written docs. */
export function manualFor(index, query, prefix = '.') {
  const fix = (t) => (prefix === '.' ? t : t.replace(/(^|[\s`'"(|])\.(?=[a-z])/gi, `$1${prefix}`));
  const { cmds, docs } = retrieve(index, query);
  const parts = [];
  if (cmds.length) parts.push(`RELEVANT COMMANDS:\n${cmds.map((c) => `• ${fix(c.text).slice(0, 520)}`).join('\n')}`);
  if (docs.length) parts.push(`RELEVANT GUIDE EXCERPTS:\n${docs.map((c) => `[${c.file} › ${c.heading}]\n${fix(c.text).slice(0, 900)}`).join('\n\n')}`);
  return parts.join('\n\n');
}

let cached = null;
/** Builds the index once (reads docs/ and the command details), then reuses it. */
export async function getIndex() {
  if (cached) return cached;
  let details = {};
  try { details = (await import('../modules/details.js')).getCommandDetails(); } catch (e) { console.error('[manual] details:', e?.message); }
  const docs = [];
  try {
    for (const f of fs.readdirSync(DOCS_DIR)) {
      if (!f.endsWith('.md') || SKIP_DOCS.has(f)) continue;
      docs.push({ file: f.replace(/\.md$/, ''), text: fs.readFileSync(path.join(DOCS_DIR, f), 'utf8') });
    }
  } catch { /* docs folder missing — commands only */ }
  cached = buildIndex({ details, docs });
  return cached;
}
export const _resetManual = () => { cached = null; };
