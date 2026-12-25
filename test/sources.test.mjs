import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseUnstop, parseKnowafest, parseDevfolio, knowafestLinks, knowafestList } from '../scanner/sources.mjs';
import { istDay, isTN, mergeListings } from '../scanner/rules.mjs';

const read = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const json = (f) => JSON.parse(read(f));
const days = (l, from) => l.dates.filter((d) => d.from === from).map((d) => istDay(d.at).day);

test('Unstop: HackNexus has its fee from the detail record and a midnight deadline', () => {
  const { item, detail } = json('unstop-hacknexus.json');
  const l = parseUnstop(item, detail);
  assert.equal(l.key, 'unstop-1825823');
  assert.equal(l.kind, 'hackathon');
  assert.deepEqual([l.city, l.state], ['Coimbatore', 'Tamil Nadu']);
  assert.deepEqual(days(l, 'site'), ['2027-01-26']);
  assert.deepEqual(l.fee, { min: 599, max: 599, unit: 'person', free: false, markedFree: false });
  assert.deepEqual(l.team, { min: 2, max: 4 });
  assert.equal(l.prize, 22500);
  assert.match(l.register, /^https:\/\/unstop\.com\/hackathons\/hacknexus27/);
});

test('Unstop: Kairos is marked free but its text lists a fee', () => {
  const { item, detail } = json('unstop-kairos.json');
  const l = parseUnstop(item, detail);
  assert.equal(l.fee.max, 400);
  assert.equal(l.fee.free, false);
  assert.equal(l.fee.markedFree, true);
  assert.match(mergeListings([l], '2026-12-25T06:00:00Z')[0].feeNote, /Marked free on Unstop/);
  assert.equal(l.rounds[0].title, 'Application Screening');
});

test('Knowafest: AI-Agentathon keeps both the wrong timer and the right text date', () => {
  const l = parseKnowafest(read('kaf-agentathon.html'), 'https://www.knowafest.com/event/ai-agentathon');
  assert.equal(l.title, 'AI-Agentathon 2027');
  assert.equal(l.kind, 'hackathon');
  assert.deepEqual(days(l, 'site'), ['2026-12-18']);
  assert.ok(days(l, 'text').includes('2027-01-18'));
  assert.equal(l.register, 'https://thiran.sece.ac.in/hackathons/ai-agentathon');
  assert.equal(istDay(l.start).day, '2027-01-28');
});

test('Knowafest: Turbo Horizon links straight to the organiser', () => {
  const l = parseKnowafest(read('kaf-turbo.html'), 'https://www.knowafest.com/event/turbo-horizon-10');
  assert.equal(l.register, 'https://turbo-horizon-1.netlify.app/');
  assert.deepEqual([l.city, l.state, l.mode], ['Coimbatore', 'Tamil Nadu', 'offline']);
  assert.match(l.organiser, /KPR Institute/);
  assert.deepEqual(l.fee, { min: 500, max: 500, unit: 'person', free: false, markedFree: false });
  assert.deepEqual(l.team, { min: 2, max: 4 });
  assert.deepEqual(days(l, 'site'), ['2027-01-02']);
});

test('Knowafest: event links come from the results only, once each', () => {
  const html = '<a href="https://www.knowafest.com/event/featured">x</a> events to explore '
    + '<a href="https://www.knowafest.com/event/a-1">x</a><a href="https://www.knowafest.com/event/a-1#event-registration">x</a>';
  assert.deepEqual(knowafestLinks(html), ['https://www.knowafest.com/event/a-1']);
});

test('Devfolio: Hacksprint has no place, but its description names the college town', () => {
  const l = parseDevfolio(json('devfolio-hacksprint.json'));
  assert.equal(l.key, 'devfolio-hacksprint-3');
  assert.deepEqual(days(l, 'site'), ['2026-12-28']);
  assert.deepEqual(l.team, { min: 2, max: 5 });
  assert.equal(l.registrations, 1955);
  assert.equal(isTN(l), true);
  assert.equal(l.register, 'https://hacksprint-3.devfolio.co/');
});


test('Knowafest: reads pages until the stated total, and refuses a short list', async () => {
  const page = (total, ...s) => `<b>${total}</b> events to explore ${s.map((x) => `https://www.knowafest.com/event/${x} `).join('')}`;
  const site = (...pages) => async (n) => { if (!pages[n - 1]) throw new Error('404'); return pages[n - 1]; };
  assert.equal((await knowafestList(site(page(3, 'a', 'b'), page(3, 'c')))).length, 3);
  await assert.rejects(knowafestList(site(page(9, 'a', 'b'), page(9, 'c'))));
  await assert.rejects(knowafestList(site(page(9, 'a', 'b'), page(9))), /2 of 9/);
  await assert.rejects(knowafestList(site('<h1>Sorry</h1>')), /empty/);
});

test('a text date months away from the site date is a typo and is ignored', () => {
  const { item } = json('unstop-hacknexus.json');
  const l = parseUnstop({ ...item, details: 'Registration Deadline: 24 January 2026' }, null);
  assert.deepEqual(days(l, 'text'), []);
});

test('Unstop event day falls back to the description, but never to a day before registration closes', () => {
  const item = (details) => ({ id: 1, title: 'X', details, regnRequirements: { end_regn_dt: '2027-01-04T23:59:00+05:30' }, seo_url: 'https://unstop.com/x' });
  assert.equal(parseUnstop(item('<p>Grand Finale: 16 to 17 January 2027</p>'), null).start, '2027-01-15T18:30:00.000Z');
  assert.equal(parseUnstop(item('<p>Date: 27 November 2026</p>'), null).start, null);
  const rounds = { rounds: [{ details: [{ title: 'Final', start_date: '2027-01-20T09:00:00+05:30', end_date: '2027-01-20T17:00:00+05:30' }] }] };
  assert.equal(parseUnstop(item('<p>Date: 16 January 2027</p>'), rounds).start, '2027-01-20T03:30:00.000Z');
});
