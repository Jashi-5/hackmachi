// Date, fee, place and merging rules. Pure functions: no network, no files.

const IST = 5.5 * 3600e3;
const DAY = 86400e3;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const SITE = { unstop: 'Unstop', knowafest: 'Knowafest', devfolio: 'Devfolio' };

// ---------- dates ----------

export const toIso = (v) => {
  const t = Date.parse(v ?? '');
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};

/** Indian calendar day. A 00:00 deadline really ends the night before. */
export function istDay(iso) {
  const local = new Date(Date.parse(iso) + IST);
  const midnight = local.getUTCHours() === 0 && local.getUTCMinutes() === 0;
  return { day: new Date(local.getTime() - (midnight ? 60e3 : 0)).toISOString().slice(0, 10), midnight };
}

const MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
const DATE = `(?:\\d{1,2}(?:st|nd|rd|th)?[\\s.,/-]*${MON}[\\s.,/-]*\\d{4}|${MON}[\\s.]*\\d{1,2}(?:st|nd|rd|th)?[\\s,]+\\d{4}|\\d{1,2}[./-]\\d{1,2}[./-]\\d{4})\\b`;
const TIME = '(?:[\\s,(|@-]*(?:at\\s*)?\\d{1,2}(?:[:.]\\d{2})?\\s*(?:am|pm)\\b)?';

/** Day-first, year required. No time given means the end of that day in India. */
export function parseDate(text) {
  const s = text.match(new RegExp(DATE + TIME, 'i'))?.[0];
  if (!s) return null;
  const year = +s.match(/\d{4}/)[0];
  const name = s.match(new RegExp(MON, 'i'));
  const nums = s.replace(/\d{4}/, ' ').match(/\d{1,2}/g).map(Number);
  const day = nums[0];
  const month = name ? MONTHS.indexOf(name[1].toLowerCase()) : nums[1] - 1;
  const t = s.match(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i);
  const hour = t ? (+t[1] % 12) + (/pm/i.test(t[3]) ? 12 : 0) : 23;
  const minute = t ? +(t[2] ?? 0) : 59;
  const d = new Date(Date.UTC(year, month, day, hour, minute));
  if (d.getUTCDate() !== day || d.getUTCMonth() !== month) return null; // 31 February
  return new Date(d.getTime() - IST).toISOString();
}

const GAP = '[\\s:*|_–—-]*(?:is|on|by)?[\\s:*|_–—-]*';
const REG_KEY = [
  'registration deadline / important dates',
  'registrations? (?:deadline|closes?|ends?|last date)(?: on)?',
  '(?:last|final) (?:date|day)(?: (?:for|to|of) (?:the )?(?:registration|register|apply|application)s?)?',
  'application deadline',
  'deadline (?:for|to) regist(?:er|ration)',
  'register (?:before|by)',
].join('|');
const PAY_KEY = '(?:payment deadline|(?:last date|deadline) (?:for|of) (?:the )?payment|pay(?:ment)? (?:before|by))';

function datesAfter(key, text) {
  const out = new Set();
  for (const m of text.matchAll(new RegExp(`(?:${key})${GAP}(${DATE}${TIME})`, 'gi'))) {
    const before = text.slice(Math.max(0, m.index - 25), m.index);
    if (/submission|abstract|paper|payment|proposal/i.test(before)) continue;
    if (/\d{4}\s*[:–—-]\s*$/.test(before)) continue; // "5 January 2027 – Registration closes": this label's date came first
    const at = parseDate(m[1]);
    if (at) out.add(at);
  }
  return [...out];
}
export const textDeadlines = (text) => datesAfter(REG_KEY, text);
export const textPayDate = (text) => datesAfter(PAY_KEY, text)[0] ?? null;

const ORD = '\\d{1,2}(?:st|nd|rd|th)?';
const TO = '\\s*(?:-|–|—|to|and|&)\\s*';
const EVENT_DAYS = new RegExp(`(?<before>\\S+\\s+\\S+\\s+|\\S+\\s+|^)(?:\\bdates?|\\b(?:grand )?finale|\\bfinal (?:pitch|round)|\\bfinals)\\s*:\\s*(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\\s*)?(?:(?<firstDay>${ORD})${TO}(?=${ORD}\\s*(?:of\\s+)?[a-z]))?(?<a>${DATE})(?:${TO}(?<b>${DATE}))?`, 'gi');

/** Event days written after "Date:", "Grand Finale:" and the like. With several, the last one: earlier ones are rounds. */
export function textEventDays(text) {
  const found = [];
  for (const { groups: { before, firstDay, a, b } } of text.matchAll(EVENT_DAYS)) {
    if (/regist|submi|last|end|due|closing|start|result|deadline|payment|apply|application|announce/i.test(before)) continue;
    const from = parseDate(firstDay ? a.replace(/\d{1,2}/, parseInt(firstDay, 10)) : a);
    const to = parseDate(b ?? a);
    if (!from || !to || from > to) continue;
    found.push({ start: new Date(Date.parse(from) - DAY + 60e3).toISOString(), end: to });
  }
  return found.sort((x, y) => x.start.localeCompare(y.start)).at(-1) ?? null;
}

/** Earliest date that has not passed; if all have passed, the latest. */
export function pickDeadline(dates, now) {
  const ats = dates.map((d) => d.at).sort();
  if (!ats.length) return null;
  const at = ats.find((a) => a > new Date(now).toISOString()) ?? ats.at(-1);
  return { at, ...istDay(at) };
}

// ---------- money, team, links ----------

const AMOUNT = /(?:₹|\brs\.?|\binr)\s*([\d,]+)|([\d,]+)\s*(?:\/-|rs\b|rupees)/gi;
const num = (s) => +s.replace(/,/g, '');

export function textFee(text) {
  const amounts = [];
  const units = new Set();
  for (const m of text.matchAll(/\b(?:fees?|charge[sd]?)\b/gi)) {
    if (/\b(no|zero|without)\s+(\w+\s+)?$/i.test(text.slice(Math.max(0, m.index - 25), m.index))) continue;
    const part = text.slice(m.index, m.index + 110).split(/prize|cash|reward|worth|pool/i)[0];
    for (const a of part.matchAll(AMOUNT)) {
      const value = num(a[1] ?? a[2]);
      if (!(value > 0 && value <= 20000)) continue;
      amounts.push(value);
      const unit = part.slice(a.index + a[0].length).match(/^.{0,25}?(?:per|\/)\s*(person|head|participant|member|student|individual|candidate|team)/i)?.[1];
      if (unit) units.add(/team/i.test(unit) ? 'team' : 'person');
    }
  }
  if (!amounts.length) return null;
  return { min: Math.min(...amounts), max: Math.max(...amounts), unit: units.size === 1 ? [...units][0] : null };
}

export function textTeam(text) {
  const range = text.match(/team size[^0-9]{0,20}(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})/i)
    ?? text.match(/\b(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\s*(?:members|participants|students) (?:per|in a|in each) team/i);
  if (range) return { min: +range[1], max: +range[2] };
  const max = text.match(/(?:maximum of|up to|max\.?)\s*(\d{1,2})\s*(?:members|participants|students)/i);
  return { min: null, max: max ? +max[1] : null };
}

export function safeUrl(u) {
  try {
    return /^https?:$/.test(new URL(u).protocol) ? u : null;
  } catch {
    return null;
  }
}

// ---------- places ----------

const TN_PLACE = /tamil\s*nadu|chennai|coimbatore|madurai|tiruchirappalli|trichy|salem|erode|vellore|tirunelveli|thanjavur|kanchee?puram|chengalpattu|thiruvallur|tiruvallur|namakkal|karur|dindigul|sivakasi|virudhunagar|hosur|krishnagiri|cuddalore|viluppuram|villupuram|nagercoil|kanyakumari|kanniyakumari|thoothukudi|tuticorin|tiruppur|pollachi|kumbakonam|perambalur|tiruvannamalai|ranipet|sriperumbudur|kattankulathur|tiruchengode|rasipuram/i;

export function isTN(l) {
  if (l.state) return /tamil\s*nadu/i.test(l.state);
  return Boolean(l.tnHint) || TN_PLACE.test([l.city, l.organiser].filter(Boolean).join(' '));
}

/** "... Engineering College, Coimbatore" in a description, for listings with no place. */
export const collegeInTN = (text) =>
  new RegExp(`(?:college|institute|institution|university|academy|campus)[^.]{0,60}?(?:${TN_PLACE.source})`, 'i').test(text);

// ---------- merging ----------

const clean = (t) => t.toLowerCase()
  .replace(/20\d\d|2k\d\d|['’‘]\s?\d\d\b/g, ' ')
  .replace(/national[\s-]*level|hackathon/g, ' ')
  .replace(/[^\p{L}\p{N}]/gu, '');
export const titleKey = (t) => clean(t) || t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const headKey = (t) => titleKey(t.split(/[–—|:(]|\s-\s/)[0] || t);

const COMMON = new Set(('institute institution college engineering technology technologies science sciences arts university department '
  + 'school management studies research higher education academy autonomous deemed national india indian tamil nadu chennai coimbatore '
  + 'madurai salem erode trichy private limited computer information student club association group community the and for').split(' '));
const words = (o) => new Set((o ?? '').toLowerCase().match(/[a-z]{3,}/g)?.filter((w) => !COMMON.has(w)));
const sharesWord = (a, b) => { const w = words(b); return [...words(a)].some((x) => w.has(x)); };

function deadlineGap(a, b) {
  let best = null;
  for (const x of a.dates) for (const y of b.dates) {
    const g = Math.abs(Date.parse(x.at) - Date.parse(y.at)) / DAY;
    if (best === null || g < best) best = g;
  }
  return best;
}

/** Unsure means separate: a duplicate is a nuisance, a wrong merge hides an event. */
export function sameEvent(a, b) {
  const [fa, fb] = [titleKey(a.title), titleKey(b.title)];
  const viaHead = a.source !== b.source && (headKey(a.title) === fb || headKey(b.title) === fa);
  if (fa !== fb && !viaHead) return false;
  if (a.state && b.state && a.state.toLowerCase() !== b.state.toLowerCase()) return false;
  const gap = deadlineGap(a, b);
  if (gap !== null && gap > 60) return false;
  // Unstop has no real event day, so only the other sites can disagree on it
  const starts = [a, b].filter((l) => l.source !== 'unstop' && l.start).map((l) => Date.parse(l.start));
  if (starts.length === 2 && Math.abs(starts[0] - starts[1]) > 7 * DAY) return false;
  const sameCityAndDay = Boolean(a.city) && a.city.toLowerCase() === b.city?.toLowerCase() && gap !== null && gap <= 2;
  if (Math.min(fa.length, fb.length) < 5) return sameCityAndDay;
  if (sharesWord(a.organiser, b.organiser) || sameCityAndDay) return true;
  return (!a.organiser || !b.organiser) && gap !== null && gap <= 2;
}

const first = (ls, order, get) => {
  for (const s of order) for (const l of ls) if (l.source === s && get(l) != null) return get(l);
  return null;
};
const REG = ['unstop', 'knowafest', 'devfolio'];   // registration facts
const PLACE = ['knowafest', 'devfolio', 'unstop']; // place and event day

function mergeFee(ls) {
  const paid = ls.filter((l) => l.fee.max > 0);
  if (paid.length) {
    const units = new Set(paid.map((l) => l.fee.unit).filter(Boolean));
    const freeOn = ls.filter((l) => l.fee.free === true || l.fee.markedFree).map((l) => SITE[l.source]);
    return {
      fee: { min: Math.min(...paid.map((l) => l.fee.min)), max: Math.max(...paid.map((l) => l.fee.max)), unit: units.size === 1 ? [...units][0] : null, free: false },
      feeNote: freeOn.length ? `Marked free on ${[...new Set(freeOn)].join(' and ')}, but a fee is listed` : null,
    };
  }
  const free = ls.some((l) => l.fee.free === false) ? false : ls.some((l) => l.fee.free === true) ? true : null;
  return { fee: { min: null, max: null, unit: null, free }, feeNote: null };
}

function toEvent(ls, now) {
  const allDates = ls.flatMap((l) => l.dates.map((d) => ({ source: l.source, from: d.from, at: d.at, day: istDay(d.at).day })))
    .filter((d, i, all) => all.findIndex((x) => x.source === d.source && x.from === d.from && x.at === d.at) === i)
    .sort((a, b) => a.at.localeCompare(b.at));
  const deadline = pickDeadline(allDates, now);
  const { fee, feeNote } = mergeFee(ls);
  const payDate = first(ls, REG, (l) => l.payDate);
  const payBy = payDate ? { at: payDate, day: istDay(payDate).day, label: 'published' }
    : fee.free === false && deadline ? { at: deadline.at, day: deadline.day, label: 'assumed' } : null;
  const links = ls.map((l) => ({ source: l.source, register: safeUrl(l.register) ?? safeUrl(l.page), page: safeUrl(l.page) }))
    .filter((l, i, all) => l.register && all.findIndex((x) => x.register === l.register) === i);
  const max = (get) => Math.max(0, ...ls.map((l) => get(l) ?? 0)) || null;
  const lead = REG.map((s) => ls.find((l) => l.source === s)).find(Boolean);
  return {
    id: lead.key,
    keys: ls.map((l) => l.key),
    title: lead.title,
    organiser: first(ls, REG, (l) => l.organiser),
    city: first(ls, PLACE, (l) => l.city),
    state: first(ls, PLACE, (l) => l.state),
    inTN: ls.some(isTN),
    mode: first(ls, REG, (l) => l.mode),
    kind: ls.some((l) => l.kind === 'hackathon') ? 'hackathon' : 'competition',
    start: first(ls, PLACE, (l) => l.start),
    end: first(ls, PLACE, (l) => l.end),
    deadline,
    allDates,
    datesDiffer: new Set(allDates.map((d) => d.day)).size > 1,
    payBy,
    fee,
    feeNote,
    team: first(ls, REG, (l) => (l.team.max ? l.team : null)) ?? { min: null, max: null },
    prize: max((l) => l.prize),
    registrations: max((l) => l.registrations),
    eligibility: first(ls, REG, (l) => (l.eligibility.length ? l.eligibility : null)) ?? [],
    rounds: first(ls, REG, (l) => (l.rounds.length ? l.rounds : null)) ?? [],
    links,
    status: deadline && deadline.at <= new Date(now).toISOString() ? 'closed' : 'open',
    notListedOn: [...new Set(ls.filter((l) => l.missing && l.dates.some((d) => d.at > new Date(now).toISOString())).map((l) => l.source))],
  };
}

// ponytail: compares every listing with every group; fine for ~1,000, index by title key if it grows
export function mergeListings(listings, now) {
  const groups = [];
  for (const l of listings) {
    const g = groups.find((ls) => ls.some((x) => sameEvent(x, l)));
    if (g) g.push(l); else groups.push([l]);
  }
  return groups.map((ls) => toEvent(ls, now));
}
