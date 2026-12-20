import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../lib/love-core.js';

const DAY = L.DAY;
const mk = () => {
  const d = L.emptyData();
  const k = {};
  for (const n of ['a', 'b', 'c', 'd', 'e']) k[n] = L.register(d, [`${n === 'a' ? 1111 : n === 'b' ? 2222 : n === 'c' ? 3333 : n === 'd' ? 4444 : 5555}@s.whatsapp.net`], `${n === 'a' ? 1111 : n === 'b' ? 2222 : n === 'c' ? 3333 : n === 'd' ? 4444 : 5555}@s.whatsapp.net`);
  return { d, k };
};

test('same person by LID and phone number is one record', () => {
  const d = L.emptyData();
  const k1 = L.register(d, ['9230001@s.whatsapp.net', '555@lid'], '9230001@s.whatsapp.net');
  const k2 = L.register(d, ['555@lid'], '555@lid');
  assert.equal(k1, k2);
  assert.equal(d.users[k1].jid, '9230001@s.whatsapp.net');
});

test('date → accept → refuse / cancel / busy rules', () => {
  const { d, k } = mk(); const t0 = 1_000_000;
  assert.equal(L.sendRequest(d, 'date', k.a, k.a, t0).error, 'self');
  assert.ok(L.sendRequest(d, 'date', k.a, k.b, t0).ok);
  assert.equal(L.sendRequest(d, 'date', k.c, k.b, t0).error, 'busy');
  assert.ok(L.cancelRequest(d, k.a, t0).ok);
  assert.ok(L.sendRequest(d, 'date', k.c, k.b, t0).ok);
  assert.ok(L.refuseRequest(d, k.b, t0).ok);
  assert.equal(L.acceptRequest(d, k.b, t0).error, 'none');
  assert.ok(L.sendRequest(d, 'date', k.a, k.b, t0).ok);
  const r = L.acceptRequest(d, k.b, t0);
  assert.ok(r.ok);
  assert.equal(d.users[k.a].partner, k.b); assert.equal(d.users[k.b].status, 'dating');
  assert.equal(L.sendRequest(d, 'date', k.a, k.c, t0).error, 'sender-taken');
  assert.equal(L.sendRequest(d, 'date', k.c, k.a, t0).error, 't-taken');
});

test('requests expire', () => {
  const { d, k } = mk();
  L.sendRequest(d, 'date', k.a, k.b, 0);
  assert.equal(L.acceptRequest(d, k.b, L.REQUEST_TTL + 1).error, 'none');
});

test('marry upgrades dating, or starts a marriage between two free people', () => {
  const { d, k } = mk(); const t0 = 0;
  L.sendRequest(d, 'date', k.a, k.b, t0); L.acceptRequest(d, k.b, t0);
  assert.ok(L.sendRequest(d, 'marry', k.a, k.b, t0 + DAY).ok);
  L.acceptRequest(d, k.b, t0 + DAY);
  assert.equal(d.users[k.a].status, 'married'); assert.equal(d.users[k.a].since, t0);   // days together keep counting
  assert.equal(L.sendRequest(d, 'marry', k.a, k.b, t0).error, 'already-married');
  assert.ok(L.sendRequest(d, 'marry', k.c, k.d, t0).ok); assert.ok(L.acceptRequest(d, k.d, t0).ok);
  assert.equal(d.users[k.c].status, 'married');
});

test('points: +10/day together, +2/day per kid, +0.1 per message, kiss +1 (capped), cheating −3', () => {
  const { d, k } = mk(); const t0 = 0;
  L.sendRequest(d, 'date', k.a, k.b, t0); L.acceptRequest(d, k.b, t0);
  L.adoptName(d, k.a, 'Tom', t0);                           // both parents get the kid
  assert.equal(d.users[k.b].kids.length, 1);
  const t3 = 3 * DAY;
  assert.equal(L.points(d.users[k.a], t3), 3 * 10 + 3 * 2);
  for (let i = 0; i < 10; i++) L.countMessage(d, k.a);
  assert.equal(Math.round(L.points(d.users[k.a], t3) * 10) / 10, 37);
  assert.equal(L.countMessage(d, k.e), false);              // not in any relationship → no passive points
  for (let i = 0; i < 12; i++) L.affection(d, 'kiss', k.a, k.b, t3);   // cap 10 per day
  assert.equal(d.users[k.a].pts, 10);
  const r = L.affection(d, 'kiss', k.a, k.c, t3);
  assert.deepEqual([r.type, r.pts, r.partner], ['cheat', -3, k.b]);
  assert.equal(d.users[k.a].pts, 7);
  assert.equal(L.affection(d, 'hug', k.a, k.c, t3).type, 'none');       // a hug is not cheating
  assert.equal(L.affection(d, 'kiss', k.e, k.c, t3).type, 'none');      // singles: nothing special
});

test('lover needs a partner and is cheating target; kids are family', () => {
  const { d, k } = mk();
  assert.equal(L.sendRequest(d, 'lover', k.a, k.c, 0).error, 'need-partner');
  L.sendRequest(d, 'date', k.a, k.b, 0); L.acceptRequest(d, k.b, 0);
  assert.ok(L.sendRequest(d, 'lover', k.a, k.c, 0).ok); assert.ok(L.acceptRequest(d, k.c, 0).ok);
  assert.equal(L.affection(d, 'kiss', k.a, k.c, 0).lover, true);
  L.sendRequest(d, 'adopt', k.a, k.d, 0); L.acceptRequest(d, k.d, 0);
  assert.deepEqual(d.users[k.d].parents, [k.a, k.b]);
  assert.equal(L.affection(d, 'kiss', k.a, k.d, 0).type, 'none');
  assert.equal(L.sendRequest(d, 'adopt', k.e, k.d, 0).error, 'has-parents');
});

test('breakup keeps earned points, frees both and drops lovers', () => {
  const { d, k } = mk();
  L.sendRequest(d, 'date', k.a, k.b, 0); L.acceptRequest(d, k.b, 0);
  L.sendRequest(d, 'lover', k.a, k.c, 0); L.acceptRequest(d, k.c, 0);
  const r = L.breakup(d, k.a, 4 * DAY);
  assert.ok(r.ok); assert.equal(r.days, 4);
  assert.equal(d.users[k.a].partner, null); assert.equal(d.users[k.b].partner, null);
  assert.equal(d.users[k.c].loverOf.length, 0); assert.equal(d.users[k.a].lovers.length, 0);
  assert.equal(L.points(d.users[k.a], 9 * DAY), 40);
  assert.equal(L.breakup(d, k.a, 0).ok, false);
});

test('leaderboard: top 10, filterable to a group', () => {
  const { d, k } = mk();
  L.sendRequest(d, 'date', k.a, k.b, 0); L.acceptRequest(d, k.b, 0);
  L.adoptName(d, k.a, 'Zoe', 0);
  const rows = L.leaderboard(d, 5 * DAY);
  assert.equal(rows.length, 2);
  assert.equal(L.leaderboard(d, 5 * DAY, { keys: new Set([k.b]) }).length, 1);
});

test('couple of the day: dating people only with their partner', () => {
  const { d, k } = mk();
  L.sendRequest(d, 'date', k.a, k.b, 0); L.acceptRequest(d, k.b, 0);
  const members = ['a', 'b', 'c', 'd', 'e'].map((n) => ({ key: k[n], jid: n }));
  for (let i = 0; i < 200; i++) {
    const [x, y] = L.pickCouple(d, members);
    const set = new Set([x.jid, y.jid]);
    assert.notEqual(x, y);
    if (set.has('a') || set.has('b')) assert.deepEqual([...set].sort(), ['a', 'b']);
  }
  const solo = L.emptyData();
  assert.equal(L.pickCouple(solo, [{ key: null, jid: 'x' }]), null);
});

test('marrydaily time parsing and due logic', () => {
  assert.equal(L.parseTime('7:00'), '07:00'); assert.equal(L.parseTime('7pm'), '19:00'); assert.equal(L.parseTime('12am'), '00:00');
  assert.equal(L.parseTime('25:00'), null); assert.equal(L.parseTime('abc'), null);
  assert.equal(L.parseOffset('+5'), 300); assert.equal(L.parseOffset('utc-3:30'), -210); assert.equal(L.parseOffset('+99'), null);
  const at = Date.UTC(2026, 11, 16, 7, 5);                    // 07:05 UTC
  const cfg = { time: '07:00', tz: 0, last: '' };
  assert.equal(L.dailyDue(cfg, at), true);
  assert.equal(L.dailyDue({ ...cfg, last: '2026-12-16' }, at), false);
  assert.equal(L.dailyDue({ ...cfg, time: '08:00' }, at), false);
  assert.equal(L.dailyDue({ ...cfg, time: '04:00' }, at), false);   // more than 2 h late → skipped
});
