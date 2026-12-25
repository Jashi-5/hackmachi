// npm run scan: reads every site, merges the results and writes site/events.json
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { mergeListings } from './rules.mjs';
import { isBig, sources as allSources } from './sources.mjs';

const DAY = 86400e3;

/** Still worth showing: the event, or its last deadline, ended less than a day ago. */
const notOver = (l, now) => {
  const ends = [l.end, l.start, ...l.dates.map((d) => d.at), ...l.rounds.map((r) => r.end)].filter(Boolean).map(Date.parse);
  return Math.max(0, ...ends) + DAY > Date.parse(now);
};

async function readSource(name, read, old, now) {
  try {
    const fresh = await read(old.listings);
    const keys = new Set(fresh.map((l) => l.key));
    const gone = old.listings.filter((l) => !keys.has(l.key) && notOver(l, now)).map((l) => ({ ...l, missing: true }));
    return { name, listings: [...fresh, ...gone], lastGood: now, ok: true, error: null, count: fresh.length };
  } catch (e) {
    return { name, listings: old.listings.filter((l) => notOver(l, now)), lastGood: old.lastGood, ok: false, error: e.message, count: 0 };
  }
}

const datesOf = (e, source, from) => e.allDates.filter((d) => d.source === source && d.from === from).map((d) => d.at);

function changesBetween(old, e, now) {
  const out = [];
  for (const { source, from } of old.allDates.filter((d, i, all) => all.findIndex((x) => x.source === d.source && x.from === d.from) === i)) {
    const [a, b] = [datesOf(old, source, from), datesOf(e, source, from)];
    if (b.length && a.join() !== b.join()) {
      const [was, is] = [a.find((x) => !b.includes(x)), b.find((x) => !a.includes(x))];
      if (was && is) out.push({ at: now, field: 'deadline', source, from: was, to: is });
    }
  }
  const price = (x) => (x.fee.free === true ? 0 : x.fee.max);
  if (price(old) !== null && price(e) !== null && price(old) !== price(e)) {
    out.push({ at: now, field: 'fee', source: null, from: price(old), to: price(e) });
  }
  return out;
}

export async function runScan({ sources, state, previous, now }) {
  const read = await Promise.all(Object.entries(sources).map(([name, fn]) =>
    readSource(name, fn, state[name] ?? { listings: [], lastGood: null }, now)));
  const bySource = Object.fromEntries(read.map((r) => [r.name, r]));

  const before = new Map((previous?.events ?? []).flatMap((e) => e.keys.map((k) => [k, e])));
  const used = new Set();
  const events = mergeListings(read.flatMap((r) => r.listings), now)
    .filter((e) => e.inTN || isBig(e))
    .map((e) => {
      const old = e.keys.map((k) => before.get(k)).find((o) => o && !used.has(o.id));
      if (old) used.add(old.id);
      return {
        ...e,
        id: old?.id ?? e.id,
        firstSeen: old ? old.firstSeen : e.links.some((l) => state[l.source]?.lastGood) ? now : null, // null: from a site's first scan
        // the oldest check among its sites, so a stale site is never hidden by a fresh one
        lastChecked: e.links.map((l) => bySource[l.source].lastGood).sort()[0] ?? now,
        changes: [...(old?.changes ?? []), ...(old ? changesBetween(old, e, now) : [])].slice(-10),
      };
    })
    .sort((a, b) => (a.deadline?.at ?? '9').localeCompare(b.deadline?.at ?? '9'));

  return {
    state: Object.fromEntries(read.map((r) => [r.name, { lastGood: r.lastGood, listings: r.listings }])),
    output: {
      generatedAt: now,
      sources: Object.fromEntries(read.map(({ name, ok, lastGood, count, error }) => [name, { ok, lastGood, count, error }])),
      events,
    },
  };
}

// ---------- command line ----------

const STATE = new URL('../data/state.json', import.meta.url);
const EVENTS = new URL('../site/events.json', import.meta.url);

async function load(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e; // damaged file: stop rather than overwrite it
  }
}

async function save(file, value) {
  const tmp = new URL(`${file.href}.tmp`);
  await writeFile(tmp, JSON.stringify(value, null, 1));
  await rename(tmp, file);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await mkdir(new URL('.', STATE), { recursive: true });
  const { state, output } = await runScan({
    sources: allSources, state: (await load(STATE)) ?? {}, previous: await load(EVENTS), now: new Date().toISOString(),
  });
  await save(STATE, state);
  await save(EVENTS, output);
  for (const [name, s] of Object.entries(output.sources)) console.log(`${s.ok ? 'ok    ' : 'FAILED'} ${name}: ${s.ok ? `${s.count} listings` : s.error}`);
  const open = output.events.filter((e) => e.status === 'open');
  const count = (f) => open.filter(f).length;
  console.log(`Open now: ${count((e) => e.inTN && e.kind === 'hackathon')} TN hackathons, ${count((e) => e.inTN && e.kind !== 'hackathon')} other TN competitions, ${count((e) => !e.inTN)} big hackathons elsewhere`);
  console.log(`New: ${output.events.filter((e) => e.firstSeen === output.generatedAt).length}, changed: ${output.events.filter((e) => e.changes.some((c) => c.at === output.generatedAt)).length}`);
  if (Object.values(output.sources).some((s) => !s.ok)) process.exitCode = 1;
}
