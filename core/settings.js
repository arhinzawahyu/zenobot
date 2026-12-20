// core/settings.js — persistent JSON-backed settings store
import fs from 'node:fs';
import path from 'node:path';
import { storePath } from './paths.js';
import { sessionLocal } from './context.js';

const FILE = () => path.join(storePath(), 'settings.json');

const DEFAULTS = {
  prefix: '.',
};

const S = sessionLocal(() => ({ cache: null }));   // one settings object per session

function load() {
  const st = S();
  if (st.cache) return st.cache;
  try {
    const raw = fs.readFileSync(FILE(), 'utf8');
    st.cache = { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    st.cache = { ...DEFAULTS };
  }
  return st.cache;
}

function persist() {
  try {
    fs.mkdirSync(path.dirname(FILE()), { recursive: true });
    fs.writeFileSync(FILE(), JSON.stringify(load(), null, 2));
  } catch (e) {
    console.error('[settings] persist failed:', e.message);
  }
}

export function getPrefix() {
  return load().prefix || '.';
}

// Prefix yang selalu diterima: prefix tersimpan + '.' + '#'
export function getPrefixes() {
  return [...new Set([getPrefix(), '.', '#'])];
}

export function setPrefix(p) {
  const s = load();
  s.prefix = p;
  persist();
}

export function getSetting(key) {
  return load()[key];
}

export function setSetting(key, value) {
  const s = load();
  s[key] = value;
  persist();
}

export function getReplyMode() {
  // text    (default) plain text, numbered replies — safe on every WhatsApp client
  // poll              multi-select poll; every newly ticked option runs its command
  // buttons           native-flow buttons (many non-business clients show "Waiting for this message")
  // list              one "Select option" button that opens a list menu to pick from
  //
  // Cards (buttons / list) are not rendered by every client, so the reply looks "skipped". Text is the
  // default; a saved mode is honoured only when the owner chose it with .replymode (replyModeSet flag),
  // so an old stored "list" from the previous default does not keep hiding replies.
  const st = load();
  const m = (st.replyModeSet ? st.replyMode : null) || process.env.WRAITH_REPLY_MODE;
  if (m === 'poll') return 'poll';
  if (m === 'buttons') return 'buttons';
  if (m === 'list') return 'list';
  return 'text';
}

export function setReplyMode(mode) {
  const s = load();
  s.replyMode = mode === 'poll' ? 'poll' : mode === 'buttons' ? 'buttons' : mode === 'list' ? 'list' : 'text';
  s.replyModeSet = true;
  persist();
}
