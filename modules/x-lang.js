// ─────────────────────────────────────────────
//  Zenobyza · modules/x-lang.js
//  .lang            → current language + help
//  .lang urdu | ur  → change language
//  .lang list       → all languages
//  .lang reset      → back to .env / index.js
// ─────────────────────────────────────────────
import { reply } from '../lib/x.js';
import { getPrefix } from '../core/settings.js';
import { LANGUAGES, resolveLang, getLang, setLang, localCommands } from '../lib/i18n.js';

export async function lang(sock, chat, msg, args = []) {
  const p = getPrefix();
  const arg = (Array.isArray(args) ? args.join(' ') : String(args || '')).trim();
  const name = () => LANGUAGES.get(getLang());

  if (arg.toLowerCase() === 'list') {
    const rows = [...LANGUAGES].map(([code, n]) => `\`${code}\` ${n}`);
    return reply(sock, chat, msg, `🌐 *Languages (${rows.length})*\n\n${rows.join('\n')}`);
  }
  if (arg.toLowerCase() === 'commands') {
    const rows = Object.entries(await localCommands()).filter(([en, local]) => !en.startsWith('@') && en !== local);
    if (!rows.length) return reply(sock, chat, msg, `Commands are in English for ${name()}.`);
    // shown without the prefix so the list itself is not converted
    return reply(sock, chat, msg, `⌨️ *${name()}*\n\n\`\`\`\n${rows.map(([en, local]) => `${en} = ${local}`).join('\n')}\n\`\`\``);
  }
  if (arg.toLowerCase() === 'reset') {
    setLang('');
    return reply(sock, chat, msg, `✅ Language reset to the default: ${name()}`);
  }
  if (arg) {
    const code = resolveLang(arg);
    if (!code) return reply(sock, chat, msg, `❌ Unknown language.\nSee \`${p}lang list\``);
    setLang(code);
    return reply(sock, chat, msg, `✅ Language changed successfully: ${name()}`);
  }
  return reply(sock, chat, msg, `🌐 Current language: ${name()}\n\n\`${p}lang urdu\` — change language\n\`${p}lang list\` — all languages\n\`${p}lang commands\` — command names in your language\n\`${p}lang reset\` — default language`);
}
