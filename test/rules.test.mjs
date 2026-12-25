import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  istDay, parseDate, textDeadlines, textPayDate, textFee, pickDeadline, safeUrl,
  isTN, titleKey, sameEvent, mergeListings, textEventDays,
} from '../scanner/rules.mjs';

const NOW = '2026-12-25T06:00:00.000Z';
const ist = (s) => new Date(`${s}:00+05:30`).toISOString();

test('istDay uses Indian time and gives midnight to the day before', () => {
  assert.deepEqual(istDay('2027-01-26T18:30:00Z'), { day: '2027-01-26', midnight: true });
  assert.equal(istDay('2026-12-28T18:29:00Z').day, '2026-12-28');
});

test('parseDate reads the formats colleges use', () => {
  assert.equal(parseDate('29th December 2026'), ist('2026-12-29T23:59'));
  assert.equal(parseDate('December 31st, 2026'), ist('2026-12-31T23:59'));
  assert.equal(parseDate('31.01.2027'), ist('2027-01-31T23:59'));
  assert.equal(parseDate('25 DEC 2026'), ist('2026-12-25T23:59'));
  assert.equal(parseDate('28 December 2026 (6:00 PM IST)'), ist('2026-12-28T18:00'));
  assert.equal(parseDate('30th Dec'), null);
  assert.equal(parseDate('31.02.2027'), null);
});

test('textDeadlines finds registration deadlines only', () => {
  const at = (t) => textDeadlines(t);
  assert.deepEqual(at('Registration Deadline: 18 January 2027'), [ist('2027-01-18T23:59')]);
  assert.deepEqual(at('Last Date for Registration: 20.12.2026 Fees'), [ist('2026-12-20T23:59')]);
  assert.deepEqual(at('Last Date to Apply: 31 December 2026'), [ist('2026-12-31T23:59')]);
  assert.deepEqual(at('Registration deadline / Important dates 29th December 2026'), [ist('2026-12-29T23:59')]);
  assert.deepEqual(at('**Registration Deadline:** 18 January 2027'), [ist('2027-01-18T23:59')]);
  assert.deepEqual(at('Registration deadline / Important dates Day 1 – 28 January 2027'), []);
  assert.deepEqual(at('Project Proposal (PPT) Submission Deadline 3 February 2027'), []);
  assert.deepEqual(at('Abstract submission last date: 10 February 2027'), []);
  assert.deepEqual(at('Registration deadline: 30th Dec'), []);
});

test('textPayDate finds a published payment date', () => {
  assert.equal(textPayDate('Payment deadline: 10 January 2027'), ist('2027-01-10T23:59'));
  assert.equal(textPayDate('Registration Deadline: 10 January 2027'), null);
});

test('textFee reads amount and unit, never the prize', () => {
  assert.deepEqual(textFee('Registration Fee: ₹599 per person'), { min: 599, max: 599, unit: 'person' });
  assert.deepEqual(textFee('Registration Fee: ₹1000 per team'), { min: 1000, max: 1000, unit: 'team' });
  const v = textFee('Registration fee SNMV students: ₹149 Students from other colleges: ₹199 Spot');
  assert.deepEqual([v.min, v.max], [149, 199]);
  assert.equal(textFee('Prize pool: ₹30,000'), null);
  assert.equal(textFee('No registration fee. Prize pool: ₹30,000'), null);
});

test('pickDeadline shows the earliest date that has not passed', () => {
  const d = (...a) => a.map((at) => ({ at: ist(at) }));
  assert.equal(pickDeadline(d('2026-12-18T23:59', '2027-01-18T23:59', '2027-01-18T12:00'), NOW).day, '2027-01-18');
  assert.equal(pickDeadline(d('2027-01-20T12:00', '2027-01-27T00:00'), NOW).day, '2027-01-20');
  assert.equal(pickDeadline(d('2026-12-13T23:59', '2026-12-26T23:57'), NOW).day, '2026-12-26');
  assert.equal(pickDeadline(d('2026-12-13T23:59', '2026-12-20T23:57'), NOW).day, '2026-12-20');
  assert.equal(pickDeadline([], NOW), null);
});

test('safeUrl keeps web links only', () => {
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('not a link'), null);
  assert.equal(safeUrl('https://forms.gle/abc'), 'https://forms.gle/abc');
});

let n = 0;
const L = (o) => ({
  source: 'unstop', key: `k${++n}`, title: 'X', organiser: null, city: null, state: null, mode: 'offline',
  kind: 'hackathon', start: null, end: null, dates: [], payDate: null,
  fee: { min: null, max: null, unit: null, free: null }, team: { min: null, max: null }, prize: null,
  registrations: null, eligibility: [], rounds: [], register: null, page: null, tnHint: false, missing: false, ...o,
});
const site = (s) => [{ at: ist(s), from: 'site' }];

test('titleKey ignores years and the word hackathon, keeps editions', () => {
  assert.equal(titleKey('DATAXSCAPE 2.0 2027'), titleKey('Dataxscape 2.0'));
  assert.equal(titleKey('HackNexus’27'), titleKey('Hacknexus 2027'));
  assert.notEqual(titleKey('Hacksprint 2.0'), titleKey('Hacksprint 3.0'));
});

test('isTN uses the state first, then the place or college', () => {
  assert.equal(isTN(L({ state: 'Tamil Nadu' })), true);
  assert.equal(isTN(L({ state: 'Kerala', organiser: 'Salem College' })), false);
  assert.equal(isTN(L({ organiser: 'Rajalakshmi Engineering College (REC), Chennai' })), true);
  assert.equal(isTN(L({ organiser: 'Acme' })), false);
});

test('the same event on two sites becomes one', () => {
  const a = L({ title: 'DATAXSCAPE 2.0', organiser: 'Panimalar Engineering College (PEC), Chennai', city: 'Thiruvallur', state: 'Tamil Nadu', dates: site('2026-12-26T23:57'), register: 'https://unstop.com/a' });
  const b = L({ source: 'knowafest', title: 'DATAXSCAPE 2.0 2027', organiser: 'Panimalar Engineering College', city: 'Chennai', state: 'Tamil Nadu', dates: site('2026-12-13T23:59'), register: 'https://forms.gle/b' });
  const [e, ...rest] = mergeListings([a, b], NOW);
  assert.equal(rest.length, 0);
  assert.equal(e.deadline.day, '2026-12-26');
  assert.equal(e.status, 'open');
  assert.equal(e.datesDiffer, true);
  assert.deepEqual(e.links.map((l) => l.register).sort(), ['https://forms.gle/b', 'https://unstop.com/a']);
});

test('same name at two colleges stays separate', () => {
  const a = L({ title: 'Ideathon', organiser: 'Loyola College, Chennai', city: 'Chennai', state: 'Tamil Nadu', dates: site('2027-01-10T23:59') });
  const b = L({ source: 'knowafest', title: 'Ideathon', organiser: 'Panimalar Engineering College', city: 'Chennai', state: 'Tamil Nadu', dates: site('2027-01-20T23:59') });
  assert.equal(sameEvent(a, b), false);
  assert.equal(mergeListings([a, b], NOW).length, 2);
});

test('sub-events of one fest on one site stay separate', () => {
  const o = { organiser: 'NIT Tiruchirappalli', state: 'Tamil Nadu', dates: site('2026-12-31T23:59') };
  assert.equal(sameEvent(L({ ...o, title: "Ingenium PRAGYAN'27 - Hardware Hackathon" }), L({ ...o, title: "Ingenium PRAGYAN'27 - Software Hackathon" })), false);
});

test('a listing with no place joins the one that has it', () => {
  const a = L({ title: 'Hacksprint 3.0', organiser: 'Karpagam Academy of Higher Education', city: 'Coimbatore', state: 'Tamil Nadu', dates: site('2026-12-28T23:59') });
  const b = L({ source: 'devfolio', title: 'Hacksprint 3.0', dates: site('2026-12-28T23:59') });
  const out = mergeListings([a, b], NOW);
  assert.equal(out.length, 1);
  assert.equal(out[0].inTN, true);
  assert.equal(out[0].datesDiffer, false);
});

test('a listed fee beats a free flag, and payment date is labelled', () => {
  const a = L({ title: 'Kairos 2027', organiser: 'Sathyabama', state: 'Tamil Nadu', dates: site('2027-01-05T23:00'), fee: { min: null, max: null, unit: null, free: true } });
  const b = L({ source: 'knowafest', title: 'KAIROS 2027', organiser: 'Sathyabama Institute', state: 'Tamil Nadu', dates: site('2027-01-05T23:59'), fee: { min: 400, max: 400, unit: null, free: false } });
  const [e] = mergeListings([a, b], NOW);
  assert.equal(e.fee.free, false);
  assert.equal(e.fee.max, 400);
  assert.match(e.feeNote, /free on Unstop/i);
  assert.equal(e.payBy.label, 'assumed');
  assert.equal(e.payBy.day, '2027-01-05');
  assert.equal(mergeListings([a], NOW)[0].payBy, null);
  const [p] = mergeListings([{ ...b, payDate: ist('2027-01-10T23:59') }], NOW);
  assert.deepEqual([p.payBy.label, p.payBy.day], ['published', '2027-01-10']);
});

test('similar names with different event days or far-apart deadlines stay separate', () => {
  const kaf = L({ source: 'knowafest', title: 'HackNexus’27', organiser: 'KPR Institute', city: 'Coimbatore', state: 'Tamil Nadu', start: ist('2027-02-05T09:00'), dates: site('2027-01-20T12:00') });
  const dev = L({ source: 'devfolio', title: 'Hack Nexus 2027', start: ist('2027-01-24T09:00'), dates: site('2026-12-31T23:59') });
  assert.equal(sameEvent(kaf, dev), false);
  assert.equal(sameEvent({ ...kaf, start: null }, { ...dev, start: null }), false);
  assert.equal(sameEvent(kaf, { ...dev, dates: kaf.dates }), false);
});

test('fee wording found on real pages', () => {
  assert.deepEqual(textFee('participants are charged ₹500 per person, as stated'), { min: 500, max: 500, unit: 'person' });
  assert.deepEqual(textFee('Registration Fees Free for First Round 1 199 Rs Per Head For Finalists'), { min: 199, max: 199, unit: 'person' });
  assert.deepEqual(textFee('Registration Fees Rs.375 (Per participant) Max of 4 per teams'), { min: 375, max: 375, unit: 'person' });
  assert.deepEqual(textFee('Registration Fee: Level - 1: 100/- Level - 2: 300/- Explore'), { min: 100, max: 300, unit: null });
});

test('in a "date – label" timeline the next line\'s date is not the deadline', () => {
  assert.deepEqual(textDeadlines('5 January 2027 – Registration closes 22 January 2027 – Hackathon'), []);
  assert.deepEqual(textDeadlines('24 January 2027: Registration Closes 30 January 2027: PPT'), []);
});

test('event days written in a description', () => {
  const days = (s) => { const d = textEventDays(s); return d && [d.start, d.end]; };
  const span = (a, b) => [new Date(`${a}T00:00:00+05:30`).toISOString(), new Date(`${b}T23:59:00+05:30`).toISOString()];
  assert.deepEqual(days('Date: 29 January 2027 Venue: KPR'), span('2027-01-29', '2027-01-29'));
  assert.deepEqual(days('Event Details: Date: 15–18 January 2027 Mode: Online'), span('2027-01-15', '2027-01-18'));
  assert.deepEqual(days('Date: 11th–13th February 2027 Venue'), span('2027-02-11', '2027-02-13'));
  assert.deepEqual(days('Hackathon Date: Sunday, 3 January 2027 Mode'), span('2027-01-03', '2027-01-03'));
  assert.deepEqual(days('Grand Finale: 16 to 17 January 2027 Results: 17 January 2027'), span('2027-01-16', '2027-01-17'));
  assert.deepEqual(days('24-Hour Hackathon Dates: 26–27 February 2027 (Tentative)'), span('2027-02-26', '2027-02-27'));
  assert.deepEqual(days('Event dates: 30 January 2027 to 2 February 2027'), span('2027-01-30', '2027-02-02'));
  // the final is the event; the online qualifier is a round
  assert.deepEqual(days('Online CTF: Dates: 26–27 December 2026. Onsite Finale: Dates: 23–24 January 2027 Top 30'), span('2027-01-23', '2027-01-24'));
  // other dates are not the event
  for (const s of ['Registration Date: 4 January 2027', 'Last date: 4 January 2027', 'Submission dates: 1 January 2027', 'Registration end date: 4 January 2027',
    'Important Dates Hackathon Dates: Tentatively after 15 December 2026', 'Dates: 15 December – 20 January', 'Results: 17 January 2027', 'Date: 31 February 2027', '']) assert.equal(days(s), null, s);
});
