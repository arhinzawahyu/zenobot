// ─────────────────────────────────────────────
//  ZenoBot · modules/x-chatbot.js
//  .bot <question>        AI chat that remembers every person (history + name + facts) and knows this bot's manual
//  .bot ai <gpt|gemini|groq|free|auto>   choose the engine · .bot key <gpt|gemini|groq> <key>   add its API key
//  .bot auto on|mention|off   the bot answers every message in THIS chat (group or private)
//  .bot memory · .bot reset · .bot forget
//  .assistant on|off · .assistant private on|off · name · info · notify     AI assistant for the owner's private chats
//  Hooks (x-hooks.js): aiOnMessage → auto-replies + assistant · markBotUser → remembers who has used the bot.
// ─────────────────────────────────────────────
import { reply, safe, quotedOf, textOfMessage, senderIds, isGroup, isOwnerMsg, isSenderAdmin, store, contextOf } from '../lib/x.js';
import { getPrefix } from '../core/settings.js';
import { setVar, delVar } from '../core/vars.js';
import { ownerJid } from '../core/identity.js';
import { perSession } from '../core/context.js';
import { groqChat, geminiChat, openaiChat, PROVIDER_KEYS } from '../lib/llm.js';
import { aiKey, aiChat } from '../lib/ai.js';
import { race } from '../lib/ai-race.js';
import { getIndex, manualFor } from '../lib/bot-manual.js';
import * as C from '../lib/aichat-core.js';
import * as U from '../lib/aichat-store.js';

const P = () => getPrefix();
const digits = (j) => String(j || '').split('@')[0].split(':')[0].replace(/\D/g, '');

const LABEL = { auto: 'Auto (Groq → Gemini → Free)', gpt: 'GPT (OpenAI)', gemini: 'Gemini', groq: 'Groq', free: 'Free — no API key' };
const ALIAS = { openai: 'gpt', chatgpt: 'gpt', gpt: 'gpt', google: 'gemini', gemini: 'gemini', llama: 'groq', groq: 'groq', free: 'free', keyless: 'free', nokey: 'free', default: 'auto', auto: 'auto' };
const normProvider = (s) => ALIAS[String(s || '').toLowerCase()] || null;

// ── settings ────────────────────────────────────────────────
function cfgStore() {
    const s = store('aichat', {});
    const d = s.data;
    d.provider ||= 'auto';
    d.auto ||= {};
    d.assistant ||= {};
    const a = d.assistant;
    a.on ??= false; a.private ??= false; a.notify ??= true; a.name ??= ''; a.info ??= ''; a.ainame ??= '';
    return s;
}

// ── helpers ─────────────────────────────────────────────────
const idKey = (msg) => {
    const ids = senderIds(msg);
    return digits(ids.find((j) => j.endsWith('@s.whatsapp.net')) || ids[0]);
};
const ownIds = (sock) => [sock.user?.id, sock.user?.lid].filter(Boolean).map(digits);
const presence = (sock, chat, state) => { try { sock.sendPresenceUpdate(state, chat); } catch {} };

const MAX_PARALLEL = 4;          // AI calls at once; each one is time-boxed, so the queue cannot stall
const BATCH_MS = 1200;           // quick follow-up messages are answered together, once
const HISTORY = { max: 6, maxAgeMs: 3 * 3600_000 };   // only the live conversation; older things live on as saved facts
const BOT_QUESTION = /\b(bot|command|commands|menu|help|prefix|session|pair|install|setting|settings|sticker|download|how to|how do|kaise|kese)\b|کیسے|بوٹ|کمانڈ/i;

const Q = perSession(() => ({ run: 0, wait: [] }));
async function limited(fn) {
    while (Q.run >= MAX_PARALLEL) await new Promise((r) => Q.wait.push(r));
    Q.run++;
    try { return await fn(); } finally { Q.run--; Q.wait.shift()?.(); }
}
const userLimit = perSession(() => new Map());
const chatLimit = perSession(() => new Map());
const pausedUntil = perSession(() => new Map());
const notified = perSession(() => new Map());
const failNotice = perSession(() => new Map());
const inbox = perSession(() => new Map());        // chat:person → messages waiting to be answered
const health = perSession(() => ({ error: '', at: 0, ms: 0 }));

/** Chosen engine first, then every backup; a slow or broken one never holds up the reply. */
async function generate(messages, opts, deadlineMs) {
    const sel = cfgStore().data.provider;
    const keyed = { groq: groqChat, gemini: geminiChat, gpt: openaiChat };
    const wanted = sel === 'auto' ? ['groq', 'gemini'] : sel === 'free' ? [] : [sel];
    const engines = wanted.filter((id) => aiKey(PROVIDER_KEYS[id]))
        .map((id) => ({ name: id, run: () => keyed[id](messages, opts) }));
    const free = (name, only) => ({ name, run: () => aiChat(messages, { maxTokens: opts.maxTokens, only }) });
    engines.push(free('kilo', ['kilo']), free('pollinations', ['pollinations']));
    if (sel === 'auto') engines.push(free('other', ['openrouter', 'puter']));

    const r = await race(engines, { deadlineMs });
    const missed = keyed[sel] && r.engine !== sel ? ` · ${LABEL[sel].split(' ')[0]} ${aiKey(PROVIDER_KEYS[sel]) ? 'was unavailable' : 'has no key'} → backup` : '';
    return { text: r.text, model: r.model, provider: r.provider || r.engine, note: missed };
}

/** false once the owner switched this kind of automatic reply off (commands are always allowed). */
function stillOn(kind, chat) {
    const cfg = cfgStore().data;
    if (kind === 'assistant') return !!cfg.assistant.on;
    if (kind === 'auto') return !!cfg.auto[chat];
    return true;
}

/** One AI turn for one person: loads their memory, asks, stores history + new facts. */
async function converse({ kind, key, chat, pushName, text, group, isOwner = false, maxTokens = 700 }) {
    const cfg = cfgStore().data;
    const user = U.getUser(key);
    const now = Date.now();
    if (!user.first) user.first = now;
    if (pushName && !user.wa) user.wa = String(pushName).slice(0, 40);

    const idx = await getIndex();
    const history = C.promptHistory(user, { ...HISTORY, now });
    // the bot manual is large, so it is attached only when the message is actually about the bot
    const aboutBot = kind === 'command' || BOT_QUESTION.test(text);
    const manual = aboutBot ? manualFor(idx, `${text} ${history.slice(-1)[0]?.content || ''}`, P()) : '';
    const system = C.buildSystemPrompt({
        kind, prefix: P(), manual, commandNames: aboutBot ? idx.names : [], user, group,
        assistant: cfg.assistant, firstContact: kind === 'assistant' && !user.introduced, isOwner,
    });
    const messages = [{ role: 'system', content: system }, ...history, { role: 'user', content: String(text).slice(0, 4000) }];
    // checked again after waiting in the queue: nothing is sent to the AI once switched off
    const res = await limited(() => (stillOn(kind, chat) ? generate(messages, { purpose: 'fast', maxTokens, temperature: 0.6 }, kind === 'command' ? 45000 : 30000) : null));
    if (!res) return null;

    const tags = C.extractTags(res.text);
    const answer = tags.clean || res.text.replace(/\[\[[\s\S]*?\]\]/g, '').trim();
    C.pushTurn(user, 'u', text, now);
    C.pushTurn(user, 'a', answer, now);
    C.applyTags(user, tags);
    user.n = (user.n || 0) + 1; user.last = now;
    if (kind === 'assistant') user.introduced = true;
    U.saveUser(key);
    return { answer, tags, res, user };
}

// ── .bot ────────────────────────────────────────────────────
function helpText() {
    const p = P();
    return `🤖 *ZenoBot AI*\n\n` +
        `Ask anything: \`${p}bot what is photosynthesis?\`\n` +
        `Ask about the bot: \`${p}bot how do I make a sticker?\`\n` +
        `I remember you (name, things you tell me) — \`${p}bot memory\` shows it, \`${p}bot forget\` deletes it, \`${p}bot reset\` starts a fresh chat.\n\n` +
        `*Auto replies:* \`${p}bot auto on\` (answer every message in this chat) · \`${p}bot auto mention\` (only when someone replies to me or says my name) · \`${p}bot auto off\`\n\n` +
        `*Owner:* \`${p}bot ai gpt|gemini|groq|free|auto\` choose the AI · \`${p}bot key gpt <key>\` add its API key · \`${p}bot status\` · \`${p}assistant\` private-chat assistant`;
}

async function showMemory(sock, chat, msg) {
    const u = U.getUser(idKey(msg));
    const lines = ['🧠 *What I remember about you*', ''];
    lines.push(`Name: ${C.displayName(u) || '_not told yet_'}`);
    lines.push(u.facts.length ? `Facts:\n${u.facts.map((f) => `• ${f}`).join('\n')}` : 'Facts: _none yet — just tell me about yourself_');
    lines.push('', `Messages stored: ${u.hist.length} · Chats with me: ${u.n || 0}`, `\`${P()}bot forget\` deletes all of this.`);
    return reply(sock, chat, msg, lines.join('\n'));
}

async function handleAuto(sock, chat, msg, mode) {
    const s = cfgStore(); const cfg = s.data;
    const group = isGroup(chat);
    const where = group ? 'this group' : 'this chat';
    if (!mode || mode === 'status') {
        const cur = cfg.auto[chat];
        return reply(sock, chat, msg, `🤖 Auto-reply in ${where}: *${cur === 'on' ? 'ON (every message)' : cur === 'mention' ? 'ON (only when I\'m mentioned or replied to)' : 'OFF'}*\n\`${P()}bot auto on\` · \`${P()}bot auto mention\` · \`${P()}bot auto off\``);
    }
    if (group && !(await isSenderAdmin(sock, chat, msg))) return reply(sock, chat, msg, '⛔ Only group admins can change auto-reply here.');
    if (mode === 'off') { delete cfg.auto[chat]; s.save(); return reply(sock, chat, msg, `🔕 Auto-reply is now OFF in ${where}.`); }
    cfg.auto[chat] = mode === 'mention' ? 'mention' : 'on';
    s.save();
    return reply(sock, chat, msg, mode === 'mention'
        ? `✅ Auto-reply ON in ${where} — I answer when someone *replies to me*, *tags me* or says *ZenoBot*.\nEvery person gets their own memory. Turn off: \`${P()}bot auto off\``
        : `✅ Auto-reply ON in ${where} — I'll answer *every message* here${group ? ' (to each person separately, remembering them)' : ''}.\nQuieter: \`${P()}bot auto mention\` · Off: \`${P()}bot auto off\``);
}

function statusText() {
    const cfg = cfgStore().data; const a = cfg.assistant;
    const has = (k) => (aiKey(k) ? '✅ key set' : '⬜ no key');
    return `🤖 *AI status*\n\nEngine: *${LABEL[cfg.provider]}*\n• GPT: ${has('OPENAI_API_KEY')}\n• Gemini: ${has('GEMINI_API_KEY')}\n• Groq: ${has('GROQ_API_KEY')}\n• Free: no key needed\n\n` +
        `Auto-reply chats: ${Object.keys(cfg.auto).length}\nAssistant: ${a.on ? (a.private ? 'ON (everyone in private chats)' : 'ON (people who use the bot)') : 'OFF'}\nPeople remembered: ${U.countUsers()}`;
}

export const bot = safe('bot', async (sock, chat, msg, args) => {
    const p = P();
    const typed = (args || []).join(' ').trim();
    const a0 = String(args?.[0] || '').toLowerCase();
    const n = (args || []).length;

    if (n === 1 && /^(help|\?)$/.test(a0)) return reply(sock, chat, msg, helpText());
    if (n === 1 && /^(reset|clear|new)$/.test(a0)) {
        const u = U.getUser(idKey(msg)); u.hist = []; U.saveUser(idKey(msg));
        return reply(sock, chat, msg, '🧹 Fresh start — our conversation is cleared (I still remember your name and facts; `' + p + 'bot forget` removes those too).');
    }
    if (n === 1 && a0 === 'forget') { U.deleteUser(idKey(msg)); return reply(sock, chat, msg, '🗑️ Done — I deleted everything I stored about you.'); }
    if (n === 1 && /^(memory|me|profile|whoami)$/.test(a0)) return showMemory(sock, chat, msg);
    if (a0 === 'auto' && (n === 1 || /^(on|off|mention|status)$/i.test(args[1]))) return handleAuto(sock, chat, msg, String(args[1] || '').toLowerCase());

    // ".bot mention on|off" = shortcut for ".bot auto mention|off"
    if (a0 === 'mention' && n === 2 && /^(on|off)$/i.test(args[1])) return handleAuto(sock, chat, msg, /^on$/i.test(args[1]) ? 'mention' : 'off');

    // owner settings
    if (/^(ai|provider|use)$/.test(a0) && (n === 1 || normProvider(args[1]))) {
        if (!isOwnerMsg(msg)) return reply(sock, chat, msg, '⛔ Only the owner can choose the AI engine.');
        const s = cfgStore();
        if (n === 1) return reply(sock, chat, msg, `🤖 Current engine: *${LABEL[s.data.provider]}*\nChoose: \`${p}bot ai gpt\` · \`${p}bot ai gemini\` · \`${p}bot ai groq\` · \`${p}bot ai free\` (no key) · \`${p}bot ai auto\``);
        const sel = normProvider(args[1]);
        s.data.provider = sel; s.save();
        const need = PROVIDER_KEYS[sel];
        return reply(sock, chat, msg, `✅ AI engine: *${LABEL[sel]}*\n` + (need && !aiKey(need) ? `⚠️ It needs an API key — send \`${p}bot key ${sel} <your key>\` (until then the free engine answers).` : need ? 'API key found ✅' : 'No API key needed.'));
    }
    if (a0 === 'key' && n >= 2 && PROVIDER_KEYS[normProvider(args[1])]) {
        if (!isOwnerMsg(msg)) return reply(sock, chat, msg, '⛔ Only the owner can set API keys.');
        const sel = normProvider(args[1]); const value = args.slice(2).join('').trim();
        try { sock.sendMessage(chat, { delete: msg.key }).catch(() => {}); } catch {}   // the key must not stay in the chat
        if (!value) return reply(sock, chat, msg, `Usage: \`${p}bot key ${sel} <your API key>\`\n(\`${p}bot key ${sel} remove\` deletes it)`);
        if (/^(remove|delete|clear|off)$/i.test(value)) { delVar(PROVIDER_KEYS[sel]); return reply(sock, chat, msg, `🗑️ ${LABEL[sel]} key removed.`); }
        if (value.length < 12) return reply(sock, chat, msg, '⚠️ That does not look like an API key.');
        setVar(PROVIDER_KEYS[sel], value);
        return reply(sock, chat, msg, `✅ ${LABEL[sel]} key saved. ${cfgStore().data.provider === sel ? 'It is the active engine.' : `Activate it: \`${p}bot ai ${sel}\``}\n_I tried to delete your message with the key — delete it yourself if it is still visible._`);
    }
    if (n === 1 && a0 === 'status') {
        if (!isOwnerMsg(msg)) return reply(sock, chat, msg, `🤖 Engine: *${LABEL[cfgStore().data.provider]}*`);
        return reply(sock, chat, msg, statusText());
    }

    // a normal question
    let quoted = '';
    try { quoted = textOfMessage(quotedOf(msg)?.message) || ''; } catch {}
    if (!typed && !quoted) return reply(sock, chat, msg, helpText());
    const prompt = typed && quoted ? `${typed}\n\n(Replying to this message:\n${quoted.slice(0, 1500)})` : (typed || quoted);

    presence(sock, chat, 'composing');
    try {
        const r = await converse({ kind: 'command', key: idKey(msg), pushName: msg.pushName, text: prompt, group: isGroup(chat), isOwner: isOwnerMsg(msg), maxTokens: 1000 });
        presence(sock, chat, 'paused');
        return reply(sock, chat, msg, `${r.answer}\n\n_⚡ ${r.res.model} · ${r.res.provider}${r.res.note}_`);
    } catch (e) {
        presence(sock, chat, 'paused');
        return reply(sock, chat, msg, `⚠️ The AI could not answer right now.\n${String(e.message).slice(0, 300)}\n\nTip (owner): add a free key — \`${p}bot key gemini <key>\` (aistudio.google.com/apikey) or \`${p}bot key groq <key>\` (console.groq.com), or choose \`${p}bot ai free\`.`);
    }
});

// ── .assistant ──────────────────────────────────────────────
export const assistant = safe('assistant', async (sock, chat, msg, args) => {
    const p = P();
    const s = cfgStore(); const a = s.data.assistant;
    const a0 = String(args?.[0] || '').toLowerCase();
    const onOff = (v) => (/^(on|yes|enable|1|true)$/i.test(v) ? true : /^(off|no|disable|0|false)$/i.test(v) ? false : null);

    if (!a0 || a0 === 'status') {
        return reply(sock, chat, msg,
            `🧑‍💼 *AI Assistant* — ${a.on ? '🟢 ON' : '🔴 OFF'}\n\n` +
            `• People who use the bot: ${a.on ? 'I reply to every message in private' : 'off'}\n` +
            `• Everybody else in private (\`private\`): ${a.on && a.private ? '🟢 I introduce myself and handle them' : '🔴 ignored'}\n` +
            `• Tell you about important messages (\`notify\`): ${a.notify ? 'on' : 'off'}\n` +
            `• My name (\`ainame\`): ${a.ainame || 'ZenoBot'}\n• Name I use for you: ${a.name || '_not set_'}\n• Special instructions: ${a.info || '_none_'}\n` +
            `• Last reply took: ${health.ms ? `${(health.ms / 1000).toFixed(1)}s` : '_no reply yet_'}\n` +
            (health.error ? `• Last AI problem: ${health.error}\n` : '') +
            `\n` +
            `\`${p}assistant on|off\` · \`${p}assistant private on|off\` · \`${p}assistant notify on|off\`\n` +
            `\`${p}assistant ainame <assistant name>\` · \`${p}assistant ainame clear\`\n` +
            `\`${p}assistant name <your name>\` · \`${p}assistant info <what I should say / do>\` · \`${p}assistant info clear\`\n\n` +
            `_Groups are never touched — use \`${p}bot auto\` there. People in a group who never used the bot are not answered in private unless \`private\` is on._`);
    }
    const flag = onOff(a0);
    if (flag !== null) {
        a.on = flag;
        // off = no private chat reaches the AI, including ones switched on earlier with .bot auto (groups are kept)
        if (!flag) for (const id of Object.keys(s.data.auto)) if (!isGroup(id)) delete s.data.auto[id];
        s.save();
        return reply(sock, chat, msg, flag
            ? `🟢 *AI assistant ON.* In private chats I now answer every message from people who use the bot, introducing myself as your AI assistant.\nTo also handle *everybody* who writes to you privately: \`${p}assistant private on\``
            : '🔴 AI assistant OFF. Private chats are no longer read by or sent to the AI, and get no automatic reply.');
    }
    if (a0 === 'private') {
        const v = onOff(String(args[1] || ''));
        if (v === null) return reply(sock, chat, msg, `Usage: \`${p}assistant private on\` or \`off\``);
        a.private = v; if (v) a.on = true; s.save();
        return reply(sock, chat, msg, v
            ? `🟢 *Private handling ON.* Anyone who messages this number privately (and is not a command) gets my reply: I introduce myself as your AI assistant, help them, and pass important things on to you.\nSet your name and rules: \`${p}assistant name …\` · \`${p}assistant info …\``
            : '🔴 Private handling OFF — only people who use the bot are answered.');
    }
    if (a0 === 'notify') {
        const v = onOff(String(args[1] || ''));
        if (v === null) return reply(sock, chat, msg, `Usage: \`${p}assistant notify on\` or \`off\``);
        a.notify = v; s.save();
        return reply(sock, chat, msg, v ? '🔔 I will message you when someone needs you.' : '🔕 No more notifications.');
    }
    if (a0 === 'ainame') {
        const t = args.slice(1).join(' ').replace(/[\n\r*_~`\[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);
        if (!t) return reply(sock, chat, msg, `My name is *${a.ainame || 'ZenoBot'}*.\nChange it: \`${p}assistant ainame <new name>\` · Default: \`${p}assistant ainame clear\``);
        a.ainame = /^(clear|reset|default|off|none)$/i.test(t) ? '' : t; s.save();
        return reply(sock, chat, msg, `✅ The assistant is now called *${a.ainame || 'ZenoBot'}*.`);
    }
    if (a0 === 'name') {
        a.name = args.slice(1).join(' ').replace(/[\n\r]/g, ' ').trim().slice(0, 40); s.save();
        return reply(sock, chat, msg, a.name ? `✅ I will introduce myself as the AI assistant of *${a.name}*.` : '✅ Name cleared.');
    }
    if (a0 === 'info' || a0 === 'instructions') {
        const t = args.slice(1).join(' ').replace(/[\n\r]/g, ' ').trim();
        a.info = /^(clear|none|off|reset)$/i.test(t) ? '' : t.slice(0, 500); s.save();
        return reply(sock, chat, msg, a.info ? `✅ Instructions saved:\n_${a.info}_` : '✅ Instructions cleared.');
    }
    return reply(sock, chat, msg, `Unknown option. Send \`${p}assistant\` to see everything.`);
});

// ── hooks ───────────────────────────────────────────────────
/** remembers that a person has used the bot (someone who types a real command) */
export async function markBotUser(msg, text) {
    try {
        const p = P();
        if (!text?.startsWith(p)) return;
        const key = idKey(msg);
        if (!key) return;
        const u = U.getUser(key);
        if (u.botUser) return;
        const verb = text.slice(p.length).trim().split(/\s+/)[0]?.toLowerCase();
        const idx = await getIndex();
        if (!verb || !idx.names.includes(verb)) return;
        u.botUser = true; if (!u.first) u.first = Date.now();
        U.saveUser(key);
    } catch {}
}

function addressedToBot(sock, msg, text) {
    const me = ownIds(sock);
    const ctx = contextOf(msg);
    if ((ctx?.mentionedJid || []).some((j) => me.includes(digits(j)))) return true;
    if (ctx?.participant && me.includes(digits(ctx.participant))) return true;
    return /\b(al-?jin|zenobot)\b/i.test(text);
}

/**
 * Every non-command message passes here (called from x-hooks.js). Never blocks the message pipeline and
 * never throws: the answer is produced in the background.
 */
export function aiOnMessage(sock, chat, msg, text) {
    try {
        text = text || textOfMessage(msg.message);      // disappearing-message chats wrap the text
        if (!text || msg.key.fromMe || chat === 'status@broadcast' || chat.endsWith('@newsletter') || chat.endsWith('@broadcast')) return;
        const p = P();
        if (text.startsWith(p)) { markBotUser(msg, text); return; }

        const cfg = cfgStore().data; const group = isGroup(chat);
        const mode = cfg.auto[chat];
        if (!mode && !(cfg.assistant.on && !group)) return;            // cheap exit: nothing enabled for this chat

        const key = idKey(msg);
        if (!key || ownIds(sock).includes(key)) return;
        const owner = isOwnerMsg(msg);
        let kind = null;
        if (mode) {
            if (mode === 'mention' && !addressedToBot(sock, msg, text)) return;
            kind = 'auto';
        } else {                                                        // private chat + assistant mode
            if (owner) return;                                          // the owner talks to the bot with commands
            const u = U.getUser(key);
            if (!(cfg.assistant.private || u.botUser)) return;          // strangers only when `private` is on
            kind = 'assistant';
        }

        enqueue(sock, chat, msg, text, kind, key, group, owner);
    } catch (e) { console.error('[ai:hook]', e?.message); }
}

/** Collects quick follow-ups and answers each person one reply at a time, in order. */
function enqueue(sock, chat, msg, text, kind, key, group, owner) {
    const id = `${chat}:${key}`;
    let box = inbox.get(id);
    if (!box) { box = { items: [], busy: false, timer: null }; inbox.set(id, box); }
    box.items.push({ msg, text });
    if (box.items.length > 5) box.items.shift();
    if (box.busy) return;                             // picked up when the current reply is sent
    clearTimeout(box.timer);
    box.timer = setTimeout(async () => {
        box.busy = true;
        try {
            while (box.items.length) {
                const batch = box.items.splice(0);
                if (!withinLimits(chat, id)) break;
                const last = batch[batch.length - 1].msg;
                await respond(sock, chat, last, batch.map((b) => b.text).join('\n'), kind, key, group, owner);
            }
        } catch (e) { console.error('[ai:auto]', e?.message); }
        inbox.delete(id);
    }, BATCH_MS);
}

/** loop / spam protection */
function withinLimits(chat, id, now = Date.now()) {
    if ((pausedUntil.get(chat) || 0) > now) return false;
    if (!C.allow(chatLimit, chat, 60, 5 * 60_000, now)) { pausedUntil.set(chat, now + 10 * 60_000); console.error('[ai] too many replies in', chat, '- pausing 10 min'); return false; }
    if (!C.allow(userLimit, id, 30, 10 * 60_000, now)) { console.error('[ai] reply limit reached for', id); return false; }
    return true;
}

async function tellOwner(sock, who, key, note) {
    try { await sock.sendMessage(ownerJid(), { text: `🔔 *Assistant note*\n\nFrom: *${who}* (+${key})\n${note}\n\n_Open their chat to reply yourself._` }); }
    catch (e) { console.error('[ai:notify]', e?.message); }
}

async function respond(sock, chat, msg, text, kind, key, group, owner) {
    if (!stillOn(kind, chat)) return;
    const started = Date.now();
    const quote = group ? { quoted: msg } : undefined;
    presence(sock, chat, 'composing');
    const typing = setInterval(() => presence(sock, chat, 'composing'), 8000);   // WhatsApp drops "typing…" after a few seconds
    let r;
    try {
        r = await converse({ kind, key, chat, pushName: msg.pushName, text, group, isOwner: owner, maxTokens: 600 });
    } catch (e) {
        health.error = String(e.message).slice(0, 200); health.at = Date.now();
        console.error('[ai:auto] no answer:', health.error);
        // never leave someone who is waiting for a reply in silence (at most one notice per 10 minutes)
        const waiting = !group || cfgStore().data.auto[chat] === 'mention';
        if (waiting && stillOn(kind, chat) && C.allow(failNotice, chat, 1, 10 * 60_000)) {
            const passOn = kind === 'assistant' && cfgStore().data.assistant.notify;
            await sock.sendMessage(chat, { text: passOn ? 'I can\u2019t reply properly right now. I\u2019ve passed your message on.' : 'I can\u2019t reply properly right now. Please try again in a few minutes.' }, quote);
            if (passOn) await tellOwner(sock, msg.pushName || 'Someone', key, `The AI could not answer this message:\n${text.slice(0, 300)}`);
        }
        return;
    } finally { clearInterval(typing); presence(sock, chat, 'paused'); }

    if (!r?.answer || !stillOn(kind, chat)) return;
    await sock.sendMessage(chat, { text: r.answer }, quote);
    health.ms = Date.now() - started; health.error = '';

    const cfg = cfgStore().data;
    if (kind === 'assistant' && r.tags.notify && cfg.assistant.notify && C.allow(notified, key, 1, 10 * 60_000)) {
        await tellOwner(sock, C.displayName(r.user) || 'Someone', key, r.tags.notify);
    }
}
