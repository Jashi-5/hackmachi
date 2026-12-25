// One reader per site. parse* functions are pure; the readers in `sources` do the fetching.
import { collegeInTN, isTN, textDeadlines, textEventDays, textFee, textPayDate, textTeam, toIso } from './rules.mjs';

const UA = 'Mozilla/5.0 (compatible; event-calendar/0.1)';

// ---------- helpers ----------

async function get(url, type = 'text') {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
      return await r[type]();
    } catch (e) {
      if (attempt === 2) throw e;
      await new Promise((ok) => setTimeout(ok, 1500));
    }
  }
}

/** Run fn over items, 4 at a time. Failures come back as { error }. */
async function each(items, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < items.length) {
      const i = next++;
      try { out[i] = { value: await fn(items[i]) }; } catch (error) { out[i] = { error }; }
    }
  }));
  return out;
}

/** Some failed pages are fine (old copy is kept); mostly failing means the site is down or changed. */
function checkFailures(results, site) {
  const bad = results.filter((r) => r.error);
  if (bad.length > results.length / 2) throw new Error(`${site}: ${bad.length} of ${results.length} pages failed (${bad[0].error.message})`);
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', bull: '•' };
export const plain = (html) => (html ?? '')
  .replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&(#x?[\da-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
  })
  .replace(/\s+/g, ' ').trim();

const listing = (o) => ({
  organiser: null, city: null, state: null, mode: null, kind: 'hackathon', start: null, end: null, dates: [], payDate: null,
  fee: { min: null, max: null, unit: null, free: null, markedFree: false }, team: { min: null, max: null },
  prize: null, registrations: null, eligibility: [], rounds: [], register: null, page: null, tnHint: false,
  updatedAt: null, missing: false, ...o,
});

const datesFrom = (siteAt, text) => {
  const site = toIso(siteAt);
  const near = (at) => !site || Math.abs(Date.parse(at) - Date.parse(site)) < 120 * 86400e3; // further away is a typo
  return [...(site ? [{ at: site, from: 'site' }] : []), ...textDeadlines(text).filter(near).map((at) => ({ at, from: 'text' }))];
};

function feeFrom({ amount, paid, text }) {
  const t = textFee(text);
  if (amount > 0) return { min: amount, max: amount, unit: t && t.max === amount ? t.unit : null, free: false, markedFree: false };
  if (t) return { ...t, free: false, markedFree: paid === false };
  return { min: null, max: null, unit: null, free: paid === null ? null : !paid, markedFree: false };
}

const looksLikeHackathon = (title) => /hack|[a-z]{3,}athon\b/i.test(title) && !/marathon/i.test(title);

// ---------- Unstop ----------

export function parseUnstop(item, detail) {
  const text = plain(item.details);
  const reg = item.regnRequirements ?? {};
  const where = item.address_with_country_logo ?? {};
  const rounds = (detail?.rounds ?? []).map((r) => r.details?.[0]).filter((d) => d?.start_date)
    .map((d) => ({ title: plain(d.title), start: toIso(d.start_date), end: toIso(d.end_date) }));
  const closes = toIso(reg.end_regn_dt);
  // Unstop has no event-day field: take the last round after registration closes, else what the description says
  const written = textEventDays(text);
  const last = rounds.filter((r) => closes && r.start >= closes).at(-1) ?? (written && (!closes || written.end >= closes) ? written : null);
  return listing({
    source: 'unstop', key: `unstop-${item.id}`, title: plain(item.title), organiser: plain(item.organisation?.name) || null,
    city: where.city?.trim() || null, state: where.state?.trim() || null, mode: item.region ?? null,
    kind: item.type === 'hackathons' || looksLikeHackathon(item.title) ? 'hackathon' : 'competition',
    start: last?.start ?? null, end: last?.end ?? null,
    dates: datesFrom(reg.end_regn_dt, text), payDate: textPayDate(text),
    fee: feeFrom({ amount: detail?.payment_services?.[0]?.amount, paid: Boolean(item.isPaid), text }),
    team: { min: reg.min_team_size ?? null, max: reg.max_team_size ?? null },
    prize: (item.prizes ?? []).reduce((s, p) => s + (p.currencyCode === 'INR' ? +p.cash || 0 : 0), 0) || null,
    registrations: item.registerCount ?? null,
    eligibility: (item.filters ?? []).filter((f) => f.type === 'eligible').map((f) => f.name),
    rounds, register: item.seo_url, page: item.seo_url, updatedAt: item.updated_at ?? null, detail: detail ?? null,
  });
}

export const isBig = (l) => l.kind === 'hackathon' && ((l.prize ?? 0) >= 200000 || (l.registrations ?? 0) >= 2000);

async function readUnstop(previous) {
  const url = (p) => `https://unstop.com/api/public/opportunity/search-result?opportunity=competitions&page=${p}&per_page=100&oppstatus=open`;
  const first = (await get(url(1), 'json')).data;
  if (!first?.data?.length) throw new Error('Unstop: empty list');
  const rest = await each(Array.from({ length: first.last_page - 1 }, (_, i) => i + 2), async (p) => (await get(url(p), 'json')).data.data);
  const failed = rest.find((r) => r.error);
  if (failed) throw failed.error; // a missing page would look like cancelled events
  const items = [...new Map([...first.data, ...rest.flatMap((r) => r.value)].map((i) => [i.id, i])).values()];
  const wanted = items.filter((i) => { const l = parseUnstop(i, null); return isTN(l) || isBig(l); });
  const old = new Map(previous.map((l) => [l.key, l]));
  const results = await each(wanted, async (i) => {
    const o = old.get(`unstop-${i.id}`);
    if (o?.detail && o.updatedAt === i.updated_at) return parseUnstop(i, o.detail);
    const c = (await get(`https://unstop.com/api/public/competition/${i.id}`, 'json')).data.competition;
    return parseUnstop(i, {
      payment_services: (c.payment_services ?? []).map((p) => ({ amount: p.amount })),
      rounds: (c.rounds ?? []).map((r) => ({ details: (r.details ?? []).slice(0, 1).map((d) => ({ title: d.title, start_date: d.start_date, end_date: d.end_date })) })),
    });
  });
  checkFailures(results, 'Unstop');
  return results.map((r, n) => r.value ?? parseUnstop(wanted[n], old.get(`unstop-${wanted[n].id}`)?.detail ?? null));
}

// ---------- Knowafest ----------

const KAF = 'https://www.knowafest.com';
const NOT_CONTEST = /conference|workshop|\bfdp\b|faculty development|internship|webinar|seminar|short[- ]term course|training program|guest lecture|call for papers/i;
const CONTEST_CATEGORY = /Technical Events|Symposiums|Project Exhibitions|Management Events|Cultural Events|Literary Events|Sports Events|Youth Summits|Entrepreneurship/;

export function knowafestLinks(html) {
  const from = html.indexOf('events to explore');
  return from < 0 ? [] : [...new Set(html.slice(from).match(/https:\/\/www\.knowafest\.com\/event\/[a-z0-9-]+/g) ?? [])];
}

/** null when the page is not a contest of any kind. */
export function parseKnowafest(html, url) {
  const title = plain(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1]);
  if (!title) throw new Error(`Knowafest: no title on ${url}`);
  const ld = [...html.matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/g)]
    .flatMap((m) => { try { const d = JSON.parse(m[1]); return d['@graph'] ?? d; } catch { return []; } })
    .find((d) => d['@type'] === 'Event') ?? {};
  // Overview only: the header's countdown title sits right before the event day and would be misread
  const from = html.indexOf('id="event-overview"');
  const to = html.indexOf('Registration and organizer information', from);
  const text = plain(html.slice(html.indexOf('>', from) + 1, to < 0 ? undefined : to));
  const fact = (label) => html.match(new RegExp(`event-fact-label">${label}</span>\\s*<strong>([\\s\\S]*?)</strong>\\s*(?:<small>([\\s\\S]*?)</small>)?`));
  const place = fact('Location');
  const entry = plain(fact('Entry')?.[1]);
  const categories = [...html.matchAll(/events\?category=([^"&]+)"/g)].map((m) => decodeURIComponent(m[1]));
  const hack = looksLikeHackathon(title) || (categories.includes('Hackathons') && /hackathon/i.test(text) && !NOT_CONTEST.test(title));
  if (!hack && (NOT_CONTEST.test(title) || !CONTEST_CATEGORY.test(categories.join()))) return null;
  const mode = plain(place?.[2]).toLowerCase();
  const city = plain(place?.[1]);
  const amount = entry.match(/₹\s*([\d,]+)/)?.[1];
  const closes = html.match(/eventCountdown\((\d+)\)/)?.[1];
  const link = html.match(/<a[^>]*data-event-link="registration"[^>]*>/)?.[0].match(/href="([^"]+)"/)?.[1];
  const prize = text.match(/prize[^.₹]{0,40}₹\s*([\d,]{4,})/i)?.[1];
  return listing({
    source: 'knowafest', key: `knowafest-${url.split('/').pop()}`, title,
    organiser: plain(html.match(/Hosted by\s*<a[^>]*>([\s\S]*?)<\/a>/)?.[1]) || null,
    city: city && !/online/i.test(city) ? city : null,
    state: plain(html).match(/,\s*([A-Z][A-Za-z ]+), India/)?.[1].trim() ?? null, tnHint: true,
    mode: ['online', 'offline', 'hybrid'].includes(mode) ? mode : null,
    kind: hack ? 'hackathon' : 'competition', start: toIso(ld.startDate), end: toIso(ld.endDate),
    dates: datesFrom(closes ? new Date(+closes).toISOString() : null, text), payDate: textPayDate(text),
    fee: feeFrom({ amount: amount ? +amount.replace(/,/g, '') : null, paid: /free/i.test(entry) ? false : /paid/i.test(entry) ? true : null, text }),
    team: textTeam(text), prize: prize ? +prize.replace(/,/g, '') : null,
    register: plain(link) || ld.offers?.url || null, page: url,
  });
}

/** The site answers 404 past its last page, so stop at the total it states. */
export async function knowafestList(getPage) {
  const links = new Set();
  let total = null;
  for (let p = 1; p <= 40 && (total === null || links.size < total); p++) {
    const html = await getPage(p);
    const found = knowafestLinks(html).filter((l) => !links.has(l));
    if (!found.length) break;
    found.forEach((l) => links.add(l));
    total ??= +(html.match(/(\d+)\s*(?:<[^>]+>\s*)*events to explore/)?.[1] ?? 0) || Infinity;
  }
  if (!links.size) throw new Error('Knowafest: empty list');
  if (total !== Infinity && links.size < total * 0.9) throw new Error(`Knowafest: found ${links.size} of ${total} events`);
  return [...links];
}

async function readKnowafest(previous) {
  const links = await knowafestList((p) => get(`${KAF}/events?state=Tamil%20Nadu&country=India&page=${p}`));
  const old = new Map(previous.map((l) => [l.page, l]));
  const results = await each(links, async (url) => parseKnowafest(await get(url), url));
  checkFailures(results, 'Knowafest');
  return results.map((r, i) => (r.error ? old.get(links[i]) : r.value)).filter(Boolean);
}

// ---------- Devfolio ----------

const nextData = (html) => JSON.parse(html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)[1]).props.pageProps;

export function parseDevfolio(h) {
  const text = plain(h.desc);
  const parts = (h.location ?? '').split(',').map((s) => s.trim());
  const s = h.settings ?? {};
  const url = `https://${h.slug}.devfolio.co/`;
  return listing({
    source: 'devfolio', key: `devfolio-${h.slug}`, title: h.name, city: h.city ?? null,
    state: parts.length > 2 && parts.at(-1) === 'India' ? parts.at(-2).replace(/\s*\d{6}$/, '') : null,
    tnHint: h.location ? /tamil nadu/i.test(h.location) : collegeInTN(text),
    mode: h.is_online ? 'online' : s.is_hybrid ? 'hybrid' : 'offline',
    start: toIso(h.starts_at), end: toIso(h.ends_at), dates: datesFrom(s.reg_ends_at, text), payDate: textPayDate(text),
    fee: feeFrom({ amount: null, paid: s.paid ? true : null, text }),
    team: { min: h.team_min ?? null, max: h.team_max ?? null }, registrations: h.participants_count ?? null,
    register: s.external_apply_url || url, page: url,
  });
}

async function readDevfolio(previous) {
  const { queries } = nextData(await get('https://devfolio.co/hackathons')).dehydratedState;
  const d = queries.find((q) => q.state.data?.open_hackathons).state.data;
  const list = [...new Map([...d.open_hackathons, ...d.upcoming_hackathons, ...d.featured_hackathons].map((h) => [h.slug, h])).values()];
  if (!list.length) throw new Error('Devfolio: empty list');
  const old = new Map(previous.map((l) => [l.key, l]));
  const results = await each(list, async (h) => parseDevfolio({ ...h, ...nextData(await get(`https://${h.slug}.devfolio.co/`)).hackathon }));
  checkFailures(results, 'Devfolio');
  return results.map((r, i) => r.value ?? old.get(`devfolio-${list[i].slug}`)).filter(Boolean);
}

// Not scanned because their terms forbid it: MLH, Internshala, Devpost, AllEvents.
export const sources = { unstop: readUnstop, knowafest: readKnowafest, devfolio: readDevfolio };
