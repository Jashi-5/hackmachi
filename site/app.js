import {
  SITE, STATUSES, addMonths, calendarUrl, closesText, dayOf, daysLeft, entriesFor, eventWhen, feeText, findSaved, format, fullDay, isNew, live,
  matches, monthGrid, movedNote, nextStep, payBy, rangeText, relative, rupees, scopeOf, shortDay, teamText, timeOf, today,
} from './logic.js';
import { MAKER, SPONSOR } from './brand.js';

const $ = (s) => document.querySelector(s);
const view = $('#view');
const form = $('#filters');
const dialog = $('#detail');

/** Build an element. Text is always set as text, never as HTML: titles come from other sites. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
const link = (href, props, ...children) =>
  (/^https?:/i.test(href ?? '') ? h('a', { href, target: '_blank', rel: 'noopener noreferrer', ...props }, ...children) : null);

// ---------- state ----------

let data = null;
let selectedDay = null;
let month = null;
const SCOPES = { tn: 'hackathons in Tamil Nadu', other: 'other contests in Tamil Nadu', big: 'big hackathons outside Tamil Nadu' };
const VIEWS = ['list', 'calendar', 'mine'];
const FIELDS = ['q', 'city', 'team', 'fee', 'mode', 'week'];

const params = () => new URLSearchParams(location.search);
const currentView = () => (VIEWS.includes(params().get('view')) ? params().get('view') : 'list');

function setParams(changes, { push = false } = {}) {
  const p = params();
  for (const [k, v] of Object.entries(changes)) if (v) p.set(k, v); else p.delete(k);
  history[push ? 'pushState' : 'replaceState'](push ? { detail: true } : history.state, '', p.size ? `?${p}` : location.pathname);
}

function loadMine() {
  try {
    const v = JSON.parse(localStorage.getItem('mine') ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
let mine = loadMine();
const savedFor = (e) => { const k = findSaved(e, mine); return k ? mine[k] : null; };

function save(e, changes) {
  const key = findSaved(e, mine);
  const next = { ...(key ? mine[key] : { status: 'saved' }), ...changes, title: e.title };
  if (key) delete mine[key];
  mine[e.id] = next;
  try {
    localStorage.setItem('mine', JSON.stringify(mine));
  } catch {
    showNote('This browser is blocking storage, so My list will be lost when you close the page.');
  }
}
addEventListener('storage', (ev) => { if (ev.key === 'mine') { mine = loadMine(); render(); } });

const filters = () => {
  const f = Object.fromEntries(new FormData(form));
  return { ...f, team: +f.team || null, week: Boolean(f.week) };
};

// ---------- pieces ----------

const dayHeading = (day, now, verb) => {
  const left = daysLeft(day, now);
  return h('h2', { class: `day__head${left <= 1 && left >= 0 ? ' day__head--now' : ''}` }, `${verb}${relative(day, now).replace(/^\w/, (c) => (verb ? c.toLowerCase() : c))}`, h('span', {}, fullDay(day)));
};

const weekday = (day) => format(day, { weekday: 'short' }).slice(0, 3);

/** The two dates that matter, side by side: when to register by, and when it happens. */
function datePair(e, now) {
  const d = live(e, now);
  const w = eventWhen(e);
  const left = w && daysLeft(w.first, now);
  const state = !w ? '' : daysLeft(w.last, now) < 0 ? 'over' : left <= 0 ? 'on now' : relative(w.first, now).toLowerCase();
  const box = (kind, label, big, small) => h('div', { class: `date date--${kind}` }, h('dt', {}, label), h('dd', {}, h('strong', { class: 'num' }, big), small && h('span', {}, small)));
  return h('dl', { class: 'dates' },
    d.day ? box('deadline', d.open ? 'Register by' : 'Registration closed', shortDay(d.day), d.open ? `${weekday(d.day)}, ${closesText(d).replace(/^Closes (at )?/, '')}` : weekday(d.day))
      : box('none', 'Register by', 'Not given', 'Check the event page'),
    w ? box('event', w.exact ? 'Event' : 'Runs', rangeText(w.first, w.last), w.exact ? `${w.first === w.last ? weekday(w.first) : `${weekday(w.first)} to ${weekday(w.last)}`}, ${state}` : state)
      : box('none', 'Event', 'Not announced', 'Check the event page'));
}

const datesNote = (e, now) => {
  if (!e.datesDiffer) return null;
  const seen = new Map();
  for (const d of e.allDates) seen.set(d.source, [...new Set([...(seen.get(d.source) ?? []), shortDay(d.day)])]);
  return `Dates differ: ${[...seen].map(([s, ds]) => `${SITE[s]} says ${ds.join(' and ')}`).join(', ')}`;
};
const notesFor = (e, now) => [
  movedNote(e, now), datesNote(e, now), e.feeNote,
  // sites drop an event once registration closes, so this only means something before that
  ...(live(e, now).open ? e.notListedOn : []).map((s) => `No longer listed on ${SITE[s]}. Check that it is still on.`),
].filter(Boolean);
const notes = (e, now) => { const n = notesFor(e, now); return n.length ? h('ul', { class: 'notes' }, n.map((t) => h('li', {}, t))) : null; };

const place = (e) => [e.organiser, e.city && !e.organiser?.toLowerCase().includes(e.city.toLowerCase()) ? e.city : null].filter(Boolean).join(', ') || (e.mode === 'online' ? 'Online' : 'Organiser not given');

function saveButton(e) {
  const on = savedFor(e);
  const text = on ? STATUSES.find(([k]) => k === on.status)?.[1] ?? 'Saved' : 'Save';
  return h('button', { type: 'button', class: 'btn', 'aria-pressed': String(Boolean(on)), 'aria-label': `${text}: ${e.title}`, onclick: (ev) => {
    if (savedFor(e)) { openDetail(e); return; } // already tracked: change it there, not by accident
    save(e, {});
    ev.currentTarget.replaceWith(saveButton(e));
  } }, text);
}

function eventRow(e, now, step) {
  const d = live(e, now);
  return h('li', { class: 'event' },
    h('div', { class: 'event__main' },
      h('h3', { class: 'event__title' }, h('button', { type: 'button', onclick: () => openDetail(e) }, e.title), isNew(e, now) && h('span', { class: 'tag' }, 'New')),
      h('p', { class: 'event__place' }, place(e)),
      step && h('p', { class: 'event__step' }, step.day ? `Next: ${step.text}, ${fullDay(step.day)}` : step.text),
      h('ul', { class: 'facts' }, h('li', {}, feeText(e.fee, filters().team)), h('li', {}, teamText(e.team)), e.mode && h('li', {}, e.mode[0].toUpperCase() + e.mode.slice(1))),
      notes(e, now)),
    h('div', { class: 'event__side' },
      datePair(e, now),
      h('div', { class: 'event__actions' },
        d.open && (savedFor(e)?.status ?? 'saved') === 'saved' && link(e.links[0]?.register, { class: 'btn btn--fill', 'aria-label': `Register for ${e.title}` }, 'Register'), saveButton(e))));
}

const sponsorCard = () => SPONSOR && h('aside', { class: 'sponsor', 'aria-label': 'Sponsored' },
  h('div', {}, h('p', { class: 'sponsor__label' }, 'Sponsored'), h('p', { class: 'sponsor__name' }, SPONSOR.name), h('p', {}, SPONSOR.text)),
  link(SPONSOR.link, { class: 'btn', rel: 'sponsored noopener noreferrer' }, SPONSOR.button ?? 'See details'));

const empty = (title, text, action) => h('div', { class: 'empty' }, h('h2', {}, title), h('p', {}, text), action);

// ---------- views ----------

function byDay(items, now, step) {
  const groups = new Map();
  for (const e of items) {
    const day = step ? step(e)?.day ?? null : live(e, now).day;
    groups.set(day, [...(groups.get(day) ?? []), e]);
  }
  return [...groups].sort(([a], [b]) => (a ?? '9').localeCompare(b ?? '9')).map(([day, es]) => h('section', { class: 'day' },
    day ? dayHeading(day, now, step ? '' : 'Closes ') : h('h2', { class: 'day__head' }, step ? 'Nothing due' : 'No deadline given'),
    h('ul', { class: 'day__events' }, es.map((e) => eventRow(e, now, step?.(e))))));
}

function listView(now) {
  const f = filters();
  const found = data.events.filter((e) => live(e, now).open && matches(e, f, now));
  $('#count').textContent = `${found.length} open ${SCOPES[f.scope]}${activeFilters() ? ' match your filters' : ''}`;
  if (found.length) return byDay(found, now).toSpliced(2, 0, sponsorCard());
  return activeFilters()
    ? empty('Nothing matches these filters', 'Try another city or team size.', h('button', { type: 'button', class: 'btn', onclick: clearFilters }, 'Clear filters'))
    : empty('Nothing open right now', 'New events appear here after the next scan.');
}

function mineView(now) {
  const found = data.events.filter(savedFor);
  const gone = Object.entries(mine).filter(([k]) => !data.events.some((e) => findSaved(e, mine) === k));
  $('#count').textContent = found.length || gone.length ? `${found.length + gone.length} saved on this device` : '';
  if (!found.length && !gone.length) {
    return empty('Your list is empty', 'Save a hackathon to track whether you have registered, paid and submitted.',
      h('button', { type: 'button', class: 'btn', onclick: () => go('list') }, 'See what is closing soon'));
  }
  return [
    ...byDay(found, now, (e) => nextStep(e, savedFor(e), now)),
    gone.length && h('section', { class: 'day' }, h('h2', { class: 'day__head' }, 'Not listed'),
      h('ul', { class: 'day__events' }, gone.map(([k, v]) => h('li', { class: 'event' }, h('h3', { class: 'event__title' }, v.title),
        h('p', { class: 'event__place' }, 'This event is no longer listed. It is probably over.'),
        h('div', { class: 'event__actions' }, h('button', { type: 'button', class: 'btn', onclick: () => { delete mine[k]; localStorage.setItem('mine', JSON.stringify(mine)); render(); } }, 'Remove')))))),
  ];
}

const TYPES = { register: 'Registration closes', pay: 'Payment due', round: 'Round ends', event: 'Event day' };

function calendarView(now) {
  const f = filters();
  const t = today(now);
  month ??= t.slice(0, 7);
  selectedDay ??= t;
  const entries = new Map();
  let shown = 0;
  for (const e of data.events) {
    if (!matches(e, { ...f, week: false }, now)) continue;
    shown++;
    for (const x of entriesFor(e, savedFor(e), now)) entries.set(x.day, [...(entries.get(x.day) ?? []), { ...x, e }]);
  }
  $('#count').textContent = `${shown} ${SCOPES[f.scope]} on the calendar`;
  const pick = (day, focus) => {
    selectedDay = day;
    month = day.slice(0, 7);
    render();
    if (focus) {
      view.querySelector(`[data-day="${day}"]`)?.focus({ preventScroll: true });
      if (focus === 'show') view.querySelector('.agenda').scrollIntoView({ block: 'nearest' });
    }
  };
  const keys = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
  const cell = (day) => {
    const list = (entries.get(day) ?? []).sort((a, b) => Object.keys(TYPES).indexOf(a.type) - Object.keys(TYPES).indexOf(b.type));
    const counts = Object.keys(TYPES).map((type) => [type, list.filter((x) => x.type === type).length]).filter(([, n]) => n);
    const label = `${format(day, { weekday: 'long', day: 'numeric', month: 'long' })}${counts.length ? `: ${counts.map(([type, n]) => `${TYPES[type].toLowerCase()} ${n}`).join(', ')}` : ', nothing'}`;
    return h('button', {
      type: 'button', class: `cell${day.slice(0, 7) === month ? '' : ' cell--out'}${day === t ? ' cell--today' : ''}`,
      'data-day': day, 'aria-label': label, 'aria-pressed': String(day === selectedDay), tabindex: day === selectedDay ? '0' : '-1',
      onclick: () => pick(day, 'show'),
      onkeydown: (ev) => { if (keys[ev.key]) { ev.preventDefault(); pick(new Date(Date.parse(day) + keys[ev.key] * 86400e3).toISOString().slice(0, 10), true); } },
    },
    h('span', { class: 'cell__num num' }, String(+day.slice(8))),
    h('span', { class: 'cell__counts' }, counts.map(([type, n]) => h('span', { class: `chip chip--${type} num` }, String(n)))),
    h('span', { class: 'cell__names' }, list.slice(0, 3).map((x) => h('span', { class: `chip chip--${x.type}` }, x.e.title)), list.length > 3 && h('span', { class: 'cell__more' }, `${list.length - 3} more`)));
  };
  const turn = (n) => { month = addMonths(month, n); selectedDay = month === t.slice(0, 7) ? t : `${month}-01`; render(); };
  const chosen = entries.get(selectedDay) ?? [];
  return h('div', { class: 'cal' },
    h('div', { class: 'cal__bar' },
      h('h2', { 'aria-live': 'polite' }, format(`${month}-01`, { month: 'long', year: 'numeric' })),
      h('div', { class: 'cal__turn' },
        h('button', { type: 'button', class: 'btn', onclick: () => turn(-1) }, 'Previous'),
        h('button', { type: 'button', class: 'btn', onclick: () => pick(t) }, 'Today'),
        h('button', { type: 'button', class: 'btn', onclick: () => turn(1) }, 'Next'))),
    h('div', { class: 'cal__week', 'aria-hidden': 'true' }, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => h('span', {}, d))),
    h('div', { class: 'cal__grid', role: 'group', 'aria-label': 'Days' }, monthGrid(month).map(cell)),
    h('ul', { class: 'legend' }, Object.entries(TYPES).map(([type, text]) => h('li', {}, h('span', { class: `chip chip--${type}` }, text)))),
    h('p', { class: 'cal__hint' }, 'If the organiser gives no payment date, treat the registration deadline as the last day to pay.'),
    h('section', { class: 'agenda', 'aria-live': 'polite' },
      h('h2', {}, `${format(selectedDay, { weekday: 'long', day: 'numeric', month: 'long' })}`),
      chosen.length
        ? h('ul', { class: 'agenda__list' }, chosen.map((x) => h('li', {},
          h('span', { class: `chip chip--${x.type}` }, x.time ?? x.text), h('button', { type: 'button', class: 'plain', onclick: () => openDetail(x.e) }, x.e.title),
          h('span', { class: 'agenda__place' }, place(x.e)))))
        : h('p', { class: 'agenda__none' }, 'Nothing on this day.')));
}

// ---------- detail ----------

function detail(e, now) {
  const d = live(e, now);
  const m = savedFor(e);
  const pay = payBy(e, m, now);
  const register = [...new Map(e.links.map((l) => [l.register, l])).values()];
  const calendar = [
    d.at && d.open && ['Registration deadline', { title: `Register: ${e.title}`, start: Date.parse(d.at) - 3600e3, end: d.at, details: register[0]?.register }],
    pay && pay.day >= today(now) && pay.day !== d.day && ['Payment date', { title: `Pay: ${e.title}`, start: `${pay.day}T18:00:00+05:30`, end: `${pay.day}T19:00:00+05:30`, details: register[0]?.register }],
    e.start && Date.parse(e.start) > now && ['Event', { title: e.title, start: e.start, end: e.end ?? Date.parse(e.start) + 3600e3, details: register[0]?.register, location: [e.organiser, e.city].filter(Boolean).join(', ') }],
  ].filter(Boolean);
  const row = (term, ...value) => value.some(Boolean) && h('div', {}, h('dt', {}, term), h('dd', {}, ...value));
  // a start at midnight means the site gave a day but no time
  const startsAt = e.start && timeOf(e.start) !== '12:00 AM' && `${fullDay(dayOf(e.start))}, ${timeOf(e.start)}`;
  const refresh = () => { dialog.replaceChildren(...detail(e, now)); render(); };

  return [
    h('div', { class: 'detail__head' },
      h('div', {}, h('h2', { id: 'detail-title' }, e.title), h('p', { class: 'event__place' }, place(e))),
      h('button', { type: 'button', class: 'btn', onclick: closeDetail }, 'Close')),
    datePair(e, now),
    notes(e, now),
    h('dl', { class: 'detail__facts' },
      row('Starts', startsAt),
      row('Fee', feeText(e.fee, filters().team)),
      pay && row('Pay by', `${fullDay(pay.day)} (${pay.label})`),
      row('Team', teamText(e.team)),
      row('Where', [e.city, e.state !== 'Tamil Nadu' && e.state].filter(Boolean).join(', '), e.mode && `${e.city ? ' ' : ''}(${e.mode})`),
      row('Prizes', e.prize && rupees(e.prize)),
      row('Registered so far', e.registrations && e.registrations.toLocaleString('en-IN')),
      row('Open to', e.eligibility.join(', '))),
    h('div', { class: 'detail__register' },
      d.open ? register.map((l, i) => link(l.register, { class: `btn${i ? '' : ' btn--primary'}` }, register.length > 1 ? `Register on ${l.register.includes('unstop.com') || l.source !== 'knowafest' ? SITE[l.source] : 'organiser’s site'}` : 'Register'))
        : h('p', {}, 'Registration has closed.')),
    calendar.length > 0 && h('div', { class: 'detail__block' }, h('h3', {}, 'Add to Google Calendar'),
      h('div', { class: 'event__actions' }, calendar.map(([text, c]) => link(calendarUrl(c), { class: 'btn' }, text)))),
    h('div', { class: 'detail__block' }, h('h3', {}, 'My progress'),
      h('fieldset', { class: 'seg' }, h('legend', { class: 'visually-hidden' }, 'Where are you with this event?'),
        STATUSES.filter(([k]) => k !== 'paid' || e.fee.free !== true).map(([k, text]) => [
          h('input', { type: 'radio', name: 'status', id: `status-${k}`, value: k, checked: m?.status === k, onchange: () => { save(e, { status: k }); refresh(); $(`#status-${k}`).focus(); } }),
          h('label', { for: `status-${k}` }, text)])),
      m && e.fee.free !== true && h('label', { class: 'field' }, 'My payment date',
        h('input', { type: 'date', name: 'paydate', value: m.payDate ?? '', onchange: (ev) => { save(e, { payDate: ev.target.value || null }); refresh(); } })),
      m && h('button', { type: 'button', class: 'btn', onclick: () => {
        const key = findSaved(e, mine); const old = mine[key];
        delete mine[key]; localStorage.setItem('mine', JSON.stringify(mine)); refresh();
        const undo = h('button', { type: 'button', class: 'btn', onclick: () => { save(e, old); refresh(); } }, 'Undo');
        dialog.querySelector('.seg').after(h('p', { class: 'undo', role: 'status' }, 'Removed from your list.', undo)); undo.focus();
      } }, 'Remove from my list')),
    e.rounds.length > 0 && h('div', { class: 'detail__block' }, h('h3', {}, 'Rounds'),
      h('ol', { class: 'rounds' }, e.rounds.map((r) => h('li', {}, h('span', {}, r.title || 'Round'),
        h('span', { class: 'num' }, r.end && dayOf(r.end) !== dayOf(r.start) ? `${shortDay(dayOf(r.start))} to ${shortDay(dayOf(r.end))}` : shortDay(dayOf(r.start))))))),
    h('p', { class: 'detail__source' }, `Last checked ${shortDay(dayOf(e.lastChecked))}, ${timeOf(e.lastChecked)}. Details from `,
      [...new Map(e.links.filter((l) => l.page).map((l) => [l.source, l])).values()].map((l, i) => [i ? ' and ' : '', link(l.page, {}, SITE[l.source])]), '.'),
  ].filter(Boolean);
}

let opener = null;
function openDetail(e, { fromUrl = false } = {}) {
  opener = document.activeElement;
  dialog.replaceChildren(...detail(e, Date.now()));
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  if (!fromUrl) setParams({ event: e.id }, { push: true });
}
function closeDetail() {
  // the phone's back button and Close do the same thing
  if (history.state?.detail) history.back(); else { setParams({ event: null }); dialog.close(); }
}
dialog.addEventListener('cancel', (ev) => { ev.preventDefault(); closeDetail(); });
dialog.addEventListener('click', (ev) => { if (ev.target === dialog) closeDetail(); });
dialog.addEventListener('close', () => { if (opener?.isConnected) opener.focus(); });

// ---------- wiring ----------

const activeFilters = () => FIELDS.filter((n) => { const el = form.elements[n]; return el.type === 'checkbox' ? el.checked : el.value; }).length;

function clearFilters() {
  for (const n of FIELDS) { const el = form.elements[n]; if (el.type === 'checkbox') el.checked = false; else el.value = ''; }
  changed();
}

function changed() {
  const f = Object.fromEntries(new FormData(form));
  setParams({ scope: f.scope === 'tn' ? null : f.scope, ...Object.fromEntries(FIELDS.map((n) => [n, f[n]])) });
  fillCities();
  render();
}

function fillCities() {
  const select = form.elements.city;
  const scope = form.elements.scope.value;
  const chosen = select.value || params().get('city') || '';
  const cities = [...new Set(data.events.filter((e) => scopeOf(e) === scope && e.city).map((e) => e.city))].sort();
  select.replaceChildren(h('option', { value: '' }, 'Any city'), ...cities.map((c) => h('option', { value: c }, c)));
  select.value = cities.includes(chosen) ? chosen : '';
}

function fromUrl() {
  const p = params();
  const scope = form.querySelector(`[name=scope][value="${CSS.escape(p.get('scope') ?? 'tn')}"]`) ?? $('#scope-tn');
  scope.checked = true;
  for (const n of FIELDS) { const el = form.elements[n]; if (el.type === 'checkbox') el.checked = p.has(n); else el.value = p.get(n) ?? ''; }
  fillCities();
}

function go(name) {
  setParams({ view: name === 'list' ? null : name });
  render();
  scrollTo(0, 0);
}

function showNote(text) { $('#stale').textContent = text; $('#stale').hidden = false; }

function render() {
  if (!data) return;
  const now = Date.now();
  const name = currentView();
  for (const b of document.querySelectorAll('[data-view]')) if (b.dataset.view === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  form.hidden = name === 'mine';
  form.elements.week.parentElement.hidden = name === 'calendar'; // the calendar shows every date
  const n = activeFilters();
  $('#filter-toggle').textContent = n ? `Filters (${n})` : 'Filters';
  $('#clear').hidden = !n;
  view.replaceChildren(...[{ list: listView, calendar: calendarView, mine: mineView }[name](now)].flat().filter(Boolean));
  view.removeAttribute('aria-busy');
}

function showFreshness(now) {
  $('#checked').textContent = `Updated ${shortDay(dayOf(data.generatedAt))}, ${timeOf(data.generatedAt)}`;
  const days = Math.floor((now - Date.parse(data.generatedAt)) / 86400e3);
  const down = Object.entries(data.sources).filter(([, s]) => !s.ok).map(([k, s]) => `${SITE[k]} could not be reached${s.lastGood ? `, so its details are from ${shortDay(dayOf(s.lastGood))}` : ''}.`);
  if (days >= 1) down.unshift(`The last scan was ${days === 1 ? 'a day' : `${days} days`} ago. Check dates on the official page.`);
  if (down.length) showNote(down.join(' '));
}

const showUrlEvent = () => {
  const id = params().get('event');
  const e = id && data.events.find((x) => x.id === id || x.keys.includes(id));
  if (e) openDetail(e, { fromUrl: true }); else if (dialog.open) dialog.close();
};

for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => go(b.dataset.view));
form.addEventListener('input', changed);
form.addEventListener('submit', (ev) => ev.preventDefault());
$('#clear').addEventListener('click', clearFilters);
$('#filter-toggle').addEventListener('click', (ev) => {
  const open = ev.currentTarget.getAttribute('aria-expanded') !== 'true';
  ev.currentTarget.setAttribute('aria-expanded', String(open));
  $('#filter-fields').classList.toggle('is-open', open);
});
addEventListener('popstate', () => { fromUrl(); render(); showUrlEvent(); });
// deadlines pass while the page is open
setInterval(() => { if (!dialog.open && !view.contains(document.activeElement)) render(); }, 60e3);

async function start() {
  try {
    const r = await fetch('events.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(String(r.status));
    data = await r.json();
    fromUrl();
    showFreshness(Date.now());
    render();
    showUrlEvent();
  } catch (e) {
    console.error(e);
    data = null;
    view.removeAttribute('aria-busy');
    view.replaceChildren(empty('The event list did not load', 'Check your connection and try again.', h('button', { type: 'button', class: 'btn', onclick: start }, 'Try again')));
  }
}
if (MAKER.name) {
  $('#maker').replaceChildren('Made by ', link(MAKER.link, {}, MAKER.name) ?? MAKER.name);
  $('#maker').hidden = false;
}
start();
if ('serviceWorker' in navigator && location.hostname !== 'localhost') navigator.serviceWorker.register('sw.js');
