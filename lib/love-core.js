// ─────────────────────────────────────────────
// Zenobyza · lib/love-core.js
// Relationship system (dating · marriage · lovers · kids · points · couple of the day).
// Pure logic on a plain data object — no WhatsApp, no files — so it is easy to test.
// The commands live in modules/x-love.js.
//
// data = {
//   users:   { [key]: { jid, pts, msgs, partner, status:'dating'|'married'|null, since, marriedAt,
//                       lovers:[key], loverOf:[key], kids:[{key?,name?,since}], parents:[key], aff:{day,n} } },
//   idx:     { [phoneOrLidDigits]: key },            // every id a person is known by → their key
//   pending: { [toKey]: { type, from, at, name? } },  // one open request per person
//   out:     { [fromKey]: toKey },                    // so the sender can .cancel
//   daily:   { [chat]: { time:'07:00', tz:minutes|null, last:'YYYY-MM-DD' } },
// }
// ─────────────────────────────────────────────

export const DAY = 86400000;
export const REQUEST_TTL = 30 * 60 * 1000;
export const MAX_KIDS = 5;
export const MAX_LOVERS = 3;
export const AFFECTION_CAP = 10;            // kiss/hug points per person per day (stops spam farming)
export const PTS = { affection: 1, cheat: -3, day: 10, kidDay: 2, msg: 0.1 };

export const emptyData = () => ({ users: {}, idx: {}, pending: {}, out: {}, daily: {} });
export function normalize(data) {
  for (const k of ['users', 'idx', 'pending', 'out', 'daily']) data[k] ||= {};
  return data;
}

const digitsOf = (j) => String(j || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const newUser = (jid) => ({
  jid, pts: 0, msgs: 0, partner: null, status: null, since: 0, marriedAt: 0,
  lovers: [], loverOf: [], kids: [], parents: [], aff: { day: '', n: 0 },
});
const dayStamp = (now) => new Date(now).toISOString().slice(0, 10);
const days = (from, now) => (Number.isFinite(from) ? Math.max(0, Math.floor((now - from) / DAY)) : 0);

// ── people ───────────────────────────────────────
/** key of a person from any of the ids they may be known by (phone jid, lid, …) or null. */
export function findKey(data, ids) {
  for (const id of ids || []) { const d = digitsOf(id); if (d && data.idx[d]) return data.idx[d]; }
  return null;
}

/** Finds or creates the person; remembers every id so LID / phone number both lead to the same record. */
export function register(data, ids, jid) {
  const all = (ids || []).filter(Boolean);
  let key = findKey(data, all);
  if (!key) {
    key = digitsOf(jid || all[0]);
    if (!key) return null;
    while (data.users[key] && !all.some((i) => digitsOf(i) === key)) key += '_';   // never reuse a stranger's key
  }
  const u = (data.users[key] ||= newUser(jid || all[0]));
  const pn = /@s\.whatsapp\.net$/.test(jid || '');
  if (jid && (pn || !u.jid)) u.jid = jid;
  for (const id of all) { const d = digitsOf(id); if (d && !data.idx[d]) data.idx[d] = key; }
  return key;
}

export const userOf = (data, key) => data.users[key] || null;
export const isFree = (u) => !u.partner;

// ── points ───────────────────────────────────────
export function breakdown(u, now = Date.now()) {
  const together = u.partner ? days(u.since, now) * PTS.day : 0;
  const kids = (u.kids || []).reduce((s, k) => s + days(k.since, now) * PTS.kidDay, 0);
  const msgs = (u.msgs || 0) * PTS.msg;
  const total = Math.max(0, (u.pts || 0) + together + kids + msgs);
  return { total, together, kids, msgs, events: u.pts || 0 };
}
export const points = (u, now = Date.now()) => breakdown(u, now).total;
export const fmtPts = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US', { maximumFractionDigits: 1 });

/** passive +0.1 per message — only people who are in some relationship earn it. */
export function countMessage(data, key) {
  const u = data.users[key];
  if (!u || !(u.partner || u.lovers.length || u.loverOf.length || u.kids.length || u.parents.length)) return false;
  u.msgs = (u.msgs || 0) + 1;
  return true;
}

// ── requests ─────────────────────────────────────
const purge = (data, now) => {
  for (const [to, p] of Object.entries(data.pending)) {
    if (now - p.at > REQUEST_TTL) { delete data.pending[to]; if (data.out[p.from] === to) delete data.out[p.from]; }
  }
};

/** Why a request is impossible right now (null = fine). */
function problem(data, type, from, to) {
  const f = data.users[from], t = data.users[to];
  if (!f || !t) return 'unknown';
  if (from === to) return 'self';
  switch (type) {
    case 'date':
      if (f.partner) return 'sender-taken';
      if (t.partner) return 't-taken';
      return null;
    case 'marry':
      if (f.partner && f.partner !== to) return 'sender-taken';
      if (t.partner && t.partner !== from) return 't-taken';
      if (f.partner === to && f.status === 'married') return 'already-married';
      return null;
    case 'lover':
      if (!f.partner) return 'need-partner';
      if (f.partner === to) return 'is-partner';
      if (f.lovers.includes(to)) return 'already';
      if (f.lovers.length >= MAX_LOVERS) return 'max';
      return null;
    case 'adopt':
      if (f.kids.length >= MAX_KIDS) return 'max';
      if (f.partner === to) return 'is-partner';
      if (f.parents.includes(to)) return 'is-parent';
      if (t.parents.length) return 'has-parents';
      if (f.kids.some((k) => k.key === to)) return 'already';
      return null;
    default: return 'unknown';
  }
}

export function sendRequest(data, type, from, to, now = Date.now(), extra = {}) {
  purge(data, now);
  const err = problem(data, type, from, to);
  if (err) return { ok: false, error: err };
  const open = data.pending[to];
  if (open && open.from !== from) return { ok: false, error: 'busy' };
  const prev = data.out[from];
  if (prev && prev !== to && data.pending[prev]?.from === from) delete data.pending[prev];   // one open request per sender
  data.pending[to] = { type, from, at: now, ...extra };
  data.out[from] = to;
  return { ok: true };
}

export function pendingFor(data, to, now = Date.now()) { purge(data, now); return data.pending[to] || null; }

export function cancelRequest(data, from, now = Date.now()) {
  purge(data, now);
  const to = data.out[from];
  if (!to || data.pending[to]?.from !== from) return { ok: false };
  const p = data.pending[to];
  delete data.pending[to]; delete data.out[from];
  return { ok: true, to, type: p.type };
}

export function refuseRequest(data, to, now = Date.now()) {
  const p = pendingFor(data, to, now);
  if (!p) return { ok: false, error: 'none' };
  delete data.pending[to]; if (data.out[p.from] === to) delete data.out[p.from];
  return { ok: true, type: p.type, from: p.from };
}

export function acceptRequest(data, to, now = Date.now()) {
  const p = pendingFor(data, to, now);
  if (!p) return { ok: false, error: 'none' };
  const err = problem(data, p.type, p.from, to);   // things may have changed while it was open
  delete data.pending[to]; if (data.out[p.from] === to) delete data.out[p.from];
  if (err) return { ok: false, error: err, type: p.type, from: p.from };
  const f = data.users[p.from], t = data.users[to];
  if (p.type === 'date') {
    f.partner = to; t.partner = p.from; f.status = t.status = 'dating'; f.since = t.since = now; f.marriedAt = t.marriedAt = 0;
  } else if (p.type === 'marry') {
    if (f.partner !== to) { f.partner = to; t.partner = p.from; f.since = t.since = now; }
    f.status = t.status = 'married'; f.marriedAt = t.marriedAt = now;
  } else if (p.type === 'lover') {
    f.lovers.push(to); t.loverOf.push(p.from);
  } else if (p.type === 'adopt') {
    f.kids.push({ key: to, since: now });
    t.parents = [p.from];
    if (f.partner && data.users[f.partner]) { data.users[f.partner].kids.push({ key: to, since: now }); t.parents.push(f.partner); }
  }
  return { ok: true, type: p.type, from: p.from, to };
}

/** a made-up child with a name (no consent needed). */
export function adoptName(data, key, rawName, now = Date.now()) {
  const u = data.users[key];
  if (!u) return { ok: false, error: 'unknown' };
  if (u.kids.length >= MAX_KIDS) return { ok: false, error: 'max' };
  const name = String(rawName || '').replace(/[@\n\r*_~`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
  if (!name) return { ok: false, error: 'name' };
  u.kids.push({ name, since: now });
  if (u.partner && data.users[u.partner]) data.users[u.partner].kids.push({ name, since: now });
  return { ok: true, name };
}

// ── ending things ────────────────────────────────
const unlink = (data, key, otherKey) => {
  const u = data.users[key]; if (!u) return;
  u.loverOf = u.loverOf.filter((k) => k !== otherKey);
  u.lovers = u.lovers.filter((k) => k !== otherKey);
};

/** ends dating/marriage: earned time points are kept, lovers are let go. */
export function breakup(data, key, now = Date.now()) {
  const u = data.users[key];
  if (!u?.partner) return { ok: false };
  const pk = u.partner, p = data.users[pk];
  const status = u.status, d = days(u.since, now);
  for (const x of [u, p]) {
    if (!x) continue;
    x.pts = (x.pts || 0) + d * PTS.day;
    for (const l of [...x.lovers]) unlink(data, l, x === u ? key : pk);
    x.lovers = [];
    x.partner = null; x.status = null; x.since = 0; x.marriedAt = 0;
  }
  return { ok: true, ex: pk, status, days: d };
}

export function removeLover(data, key, loverKey) {
  const u = data.users[key];
  if (!u || !u.lovers.includes(loverKey)) return { ok: false };
  u.lovers = u.lovers.filter((k) => k !== loverKey);
  unlink(data, loverKey, key);
  return { ok: true };
}

// ── kiss / hug ───────────────────────────────────
/**
 * What a kiss/hug means for the actor's relationship.
 * → { type:'none' } | { type:'partner', pts } | { type:'cheat', partner, lover:boolean, pts }
 */
export function affection(data, kind, actorKey, targetKey, now = Date.now()) {
  const a = data.users[actorKey];
  if (!a || !a.partner || !targetKey || actorKey === targetKey) return { type: 'none' };
  if (targetKey === a.partner) {
    const day = dayStamp(now);
    if (a.aff.day !== day) a.aff = { day, n: 0 };
    let gained = 0;
    if (a.aff.n < AFFECTION_CAP) { a.aff.n++; a.pts += PTS.affection; gained = PTS.affection; }
    return { type: 'partner', pts: gained };
  }
  if (a.kids.some((k) => k.key === targetKey) || a.parents.includes(targetKey)) return { type: 'none' };   // family
  if (kind !== 'kiss') return { type: 'none' };                                                             // a hug is not cheating
  a.pts += PTS.cheat;
  return { type: 'cheat', partner: a.partner, lover: a.lovers.includes(targetKey), pts: PTS.cheat };
}

// ── leaderboard ──────────────────────────────────
export function leaderboard(data, now = Date.now(), { keys = null, limit = 10 } = {}) {
  const rows = [];
  for (const [key, u] of Object.entries(data.users)) {
    if (keys && !keys.has(key)) continue;
    const total = points(u, now);
    if (total <= 0 && !u.partner && !u.kids.length) continue;   // brand-new couples show up even at 0 pts
    rows.push({ key, user: u, total });
  }
  return rows.sort((a, b) => b.total - a.total).slice(0, limit);
}

// ── couple of the day ────────────────────────────
/**
 * members: [{ key|null, jid }]  → [a, b] | null
 * A person who is dating/married only appears with their partner; everybody else is paired with another single.
 */
export function pickCouple(data, members, rand = Math.random) {
  const byKey = new Map(members.filter((m) => m.key).map((m) => [m.key, m]));
  const singles = []; const coupled = [];
  for (const m of members) {
    const u = m.key ? data.users[m.key] : null;
    if (u?.partner) { if (byKey.has(u.partner)) coupled.push(m); }
    else singles.push(m);
  }
  const pool = singles.length >= 2 ? [...coupled, ...singles] : coupled;
  if (!pool.length) return null;
  const a = pool[Math.floor(rand() * pool.length)];
  const au = a.key ? data.users[a.key] : null;
  if (au?.partner) return [a, byKey.get(au.partner)];
  const others = singles.filter((m) => m !== a);
  return [a, others[Math.floor(rand() * others.length)]];
}

// ── time helpers for .marrydaily ─────────────────
/** '7' '7:30' '07:00' '7am' '7:30pm' '19:30' → 'HH:MM' | null */
export function parseTime(text) {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(String(text || '').trim());
  if (!m) return null;
  let h = Number(m[1]); const min = Number(m[2] || 0); const ap = (m[3] || '').toLowerCase();
  if (min > 59) return null;
  if (ap) { if (h < 1 || h > 12) return null; h = (h % 12) + (ap === 'pm' ? 12 : 0); }
  if (h > 23) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** '+5' '-3' '+5:30' 'utc+5' 'gmt+5:30' → minutes | null */
export function parseOffset(text) {
  const m = /^(?:utc|gmt)?\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/i.exec(String(text || '').trim());
  if (!m) return null;
  const min = Number(m[2]) * 60 + Number(m[3] || 0);
  if (min > 14 * 60) return null;
  return m[1] === '-' ? -min : min;
}

/** { date:'YYYY-MM-DD', minutes } in the chosen zone (tz = minutes from UTC, null = this computer's own time). */
export function clockIn(now, tz) {
  if (tz === null || tz === undefined) {
    const d = new Date(now);
    return { date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, minutes: d.getHours() * 60 + d.getMinutes() };
  }
  const d = new Date(now + tz * 60000);
  return { date: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

/** Is the daily message due? Fires once per day, up to 2 hours late (e.g. the bot was restarting). */
export function dailyDue(cfg, now) {
  const [h, m] = cfg.time.split(':').map(Number);
  const c = clockIn(now, cfg.tz);
  if (cfg.last === c.date) return false;
  const diff = c.minutes - (h * 60 + m);
  return diff >= 0 && diff <= 120;
}
export { dayStamp, days as daysSince };
