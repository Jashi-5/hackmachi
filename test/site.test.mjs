import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  today, daysLeft, live, closesText, feeText, teamText, matches, entriesFor, monthGrid, calendarUrl, isNew, movedNote, nextStep, payBy, findSaved, eventWhen, rangeText,
} from '../site/logic.js';

const NOW = Date.parse('2026-12-25T06:00:00Z');
const ist = (s) => new Date(`${s}:00+05:30`).toISOString();
const E = (o) => ({
  id: 'a', keys: ['a'], title: 'HackNexus’27', organiser: 'KPR', city: 'Coimbatore', state: 'Tamil Nadu', inTN: true, mode: 'offline', kind: 'hackathon',
  start: ist('2027-02-05T10:00'), end: ist('2027-02-06T12:00'), allDates: [], datesDiffer: false,
  payBy: null, fee: { min: 599, max: 599, unit: 'person', free: false }, feeNote: null, team: { min: 2, max: 4 }, rounds: [], links: [], firstSeen: null, changes: [], ...o,
});
const d = (source, at, day) => ({ source, from: 'site', at: ist(at), day });

test('days are Indian days', () => {
  assert.equal(today(Date.parse('2026-12-25T19:00:00Z')), '2026-12-26');
  assert.equal(daysLeft('2026-12-26', NOW), 1);
});

test('live deadline moves on when an earlier date passes, even with old data', () => {
  const e = E({ allDates: [d('knowafest', '2026-12-13T23:59', '2026-12-13'), d('unstop', '2026-12-26T23:57', '2026-12-26')] });
  assert.deepEqual([live(e, NOW).day, live(e, NOW).open], ['2026-12-26', true]);
  assert.equal(live(e, Date.parse('2026-12-27T06:00:00Z')).open, false);
  assert.deepEqual(live(E({}), NOW), { at: null, day: null, open: true });
  assert.equal(live(E({ end: '2026-12-20T00:00:00Z', start: null }), NOW).open, false);
});

test('closing time reads naturally, midnight included', () => {
  assert.equal(closesText({ at: ist('2026-12-26T23:57'), day: '2026-12-26' }), 'Closes 11:57 PM');
  assert.equal(closesText({ at: ist('2027-01-27T00:00'), day: '2027-01-26' }), 'Closes at midnight');
});

test('fee text gives the team total only when the unit is known', () => {
  assert.equal(feeText(E({}).fee, 4), '₹599 per person, ₹2,396 for 4');
  assert.equal(feeText(E({}).fee, null), '₹599 per person');
  assert.equal(feeText({ min: 149, max: 199, unit: 'person', free: false }, 2), '₹149 to ₹199 per person, up to ₹398 for 2');
  assert.equal(feeText({ min: 1000, max: 1000, unit: 'team', free: false }, 4), '₹1,000 per team');
  assert.equal(feeText({ min: 400, max: 400, unit: null, free: false }, 4), '₹400, check if per person or team');
  assert.equal(feeText({ min: null, max: null, unit: null, free: true }, 4), 'Free');
  assert.equal(feeText({ min: null, max: null, unit: null, free: false }, 4), 'Paid, amount not given');
  assert.equal(feeText({ min: null, max: null, unit: null, free: null }, 4), 'Fee not given');
  assert.equal(teamText({ min: 2, max: 4 }), 'Team of 2 to 4');
  assert.equal(teamText({ min: 1, max: 1 }), 'Solo');
  assert.equal(teamText({ min: null, max: 3 }), 'Team of up to 3');
  assert.equal(teamText({ min: null, max: null }), 'Team size not given');
});

test('filters', () => {
  const e = E({ allDates: [d('unstop', '2026-12-30T23:59', '2026-12-30')] });
  const ok = (f) => matches(e, { scope: 'tn', ...f }, NOW);
  assert.equal(ok({}), true);
  assert.equal(ok({ scope: 'other' }), false);
  assert.equal(ok({ team: 5 }), false);
  assert.equal(ok({ team: 3 }), true);
  assert.equal(matches({ ...e, team: { min: null, max: null } }, { scope: 'tn', team: 5 }, NOW), true); // unknown is not hidden
  assert.equal(ok({ fee: 'free' }), false);
  assert.equal(ok({ week: true }), true);
  assert.equal(matches({ ...e, allDates: [d('unstop', '2027-01-09T23:59', '2027-01-09')] }, { scope: 'tn', week: true }, NOW), false);
  assert.equal(ok({ city: 'Chennai' }), false);
  assert.equal(ok({ mode: 'online' }), false);
  assert.equal(ok({ q: 'kpr' }), true);
  assert.equal(matches(E({ kind: 'competition' }), { scope: 'other' }, NOW), true);
  assert.equal(matches(E({ inTN: false }), { scope: 'big' }, NOW), true);
});

test('calendar entries: deadline, own payment date, rounds and each event day', () => {
  const e = E({
    allDates: [d('unstop', '2027-01-20T12:00', '2027-01-20')], payBy: { at: ist('2027-01-20T12:00'), day: '2027-01-20', label: 'assumed' },
    rounds: [{ title: 'PPT', start: ist('2027-01-01T00:00'), end: ist('2027-01-20T12:00') }, { title: 'Review', start: ist('2027-01-22T00:00'), end: ist('2027-01-25T23:59') }, { title: 'Final', start: ist('2027-02-05T10:00'), end: ist('2027-02-06T12:00') }],
  });
  const list = (mine) => entriesFor(e, mine, NOW).map((x) => `${x.type} ${x.day}`);
  assert.deepEqual(list(null), ['register 2027-01-20', 'round 2027-01-25', 'event 2027-02-05', 'event 2027-02-06']);
  assert.ok(list({ status: 'registered', payDate: '2027-01-23' }).includes('pay 2027-01-23'));
  assert.deepEqual(payBy(e, { payDate: '2027-01-23' }, NOW), { day: '2027-01-23', label: 'set by you' });
  assert.equal(payBy(e, null, NOW).label, 'assumed');
});

test('month grid starts on Monday and covers whole weeks', () => {
  const g = monthGrid('2027-01');
  assert.equal(g[0], '2026-12-28');
  assert.equal(g.length % 7, 0);
  assert.equal(g.at(-1), '2027-01-31');
});

test('Google Calendar link carries the time in UTC and the register link', () => {
  const u = new URL(calendarUrl({ title: 'Register: A & B', start: '2027-01-20T05:30:00Z', end: '2027-01-20T06:30:00Z', details: 'https://forms.gle/x' }));
  assert.equal(u.host, 'calendar.google.com');
  assert.equal(u.searchParams.get('dates'), '20270120T053000Z/20270120T063000Z');
  assert.equal(u.searchParams.get('text'), 'Register: A & B');
});

test('new and moved labels', () => {
  assert.equal(isNew(E({ firstSeen: '2026-12-24T00:00:00Z' }), NOW), true);
  assert.equal(isNew(E({ firstSeen: '2026-12-20T00:00:00Z' }), NOW), false);
  assert.equal(isNew(E({}), NOW), false);
  const c = { at: '2026-12-24T00:00:00Z', field: 'deadline', source: 'unstop', from: ist('2026-12-28T23:59'), to: ist('2027-01-05T23:00') };
  assert.equal(movedNote(E({ changes: [c] }), NOW), 'Unstop moved the deadline from 28 Dec to 5 Jan');
  assert.equal(movedNote(E({ changes: [{ ...c, at: '2026-12-01T00:00:00Z' }] }), NOW), null);
});

test('My list says what to do next', () => {
  const e = E({ allDates: [d('unstop', '2027-01-20T12:00', '2027-01-20')], payBy: { day: '2027-01-20', label: 'assumed' } });
  assert.deepEqual(nextStep(e, { status: 'saved' }, NOW), { text: 'Register', day: '2027-01-20' });
  assert.deepEqual(nextStep(e, { status: 'registered', payDate: '2027-01-23' }, NOW), { text: 'Pay', day: '2027-01-23' });
  assert.deepEqual(nextStep(e, { status: 'registered' }, NOW), { text: 'Pay (date assumed)', day: '2027-01-20' });
  assert.deepEqual(nextStep({ ...e, fee: { free: true } , payBy: null }, { status: 'registered' }, NOW), { text: 'Event starts', day: '2027-02-05' });
  assert.deepEqual(nextStep(e, { status: 'paid' }, NOW), { text: 'Event starts', day: '2027-02-05' });
  assert.deepEqual(nextStep(e, { status: 'saved' }, Date.parse('2027-01-21T06:00:00Z')), { text: 'Registration has closed', day: null });
});

test('a saved event is found again after its id changes', () => {
  const mine = { 'knowafest-x': { status: 'saved' } };
  assert.equal(findSaved(E({ id: 'unstop-1', keys: ['unstop-1', 'knowafest-x'] }), mine), 'knowafest-x');
  assert.equal(findSaved(E({}), mine), null);
});

test('when the event happens: exact days, a window from its rounds, or unknown', () => {
  assert.deepEqual(eventWhen(E({})), { first: '2027-02-05', last: '2027-02-06', exact: true });
  // ending at 00:00 means the night before
  assert.equal(eventWhen(E({ end: ist('2027-02-07T00:00') })).last, '2027-02-06');
  const rounds = [{ title: 'Quiz', start: ist('2026-12-14T10:00'), end: ist('2027-02-12T23:59') }, { title: 'Pitch', start: ist('2026-12-20T10:00'), end: null }];
  assert.deepEqual(eventWhen(E({ start: null, end: null, rounds })), { first: '2026-12-14', last: '2027-02-12', exact: false });
  assert.equal(eventWhen(E({ start: null, end: null })), null);
  assert.equal(rangeText('2027-02-05', '2027-02-06'), '5–6 Feb');
  assert.equal(rangeText('2027-01-30', '2027-02-02'), '30 Jan – 2 Feb');
  assert.equal(rangeText('2027-02-05', '2027-02-05'), '5 Feb');
});
