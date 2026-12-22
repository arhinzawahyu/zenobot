// ─────────────────────────────────────────────
//  Zenobyza · modules/x-love.js
//  Relationships: date · marry · lover · adopt · accept · refuse · cancel · breakup · love
//                 marrytop (leaderboard) · marrydaily (couple of the day)
//  + hooks: kiss/hug reaction (partner / cheating), +0.1 pts per message, daily ticker.
//  The rules and points live in lib/love-core.js.
// ─────────────────────────────────────────────
import { reply, safe, store, isGroup, tag, targetJid, senderIds, groupMeta } from '../lib/x.js';
import { getBestUserJid, stripDevice } from '../core/jid-resolver.js';
import { getPrefix } from '../core/settings.js';
import { perSession, currentSession, bindToSession } from '../core/context.js';
import * as L from '../lib/love-core.js';

const P = () => getPrefix();
const TTL_MIN = Math.round(L.REQUEST_TTL / 60000);
const isPn = (j) => /@s\.whatsapp\.net$/.test(j || '');
const digits = (j) => String(j || '').split('@')[0].split(':')[0].replace(/\D/g, '');

function loveStore() {
    const s = store('love', L.emptyData());
    L.normalize(s.data);
    return s;
}
const ownIds = (sock) => [sock.user?.id, sock.user?.lid].filter(Boolean).map(stripDevice);

/** The person who sent the message → { key, jid } (registered, LID + phone number remembered). */
async function whoSent(sock, chat, msg, data) {
    let ids = senderIds(msg);
    if (msg.key.fromMe) ids = [...new Set([...ids, ...ownIds(sock)])];
    if (!ids.length) return null;
    const best = await getBestUserJid(ids[0], sock, isGroup(chat) ? chat : null).catch(() => ids[0]);
    const all = [...new Set([...ids, best].filter(Boolean))];
    const jid = all.find(isPn) || ids[0];
    const key = L.register(data, all, jid);
    return key ? { key, jid: data.users[key].jid } : null;
}

/** Somebody mentioned / replied to / typed as a number → { key, jid }. */
async function whoIs(sock, chat, data, jid) {
    const best = await getBestUserJid(jid, sock, isGroup(chat) ? chat : null).catch(() => jid);
    const all = [...new Set([jid, best].filter(Boolean))];
    const key = L.register(data, all, all.find(isPn) || jid);
    return key ? { key, jid: data.users[key].jid } : null;
}

const jidOf = (data, key) => data.users[key]?.jid;
const nameOf = (data, key) => tag(jidOf(data, key) || key);
const mentionsOf = (data, ...keys) => [...new Set(keys.flat().filter(Boolean).map((k) => jidOf(data, k)).filter(Boolean))];
const isBot = (sock, jid) => ownIds(sock).some((j) => digits(j) === digits(jid));

const TYPE_WORD = { date: 'date request', marry: 'marriage proposal', lover: 'lover request', adopt: 'adoption request' };

function problemText(data, type, err, me, other) {
    const u = data.users[me.key];
    switch (err) {
        case 'self': return '🙂 You can’t do that with yourself.';
        case 'sender-taken': return `💍 You are already with ${nameOf(data, u.partner)}. Use \`${P()}breakup\` first.`;
        case 't-taken': return `💔 ${nameOf(data, other.key)} is already with ${nameOf(data, data.users[other.key].partner)}.`;
        case 'already-married': return '💍 You are already married to them.';
        case 'need-partner': return `🖤 Lovers are for people in a relationship — start one first with \`${P()}date @user\`.`;
        case 'is-partner': return '😄 That is already your partner.';
        case 'already': return 'ℹ️ That is already done.';
        case 'max': return type === 'lover' ? `🖤 You can have at most ${L.MAX_LOVERS} lovers.` : `👶 You can have at most ${L.MAX_KIDS} children.`;
        case 'busy': return `⏳ ${nameOf(data, other.key)} already has an open request. Try again in a few minutes.`;
        case 'has-parents': return `👶 ${nameOf(data, other.key)} already has parents.`;
        case 'is-parent': return '😅 You can’t adopt your own parent.';
        default: return '⚠️ That is not possible right now.';
    }
}

// ── requests: date · marry · lover · adopt(@user) ─────────────
const REQ_TEXT = {
    date: (a, b) => `💌 ${a} asked ${b} out on a *date*!`,
    marry: (a, b) => `💍 ${a} is proposing to ${b}!`,
    lover: (a, b) => `🖤 ${a} wants ${b} as a *lover* (side relationship)!`,
    adopt: (a, b) => `👶 ${a} wants to *adopt* ${b} as their child!`,
};

async function request(type, sock, chat, msg, args, usageText) {
    const s = loveStore(); const data = s.data;
    const me = await whoSent(sock, chat, msg, data);
    if (!me) return reply(sock, chat, msg, '⚠️ Could not identify you.');
    let tj = targetJid(msg, args);
    if (!tj && type === 'marry') { const pk = data.users[me.key].partner; if (pk) tj = jidOf(data, pk); }
    if (!tj) return reply(sock, chat, msg, usageText);
    if (isBot(sock, tj)) return reply(sock, chat, msg, '🤖 I’m just a bot — find a human 😄');
    const other = await whoIs(sock, chat, data, tj);
    if (!other) return reply(sock, chat, msg, '⚠️ Could not identify that person.');
    const r = L.sendRequest(data, type, me.key, other.key);
    s.save();
    if (!r.ok) return reply(sock, chat, msg, problemText(data, type, r.error, me, other), { mentions: mentionsOf(data, me.key, other.key, data.users[me.key].partner, data.users[other.key].partner) });
    const a = nameOf(data, me.key), b = nameOf(data, other.key);
    return reply(sock, chat, msg,
        `${REQ_TEXT[type](a, b)}\n\n${b}, answer with *${P()}accept* or *${P()}refuse*  _(expires in ${TTL_MIN} min)_\n${a} can withdraw it with \`${P()}cancel\``,
        { mentions: mentionsOf(data, me.key, other.key) });
}

export const date = safe('date', (sock, chat, msg, args) =>
    request('date', sock, chat, msg, args, `💌 *Date someone*\n\n\`${P()}date @user\` — send a dating request (they answer \`${P()}accept\` / \`${P()}refuse\`)\n\`${P()}marry @user\` · \`${P()}lover @user\` · \`${P()}adopt @user|<name>\`\n\`${P()}love\` — your status · \`${P()}marrytop\` — leaderboard`));
export const marry = safe('marry', (sock, chat, msg, args) =>
    request('marry', sock, chat, msg, args, `💍 \`${P()}marry @user\` — propose marriage (or just \`${P()}marry\` to propose to your partner).`));
export const lover = safe('lover', (sock, chat, msg, args) =>
    request('lover', sock, chat, msg, args, `🖤 \`${P()}lover @user\` — add a lover to your relationship (needs a partner first). Kissing a lover counts as cheating 👀`));

export const adopt = safe('adopt', async (sock, chat, msg, args) => {
    const tj = targetJid(msg, args);
    if (tj) return request('adopt', sock, chat, msg, args);
    const name = args.join(' ').trim();
    if (!name) return reply(sock, chat, msg, `👶 *Adopt*\n\n\`${P()}adopt @user\` — adopt a person as your child (they must \`${P()}accept\`)\n\`${P()}adopt <name>\` — adopt a made-up child with that name\n\nChildren give +${L.PTS.kidDay} pts per day.`);
    const s = loveStore(); const data = s.data;
    const me = await whoSent(sock, chat, msg, data);
    if (!me) return;
    const r = L.adoptName(data, me.key, name);
    s.save();
    if (!r.ok) return reply(sock, chat, msg, r.error === 'max' ? `👶 You can have at most ${L.MAX_KIDS} children.` : '👶 Give the child a name: `' + P() + 'adopt <name>`');
    const pk = data.users[me.key].partner;
    return reply(sock, chat, msg, `👶 ${nameOf(data, me.key)} adopted *${r.name}*${pk ? ` together with ${nameOf(data, pk)}` : ''}! 🎉\n_+${L.PTS.kidDay} pts per day_`, { mentions: mentionsOf(data, me.key, pk) });
});

// ── answering ────────────────────────────────────────────────
export const accept = safe('accept', async (sock, chat, msg) => {
    const s = loveStore(); const data = s.data;
    const me = await whoSent(sock, chat, msg, data);
    if (!me) return;
    const r = L.acceptRequest(data, me.key);
    s.save();
    if (!r.ok && r.error === 'none') return reply(sock, chat, msg, 'ℹ️ You have no open request.');
    const mentions = mentionsOf(data, r.from, me.key);
    if (!r.ok) return reply(sock, chat, msg, `⚠️ That ${TYPE_WORD[r.type] || 'request'} is no longer possible — things changed in the meantime.`, { mentions });
    const a = nameOf(data, r.from), b = nameOf(data, me.key);
    const text = {
        date: `❤️ ${a} and ${b} are now *dating*! 🎉\n_+${L.PTS.day} pts per day together · kiss/hug your partner for +${L.PTS.affection}_`,
        marry: `💍 ${a} and ${b} are now *married*! 🎊`,
        lover: `🖤 ${b} is now ${a}’s *lover*.\n_A kiss with a lover counts as cheating…_ 👀`,
        adopt: `👶 ${b} is now ${a}’s *child*! 🎉\n_+${L.PTS.kidDay} pts per day for the parent${data.users[r.from].partner ? 's' : ''}_`,
    }[r.type];
    return reply(sock, chat, msg, text, { mentions: mentionsOf(data, r.from, me.key, data.users[r.from].partner) });
});

export const refuse = safe('refuse', async (sock, chat, msg) => {
    const s = loveStore(); const data = s.data;
    const me = await whoSent(sock, chat, msg, data);
    if (!me) return;
    const r = L.refuseRequest(data, me.key);
    s.save();
    if (!r.ok) return reply(sock, chat, msg, 'ℹ️ You have no open request.');
    return reply(sock, chat, msg, `😔 ${nameOf(data, me.key)} turned down ${nameOf(data, r.from)}’s ${TYPE_WORD[r.type] || 'request'}.`, { mentions: mentionsOf(data, r.from, me.key) });
});

export const cancel = safe('cancel', async (sock, chat, msg) => {
    const s = loveStore(); const data = s.data;
    const me = await whoSent(sock, chat, msg, data);
    if (!me) return;
    const r = L.cancelRequest(data, me.key);
    s.save();
    if (!r.ok) return reply(sock, chat, msg, 'ℹ️ You have no open request to cancel.');
    return reply(sock, chat, msg, `🚫 Your ${TYPE_WORD[r.type] || 'request'} to ${nameOf(data, r.to)} was cancelled.`, { mentions: mentionsOf(data, r.to) });
});

export const breakup = safe('breakup', async (sock, chat, msg, args) => {
    const s = loveStore(); const data = s.data;
    const me = await whoSent(sock, chat, msg, data);
    if (!me) return;
    const tj = targetJid(msg, args);
    if (tj) {                                           // .breakup @lover → drops that lover
        const other = await whoIs(sock, chat, data, tj);
        if (other && L.removeLover(data, me.key, other.key).ok) {
            s.save();
            return reply(sock, chat, msg, `🖤 ${nameOf(data, other.key)} is no longer ${nameOf(data, me.key)}’s lover.`, { mentions: mentionsOf(data, me.key, other.key) });
        }
    }
    const r = L.breakup(data, me.key);
    s.save();
    if (!r.ok) return reply(sock, chat, msg, 'ℹ️ You are not in a relationship.');
    return reply(sock, chat, msg, `💔 ${nameOf(data, me.key)} ended things with ${nameOf(data, r.ex)} after ${r.days} day${r.days === 1 ? '' : 's'} (${r.status}).\n_Points you earned stay with you._`, { mentions: mentionsOf(data, me.key, r.ex) });
});

// ── status ───────────────────────────────────────────────────
export const love = safe('love', async (sock, chat, msg, args) => {
    const s = loveStore(); const data = s.data;
    const tj = targetJid(msg, args);
    const who = tj ? await whoIs(sock, chat, data, tj) : await whoSent(sock, chat, msg, data);
    if (!who) return;
    s.save();
    const u = data.users[who.key]; const now = Date.now();
    const bd = L.breakdown(u, now);
    const lines = [`💞 *Relationship* — ${nameOf(data, who.key)}`, ''];
    if (u.partner) {
        const d = L.daysSince(u.since, now);
        lines.push(`${u.status === 'married' ? '💍 Married to' : '❤️ Dating'} ${nameOf(data, u.partner)} · ${d} day${d === 1 ? '' : 's'}`);
    } else lines.push('💔 Single');
    if (u.lovers.length) lines.push(`🖤 Lovers: ${u.lovers.map((k) => nameOf(data, k)).join(', ')}`);
    if (u.loverOf.length) lines.push(`🖤 Lover of: ${u.loverOf.map((k) => nameOf(data, k)).join(', ')}`);
    if (u.kids.length) lines.push(`👶 Children: ${u.kids.map((k) => (k.key ? nameOf(data, k.key) : `*${k.name}*`)).join(', ')}`);
    if (u.parents.length) lines.push(`👪 Parents: ${u.parents.map((k) => nameOf(data, k)).join(', ')}`);
    lines.push('', `⭐ *${L.fmtPts(bd.total)} pts*  _(together ${L.fmtPts(bd.together)} · kids ${L.fmtPts(bd.kids)} · chat ${L.fmtPts(bd.msgs)} · kisses/other ${L.fmtPts(bd.events)})_`);
    const open = L.pendingFor(data, who.key);
    if (open) lines.push(`\n📨 Open ${TYPE_WORD[open.type]} from ${nameOf(data, open.from)} — \`${P()}accept\` / \`${P()}refuse\``);
    const mentions = mentionsOf(data, who.key, u.partner, u.lovers, u.loverOf, u.parents, u.kids.map((k) => k.key), open?.from);
    return reply(sock, chat, msg, lines.join('\n'), { mentions });
});

// ── leaderboard ──────────────────────────────────────────────
const MEDAL = ['🥇', '🥈', '🥉'];
export const marrytop = safe('marrytop', async (sock, chat, msg) => {
    const s = loveStore(); const data = s.data;
    let keys = null;
    if (isGroup(chat)) {
        keys = new Set();
        const meta = await groupMeta(sock, chat).catch(() => null);
        for (const p of meta?.participants || []) {
            const k = L.findKey(data, [p.id, p.lid, p.phoneNumber, p.jid].filter(Boolean));
            if (k) keys.add(k);
        }
    }
    const rows = L.leaderboard(data, Date.now(), { keys, limit: 10 });
    if (!rows.length) return reply(sock, chat, msg, `💞 Nobody on the board yet.\nStart with \`${P()}date @user\`!`);
    const lines = rows.map((r, i) => {
        const u = r.user;
        const icon = u.partner ? (u.status === 'married' ? '💍' : '❤️') : '💔';
        const mate = u.partner ? ` · ${nameOf(data, u.partner)}` : '';
        const kids = u.kids.length ? ` · 👶${u.kids.length}` : '';
        return `${MEDAL[i] || `${i + 1}.`} ${nameOf(data, r.key)} — *${L.fmtPts(r.total)}* pts ${icon}${mate}${kids}`;
    });
    const mentions = mentionsOf(data, rows.map((r) => r.key), rows.map((r) => r.user.partner));
    return reply(sock, chat, msg,
        `🏆 *Love leaderboard*${isGroup(chat) ? ' — this group' : ''}\n\n${lines.join('\n')}\n\n` +
        `_+${L.PTS.day}/day together · +${L.PTS.kidDay}/day per child · +${L.PTS.affection} kiss/hug partner · ${L.PTS.cheat} cheating · +${L.PTS.msg} per message_`,
        { mentions });
});

// ── couple of the day ────────────────────────────────────────
export const marrydaily = safe('marrydaily', async (sock, chat, msg, args) => {
    const s = loveStore(); const data = s.data;
    const cur = data.daily[chat];
    const text = args.join(' ').trim();
    const zone = (tz) => (tz === null ? 'the bot’s server time' : `UTC${tz >= 0 ? '+' : '-'}${String(Math.floor(Math.abs(tz) / 60)).padStart(2, '0')}:${String(Math.abs(tz) % 60).padStart(2, '0')}`);
    if (!text) {
        return reply(sock, chat, msg, cur
            ? `💘 *Couple of the day* is ON — every day at *${cur.time}* (${zone(cur.tz)}).\nChange: \`${P()}marrydaily 19:30 +5\` · Turn off: \`${P()}marrydaily off\``
            : `💘 *Couple of the day*\n\n\`${P()}marrydaily 7:00\` — every day at 7:00 the bot names 2 members as the couple of the day (people who are dating/married appear only with their partner).\nAdd your timezone so it matches your clock: \`${P()}marrydaily 7:00 +5\` (UTC+5).\n\`${P()}marrydaily off\` — turn it off`);
    }
    if (/^(off|stop|disable|0)$/i.test(text)) {
        delete data.daily[chat]; s.save();
        return reply(sock, chat, msg, '💘 Couple of the day is now OFF.');
    }
    const m = /^(.*?)(?:\s+((?:utc|gmt)?\s*[+-]\s*\d.*))?$/i.exec(text);
    const time = L.parseTime(m?.[1]);
    const tz = m?.[2] ? L.parseOffset(m[2].replace(/\s+/g, '')) : null;
    if (!time || (m?.[2] && tz === null)) return reply(sock, chat, msg, `⏰ I could not read that time. Examples: \`${P()}marrydaily 7:00\` · \`${P()}marrydaily 7pm\` · \`${P()}marrydaily 19:30 +5\``);
    const clock = L.clockIn(Date.now(), tz);
    const [h, mi] = time.split(':').map(Number);
    data.daily[chat] = { time, tz, last: clock.minutes >= h * 60 + mi ? clock.date : '' };   // already past today → starts tomorrow
    s.save();
    startLoveTicker(sock);
    return reply(sock, chat, msg, `💘 *Couple of the day* is ON — every day at *${time}* (${zone(tz)}).\n_First one ${data.daily[chat].last ? 'tomorrow' : 'today'}._`);
});

const T = perSession(() => ({ timer: null }));

async function runDaily(sock, chat, cfg, data) {
    const meta = await groupMeta(sock, chat, true);
    const me = ownIds(sock).map(digits);
    const members = [];
    for (const p of meta.participants || []) {
        const ids = [p.id, p.lid, p.phoneNumber, p.jid].filter(Boolean);
        if (ids.some((j) => me.includes(digits(j)))) continue;       // not the bot
        members.push({ key: L.findKey(data, ids), jid: p.id });
    }
    const pair = L.pickCouple(data, members);
    if (!pair) return false;
    const [a, b] = pair;
    const ua = a.key ? data.users[a.key] : null;
    const bond = ua?.partner ? ` _(${ua.status === 'married' ? 'married' : 'dating'} for ${L.daysSince(ua.since, Date.now())} days)_` : '';
    await sock.sendMessage(chat, {
        text: `💘 *Couple of the day*\n\n${tag(a.jid)}  ❤️  ${tag(b.jid)}${bond}\n\n${ua?.partner ? 'Still going strong! 💞' : `Will it happen? Start with \`${P()}date\` 😉`}`,
        mentions: [a.jid, b.jid],
    });
    return true;
}

export async function runLoveTick(sock) {
    const s = loveStore(); const data = s.data;
    const now = Date.now();
    for (const [chat, cfg] of Object.entries(data.daily)) {
        if (!L.dailyDue(cfg, now)) continue;
        cfg.last = L.clockIn(now, cfg.tz).date;        // mark first: never send twice
        s.save();
        try { await runDaily(sock, chat, cfg, data); }
        catch (e) { console.error('[love:daily]', chat, e?.message); }
    }
}

/** Starts the 30-second check for "couple of the day" (called when the bot connects and when it is switched on). */
export function startLoveTicker(sock) {
    if (T.timer) clearInterval(T.timer);
    T.timer = setInterval(bindToSession(currentSession(), () => {
        if (!Object.keys(loveStore().data.daily).length) return;
        runLoveTick(sock).catch((e) => console.error('[love:tick]', e?.message));
    }), 30000);
    T.timer.unref?.();
}

// ── hooks ────────────────────────────────────────────────────
/** kiss / hug in x-fun.js → { caption, mentions } when a relationship changes the text, else null. */
export async function loveReaction(sock, kind, chat, msg, meJid, targetJ) {
    const s = loveStore(); const data = s.data;
    const me = await whoSent(sock, chat, msg, data);
    if (!me || !data.users[me.key].partner) return null;            // single → plain reaction
    const other = await whoIs(sock, chat, data, targetJ);
    if (!other) return null;
    const r = L.affection(data, kind, me.key, other.key);
    s.save();
    const a = nameOf(data, me.key), b = nameOf(data, other.key);
    const verb = kind === 'kiss' ? 'kissed' : 'hugged';
    if (r.type === 'partner') {
        return { caption: `💞 ${a} ${verb} their ${data.users[me.key].status === 'married' ? 'spouse' : 'partner'} ${b}${r.pts ? `  _(+${r.pts} pt)_` : ''}`, mentions: mentionsOf(data, me.key, other.key) };
    }
    if (r.type === 'cheat') {
        return { caption: `💔 ${a} is cheating on ${nameOf(data, r.partner)} with ${b}${r.lover ? ' (their lover)' : ''}! 😳  _(${r.pts} pts)_`, mentions: mentionsOf(data, me.key, other.key, r.partner) };
    }
    return null;
}

/** every group message: +0.1 pt for people who are in a relationship (the bot does not need to be involved). */
export function loveOnMessage(sock, chat, msg) {
    const s = loveStore(); const data = s.data;
    if (!Object.keys(data.users).length) return;
    let ids = senderIds(msg);
    if (msg.key.fromMe) ids = [...ids, ...ownIds(sock)];
    const key = L.findKey(data, ids);
    if (key && L.countMessage(data, key)) s.save();
}
