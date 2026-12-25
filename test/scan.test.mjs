import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runScan } from '../scanner/scan.mjs';

const T1 = '2026-12-25T06:00:00.000Z';
const T2 = '2026-12-26T06:00:00.000Z';
const L = (o) => ({
  source: 'unstop', key: 'unstop-1', title: 'Codeathon', organiser: 'Karpagam Academy', city: 'Coimbatore', state: 'Tamil Nadu',
  mode: 'offline', kind: 'hackathon', start: null, end: null, dates: [{ at: '2027-01-10T18:29:00.000Z', from: 'site' }], payDate: null,
  fee: { min: null, max: null, unit: null, free: true, markedFree: false }, team: { min: 1, max: 4 }, prize: null, registrations: 5,
  eligibility: [], rounds: [], register: 'https://unstop.com/1', page: 'https://unstop.com/1', tnHint: false, updatedAt: null, missing: false, ...o,
});
const gives = (...ls) => async () => ls;
const start = (sources) => runScan({ sources, state: {}, previous: null, now: T1 });
const again = (a, sources, now = T2) => runScan({ sources, state: a.state, previous: a.output, now });

test('a failing site keeps its last good events', async () => {
  const a = await start({ unstop: gives(L()) });
  assert.equal(a.output.sources.unstop.ok, true);
  const b = await again(a, { unstop: async () => { throw new Error('503'); } });
  assert.equal(b.output.events.length, 1);
  assert.deepEqual(b.output.events[0].notListedOn, []);
  assert.equal(b.output.sources.unstop.ok, false);
  assert.equal(b.output.sources.unstop.lastGood, T1);
  assert.match(b.output.sources.unstop.error, /503/);
  assert.equal(b.output.events[0].lastChecked, T1);
});

test('an event that leaves a listing stays until it is over', async () => {
  const other = L({ key: 'unstop-2', title: 'Other', organiser: 'Loyola' });
  const a = await start({ unstop: gives(L({ end: '2027-02-01T10:00:00.000Z' }), other) });
  const b = await again(a, { unstop: gives(other) });
  assert.equal(b.output.events.length, 2);
  assert.deepEqual(b.output.events.find((e) => e.title === 'Codeathon').notListedOn, ['unstop']);
  const c = await again(b, { unstop: gives(other) }, '2027-01-20T06:00:00.000Z');
  assert.deepEqual(c.output.events.find((e) => e.title === 'Codeathon').notListedOn, []);
  const d = await again(c, { unstop: gives(other) }, '2027-02-03T06:00:00.000Z');
  assert.equal(d.output.events.some((e) => e.title === 'Codeathon'), false);
});

test('a moved deadline and a new fee are recorded once', async () => {
  const a = await start({ unstop: gives(L()) });
  const moved = L({ dates: [{ at: '2027-01-15T18:29:00.000Z', from: 'site' }], fee: { min: 200, max: 200, unit: 'team', free: false, markedFree: false } });
  const b = await again(a, { unstop: gives(moved) });
  assert.deepEqual(b.output.events[0].changes, [
    { at: T2, field: 'deadline', source: 'unstop', from: '2027-01-10T18:29:00.000Z', to: '2027-01-15T18:29:00.000Z' },
    { at: T2, field: 'fee', source: null, from: 0, to: 200 },
  ]);
  const c = await again(b, { unstop: gives(moved) }, '2026-12-27T06:00:00.000Z');
  assert.equal(c.output.events[0].changes.length, 2);
});

test('id and first-seen survive a second site listing the event', async () => {
  const kaf = L({ source: 'knowafest', key: 'knowafest-codeathon', register: 'https://forms.gle/x' });
  const a = await start({ unstop: gives(), knowafest: gives(kaf) });
  assert.equal(a.output.events[0].firstSeen, null); // first ever run: nothing is "new"
  const b = await again(a, { unstop: gives(L()), knowafest: gives(kaf) });
  assert.equal(b.output.events.length, 1);
  assert.equal(b.output.events[0].id, 'knowafest-codeathon');
  assert.equal(b.output.events[0].firstSeen, null);
  const c = await again(b, { unstop: gives(L(), L({ key: 'unstop-9', title: 'Brand New', organiser: 'Loyola' })), knowafest: gives(kaf) });
  assert.equal(c.output.events.find((e) => e.title === 'Brand New').firstSeen, T2);
});

test('outside Tamil Nadu only big hackathons are kept', async () => {
  const out = { state: 'Kerala', city: 'Kochi' };
  const { output } = await start({ unstop: gives(
    L({ ...out, key: 'a', title: 'Small Hack' }),
    L({ ...out, key: 'b', title: 'Prize Hack', prize: 200000 }),
    L({ ...out, key: 'c', title: 'Crowd Hack', registrations: 2000 }),
    L({ ...out, key: 'd', title: 'Big Quiz', kind: 'competition', registrations: 9000 }),
  ) });
  assert.deepEqual(output.events.map((e) => e.title).sort(), ['Crowd Hack', 'Prize Hack']);
});

test('a site that works for the first time does not flood the list with "new"', async () => {
  const a = await runScan({ sources: { unstop: gives(L()), knowafest: async () => { throw new Error('404'); } }, state: {}, previous: null, now: T1 });
  const b = await again(a, { unstop: gives(L()), knowafest: gives(L({ source: 'knowafest', key: 'knowafest-z', title: 'Zeta', organiser: 'Loyola' })) });
  assert.equal(b.output.events.find((e) => e.title === 'Zeta').firstSeen, null);
});
