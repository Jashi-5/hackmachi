// Dates, fees, filters and calendar entries. No page access, so it can be tested in Node.

const TZ = 'Asia/Kolkata';
const DAY = 86400e3;
export const SITE = { unstop: 'Unstop', knowafest: 'Knowafest', devfolio: 'Devfolio' };

// ---------- days (always Indian, written YYYY-MM-DD) ----------

export const dayOf = (t) => new Date(new Date(t).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
export const today = (now) => dayOf(now);
const utc = (day) => Date.parse(`${day}T00:00:00Z`);
export const addDays = (day, n) => new Date(utc(day) + n * DAY).toISOString().slice(0, 10);
export const daysLeft = (day, now) => Math.round((utc(day) - utc(today(now))) / DAY);
export const format = (day, options) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...options }).format(utc(day));
export const shortDay = (day) => `${+day.slice(8)} ${format(day, { month: 'short' }).slice(0, 3)}`;
export const fullDay = (day) => `${format(day, { weekday: 'short' }).slice(0, 3)} ${shortDay(day)}`;

export function relative(day, now) {
  const n = daysLeft(day, now);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  return n > 0 ? `In ${n} days` : n === -1 ? 'Yesterday' : `${-n} days ago`;
}

export const timeOf = (at) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(new Date(at)).replace(/\s/g, ' ');

/** Deadline as of now, not as of the last scan. */
export function live(e, now) {
  if (!e.allDates.length) {
    const over = e.end ?? e.start;
    return { at: null, day: null, open: !over || Date.parse(over) > now };
  }
  const next = e.allDates.find((d) => Date.parse(d.at) > now);
  const { at, day } = next ?? e.allDates.at(-1);
  return { at, day, open: Boolean(next) };
}

export const closesText = ({ at, day }) => (dayOf(at) !== day ? 'Closes at midnight' : `Closes ${timeOf(at)}`);

// ---------- event day ----------

/** Something ending at 00:00 ended the night before. */
const lastDay = (start, end) => {
  const [a, b] = [dayOf(start), end ? dayOf(Date.parse(end) - 60e3) : dayOf(start)];
  return b > a ? b : a;
};

/** Exact event days; or, when a site only lists rounds, the window they run in; or null. */
export function eventWhen(e) {
  if (e.start) return { first: dayOf(e.start), last: lastDay(e.start, e.end), exact: true };
  if (!e.rounds.length) return null;
  return { first: e.rounds.map((r) => dayOf(r.start)).sort()[0], last: e.rounds.map((r) => lastDay(r.start, r.end)).sort().at(-1), exact: false };
}

export function rangeText(first, last) {
  if (first === last) return shortDay(first);
  return first.slice(0, 7) === last.slice(0, 7) ? `${+first.slice(8)}–${shortDay(last)}` : `${shortDay(first)} – ${shortDay(last)}`;
}

// ---------- money and team ----------

export const rupees = (n) => `₹${n.toLocaleString('en-IN')}`;

export function feeText(fee, team) {
  if (!fee.max) return fee.free === true ? 'Free' : fee.free === false ? 'Paid, amount not given' : 'Fee not given';
  const range = fee.min < fee.max;
  const amount = range ? `${rupees(fee.min)} to ${rupees(fee.max)}` : rupees(fee.max);
  if (fee.unit === 'team') return `${amount} per team`;
  if (fee.unit !== 'person') return `${amount}, check if per person or team`;
  return `${amount} per person${team > 1 ? `, ${range ? 'up to ' : ''}${rupees(fee.max * team)} for ${team}` : ''}`;
}

export function teamText({ min, max }) {
  if (!max) return 'Team size not given';
  if (max === 1) return 'Solo';
  if (!min) return `Team of up to ${max}`;
  return min === max ? `Team of ${max}` : `Team of ${min} to ${max}`;
}

// ---------- filters ----------

export const scopeOf = (e) => (!e.inTN ? 'big' : e.kind === 'hackathon' ? 'tn' : 'other');

/** Unknown team sizes and fees stay visible: hiding them could hide a good event. */
export function matches(e, f, now) {
  if (scopeOf(e) !== f.scope) return false;
  if (f.city && e.city !== f.city) return false;
  if (f.mode && e.mode !== f.mode) return false;
  if (f.team && e.team.max && (f.team > e.team.max || f.team < (e.team.min ?? 1))) return false;
  if (f.fee === 'free' && e.fee.free === false) return false;
  if (f.fee === 'paid' && e.fee.free === true) return false;
  if (f.week) {
    const { day } = live(e, now);
    if (!day || daysLeft(day, now) > 7) return false;
  }
  if (f.q && ![e.title, e.organiser, e.city].join(' ').toLowerCase().includes(f.q.trim().toLowerCase())) return false;
  return true;
}

// ---------- calendar ----------

export function payBy(e, mine, now) {
  if (mine?.payDate) return { day: mine.payDate, label: 'set by you' };
  if (!e.payBy) return null;
  return e.payBy.label === 'assumed' ? { day: live(e, now).day ?? e.payBy.day, label: 'assumed' } : { day: e.payBy.day, label: e.payBy.label };
}

export function entriesFor(e, mine, now) {
  const out = [];
  const { at, day } = live(e, now);
  if (day) out.push({ type: 'register', day, text: 'Registration closes', time: closesText({ at, day }) });
  const pay = payBy(e, mine, now);
  if (pay && pay.day !== day) out.push({ type: 'pay', day: pay.day, text: `Pay by (${pay.label})` });
  const first = e.start && dayOf(e.start);
  const last = e.start && lastDay(e.start, e.end);
  for (const r of e.rounds) {
    const end = lastDay(r.start, r.end);
    if (end === day || (first && end >= first && end <= last)) continue; // already shown as the deadline or event day
    out.push({ type: 'round', day: end, text: `${r.title || 'Round'} ends` });
  }
  // some listings give a season, not an event: only mark its first day
  const days = first && (utc(last) - utc(first)) / DAY <= 6 ? (utc(last) - utc(first)) / DAY : 0;
  if (first) for (let i = 0; i <= days; i++) out.push({ type: 'event', day: addDays(first, i), text: days ? `Event day ${i + 1}` : 'Event starts' });
  return out;
}

export function monthGrid(month) {
  const first = `${month}-01`;
  const days = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
  const lead = (new Date(utc(first)).getUTCDay() + 6) % 7;
  return Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => addDays(first, i - lead));
}

export const addMonths = (month, n) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 1 + n, 1)).toISOString().slice(0, 7);

const stamp = (t) => new Date(t).toISOString().replace(/[-:]|\.\d+/g, '');
export const calendarUrl = ({ title, start, end, details, location }) =>
  `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${stamp(start)}/${stamp(end)}`, details: details ?? '', location: location ?? '' })}`;

// ---------- labels ----------

export const isNew = (e, now) => Boolean(e.firstSeen) && now - Date.parse(e.firstSeen) < 3 * DAY;

/** A 00:00 deadline belongs to the day before, as in the scanner. */
const deadlineDay = (at) => dayOf(Date.parse(at) - 60e3);

export function movedNote(e, now) {
  const c = e.changes.filter((x) => x.field === 'deadline' && now - Date.parse(x.at) < 7 * DAY).at(-1);
  return c ? `${SITE[c.source]} moved the deadline from ${shortDay(deadlineDay(c.from))} to ${shortDay(deadlineDay(c.to))}` : null;
}

// ---------- my list ----------

export const STATUSES = [['saved', 'Saved'], ['registered', 'Registered'], ['paid', 'Paid'], ['submitted', 'Submitted']];
export const findSaved = (e, mine) => [e.id, ...e.keys].find((k) => Object.hasOwn(mine, k)) ?? null;

export function nextStep(e, mine, now) {
  const { day, open } = live(e, now);
  if (mine.status === 'saved') return open ? { text: 'Register', day } : { text: 'Registration has closed', day: null };
  const pay = payBy(e, mine, now);
  if (mine.status === 'registered' && pay) return { text: pay.label === 'assumed' ? 'Pay (date assumed)' : 'Pay', day: pay.day };
  const next = entriesFor(e, mine, now).filter((x) => x.day >= today(now) && (x.type === 'round' || x.type === 'event')).sort((a, b) => a.day.localeCompare(b.day))[0];
  if (!next) return { text: 'No more dates given', day: null };
  return { text: next.type === 'event' ? 'Event starts' : next.text, day: next.day };
}
