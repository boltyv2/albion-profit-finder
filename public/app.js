import { about, ageEl, age, amount, and, get, h, lasting, level, oneIn, people, percent, pic, post, QUALITY, rate, seg, silver, small, stop, toast } from './dom.js';
import { alertsPage, watchPage } from './alerts.js';
import { closeEditor, editable, editing, pricesIn } from './edit.js';
import { seenLine } from './game.js';
import { line as lineIcon } from './icons.js';
import { doing, logPage } from './log.js';
import { manualPage } from './manual.js';
import { tellNews } from './news.js';
import { nextPage } from './nextspec.js';
import { placesPage } from './places.js';
import { dayPage, staleEl, tripPage } from './plans.js';
import { prices } from './prices.js';
import { settingsPage } from './settings.js';
import { characterMenu, charactersOf, specsPage } from './specs.js';
import { category, COLUMNS, DOWNLOAD, PAGES, REPO, RESTS, tipLink, VIEWS } from './views.js';

const $ = (id) => document.getElementById(id);
const main = $('main');
const detail = $('detail');

export const app = { state: null, filters: read('filters') || {}, sort: {}, keepFilters: saveFilters };
let shownAt = ''; // Which prices the page on screen was built from.
let request = 0;
let reload = draw; // Fetches what is on screen again, without rebuilding the filters.
let opened = null; // What the detail panel shows: { view, query, row }.

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function saveFilters() {
  try { localStorage.setItem('filters', JSON.stringify(app.filters)); } catch { /* Private window: filters last until it closes. */ }
}
const route = () => {
  const [name, ...rest] = decodeURIComponent(location.hash.slice(1)).split('/');
  return { name: VIEWS[name] || Object.hasOwn(PAGES, name) ? name : 'overview', arg: rest.join('/') };
};
const defOf = (name) => VIEWS[name] || PAGES[name];

/* ---------- Top bar and navigation ---------- */

function buildTop() {
  const s = app.state.settings;
  const box = (key, label, cls, after) => h('label', {}, label, h('input', {
    class: `field num ${cls}`, inputmode: 'numeric', value: silver(s[key]), 'aria-label': label,
    onchange: async (e) => {
      const n = amount(e.target.value);
      if (n !== null) await saveSettings({ [key]: n });
      e.target.value = silver(app.state.settings[key]);
    },
  }), after);
  $('top').replaceChildren(
    h('div', { class: 'brand' }, h('img', { src: '/icon.svg?v=2', alt: '' }), 'Albion Profit Finder'),
    box('budget', 'Silver to spend', 'money'),
    box('carry', 'Can carry', 'small', 'kg'),
    box('focusPerDay', 'Focus a day', 'small'),
    h('label', {}, h('input', { type: 'checkbox', checked: s.premium, onchange: (e) => saveSettings({ premium: e.target.checked }) }), 'Premium'),
    h('span', { class: 'spacer' }),
    h('div', { class: 'fresh', id: 'fresh' }),
    h('button', { class: 'btn', id: 'refresh', type: 'button', title: 'Refresh prices', 'aria-label': 'Refresh prices', onclick: async () => { app.state = await post('/api/refresh', {}); drawFresh(); setTimeout(poll, 400); } }, lineIcon('refresh'), h('span', {}, 'Refresh prices')),
    h('div', { class: 'update', id: 'update', role: 'status', hidden: true }),
    h('div', { class: 'update', id: 'found', role: 'status', hidden: true }),
  );
  drawFresh();
}

let hiddenUpdate = read('hiddenUpdate');
/** Tells about a newer version, until it is hidden. The version after that one is announced again. */
function drawUpdate() {
  const { update, version } = app.state;
  const box = $('update');
  const show = !!update && hiddenUpdate !== update;
  if (show && box.dataset.version !== update) {
    box.dataset.version = update;
    box.replaceChildren(h('span', {}, h('b', {}, `Version ${update} is out.`), ` You have ${version}.`),
      h('a', { href: DOWNLOAD, target: '_blank', rel: 'noopener' }, 'See what is new and download it'),
      h('button', { class: 'btn plain', type: 'button', onclick: () => {
        hiddenUpdate = update;
        try { localStorage.setItem('hiddenUpdate', JSON.stringify(update)); } catch { /* Then it is only hidden until the window closes. */ }
        box.hidden = true;
      } }, 'Hide'));
  }
  box.hidden = !show;
}

/** A new folder without settings, and a copy from the one before: offers to bring it all back. */
function drawFound() {
  const { found } = app.state;
  const box = $('found');
  box.hidden = !found;
  if (!found || box.firstChild) return;
  const answer = (body, text) => async () => {
    try {
      app.state = await post('/api/backup', body);
      if (body.skip) { drawFresh(); return; }
      toast(text);
      setTimeout(() => location.reload(), 600);
    } catch (err) { toast(err.message); }
  };
  const what = ['your settings', found.deals ? 'your profit log' : null, found.alerts ? 'your alerts' : null].filter(Boolean);
  box.replaceChildren(h('span', {}, h('b', {}, 'You have used this program before, in another folder.'), ` Bring back ${and(what)} from ${new Date(found.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}?`),
    h('button', { class: 'btn main-btn', type: 'button', onclick: answer({}, 'Everything is back') }, 'Bring it back'),
    h('button', { class: 'btn plain', type: 'button', onclick: answer({ skip: true }) }, 'Start without it'));
}

function drawFresh() {
  const { state } = app;
  if ($('update')) { drawUpdate(); drawFound(); }
  const box = $('fresh');
  if (!box) return;
  const p = state.progress;
  $('refresh').disabled = !!p;
  if (p) {
    const bar = h('i');
    bar.style.width = p.total ? `${(p.done / p.total) * 100}%` : '10%';
    const what = { prices: 'Loading prices', 'sales history': 'Loading sales history' }[p.what] || p.what;
    const wait = state.waiting > 3 ? `, waiting ${about(state.waiting)} for the price service` : '';
    box.replaceChildren((p.total ? `${what}, ${p.done} of ${p.total}` : what) + wait, h('div', { class: 'meter' }, bar));
  } else {
    const min = Math.floor((state.now - state.pricesAt) / 60_000);
    box.replaceChildren(
      state.gold ? h('span', { class: 'gold' }, 'Gold ', h('span', { class: 'num' }, silver(state.gold.price))) : '',
      seenLine(state) || (state.pricesAt ? `Prices fetched ${min < 1 ? 'just now' : `${age(min)} ago`}` : 'No prices yet'),
    );
  }
}

function drawNav() {
  const here = route().name;
  const link = (name) => {
    const v = defOf(name);
    return h('a', { href: `#${name}`, 'aria-current': here === name ? 'page' : null, 'data-group': v.group }, lineIcon(name), v.name);
  };
  const out = (href, icon, text) => h('a', { href, target: '_blank', rel: 'noopener', title: 'Opens GitHub in your browser', 'data-group': 'Program' }, lineIcon(icon), text);
  const groups = {};
  for (const [k, v] of Object.entries(VIEWS)) (groups[v.group] ??= []).push(link(k));
  groups.Trade.push(link('trip'), link('prices'));
  groups.Make.push(link('manual'));
  groups.Island.push(link('places'));
  groups.Personal = ['specs', 'next', 'log', 'alerts'].map(link);
  $('nav').replaceChildren(
    link('overview'), link('day'),
    ...Object.entries(groups).flatMap(([g, links]) => [h('h2', {}, g), ...links]),
    h('div', { class: 'foot' }, link('settings'), out(tipLink(app.state.version), 'tips', 'Tips and recommendations'), out(REPO, 'repo', 'The program on GitHub')),
  );
}

export async function saveSettings(change, redraw = draw) {
  try {
    app.state = await post('/api/settings', change); // Only what changed: the program may have read new specs meanwhile.
    toast('Saved');
    drawFresh();
    if (route().name !== 'settings') redraw();
    poll();
  } catch (err) {
    toast(err.message);
  }
}

/* ---------- Result pages ---------- */

const valuesFor = (view) => {
  const out = {};
  for (const f of defOf(view).filters) if (f.type !== 'setting') out[f.key] = f.value ?? '';
  Object.assign(out, app.filters[view]);
  // Chosen before that place was removed or switched off. "An island in any city" is for those without one of their own.
  if (/^hideout|^island:/.test(out.city || '') && !myPlaces().some((x) => x.pick === out.city)) out.city = '';
  if (out.city === 'island' && app.state.places.islands.length) out.city = '';
  const { cities } = app.state.settings;
  for (const key of ['city', 'from', 'to', 'start']) if (app.state.cities.includes(out[key]) && !cities.includes(out[key])) out[key] = ''; // Chosen before the city was left out.
  return out;
};

/** "Count market taxes" with today's rates, which depend on premium. */
export const taxLabel = () => h('span', { title: 'Sales tax is 4% with premium and 8% without. A sell order also costs a 2.5% setup fee.' }, `Count market taxes (${rate(app.state.taxes?.sale ?? 0.04)} + ${rate(app.state.taxes?.setup ?? 0.025)})`);

/** A switch for every city. One that is off is left out of every search, on all pages. */
function cityBar(redraw) {
  const box = h('div', { class: 'towns', role: 'group', 'aria-label': 'Cities to include' });
  const on = (b) => b.getAttribute('aria-pressed') === 'true';
  const show = () => { for (const b of box.querySelectorAll('button')) b.setAttribute('aria-pressed', String(app.state.settings.cities.includes(b.value))); };
  box.append(h('span', { class: 'dim' }, 'Cities, click to leave one out'), ...app.state.cities.slice(1).map((c) => h('button', {
    class: 'town', type: 'button', value: c,
    onclick: async (e) => {
      const b = e.currentTarget;
      b.setAttribute('aria-pressed', String(!on(b)));
      const cities = [...box.querySelectorAll('button')].filter(on).map((x) => x.value);
      if (cities.length) await saveSettings({ cities }, redraw);
      else toast('At least one city has to stay');
      show();
    },
  }, stop(c))));
  show();
  return box;
}

/** The player's own islands and hideouts that can be used right now. */
const myPlaces = () => [...app.state.places.islands, ...app.state.places.hideouts].filter((x) => x.here);

/** The station fees of a page, each with the places it is for. They are settings, so every page shares them. */
function feesOf(f) {
  const s = () => app.state.settings;
  const own = (kind) => app.state.places[kind].filter((x) => x.here).map((x) => ({
    label: `Fee ${kind === 'islands' ? 'on' : 'in'} ${x.name}`, value: () => s()[kind].find((y) => y.id === x.id)?.fee ?? 0,
    change: (fee) => ({ [kind]: s()[kind].map((y) => (y.id === x.id ? { ...y, fee } : y)) }), matters: (pick) => (pick ? pick === x.pick : x.craft),
  }));
  const station = { label: 'Station fee per 100 nutrition', value: () => s().stationFee, change: (stationFee) => ({ stationFee }), matters: (pick) => !String(pick).includes(':') };
  return f.type === 'place' ? [station, ...own('islands'), ...own('hideouts')] : [station];
}

/** A box for a setting that belongs to the page. `help` explains it when it is pointed at. */
function feeBox(fee, onchange) {
  let wait;
  const commit = async (el) => {
    clearTimeout(wait);
    if (el.value !== '' && Number(el.value) !== fee.value()) await saveSettings(fee.change(Number(el.value)), onchange);
  };
  return h('label', { title: fee.help }, fee.label, h('input', {
    class: 'field small num', type: 'number', min: 0, step: 'any', value: fee.value(),
    oninput: (e) => { const el = e.target; clearTimeout(wait); wait = setTimeout(() => commit(el), 600); },
    onchange: async (e) => { const el = e.target; await commit(el); el.value = fee.value(); },
  }));
}

/**
 * The filters of a page: what to look for, then tiers and ticks, then the limits. Three limits or more are folded away
 * behind a sentence that says what each is set to.
 */
function filterBar(view, onchange) {
  const now = valuesFor(view);
  const fees = new Map();
  const words = h('span');
  const reset = h('button', { class: 'btn plain', type: 'button', onclick: () => { delete app.filters[view]; saveFilters(); draw(); } }, 'Reset');
  const showFees = () => {
    const values = valuesFor(view);
    for (const [fee, el] of fees) el.hidden = !fee.matters(values.city);
    const said = [];
    for (const f of defOf(view).filters) {
      const v = f.type === 'setting' ? app.state.settings[f.key] : values[f.key];
      if (f.say) said.push([f.say(v), f.type === 'setting' ? v !== (f.usual ?? 0) : v !== (f.value ?? '')]);
      if (f.fees) for (const fee of fees.keys()) if (fee.matters(values.city)) said.push([`${fee.label[0].toLowerCase()}${fee.label.slice(1)} ${silver(fee.value())}`.replace(' per 100 nutrition', ''), false]);
    }
    words.replaceChildren(...said.flatMap(([text, changed], k) => [k ? ', ' : '', h('span', { class: changed ? 'set' : null }, k ? text : text[0].toUpperCase() + text.slice(1))]));
    reset.hidden = !defOf(view).filters.some((f) => f.type !== 'setting' && values[f.key] !== (f.value ?? '') && Object.hasOwn(app.filters[view] || {}, f.key));
  };
  const changed = () => { showFees(); onchange(); };
  const set = (key, value) => {
    app.filters[view] = { ...app.filters[view], [key]: value };
    saveFilters();
    changed();
  };
  let wait;
  const later = (key) => (e) => { clearTimeout(wait); const v = e.target.value; wait = setTimeout(() => set(key, v), 350); };
  const control = (f) => {
    const v = now[f.key];
    if (f.type === 'seg') return h('fieldset', {}, h('legend', {}, f.label), seg(f.options, v, (x) => set(f.key, x), f.label));
    if (f.type === 'check') return h('label', {}, h('span', { class: 'check' }, h('input', { type: 'checkbox', checked: v === true, onchange: (e) => set(f.key, e.target.checked) }), f.key === 'tax' ? taxLabel() : f.label));
    if (f.type === 'tiers') {
      const on = new Set(v ? v.split(',') : []);
      return h('fieldset', {}, h('legend', {}, f.label), h('div', { class: 'seg' }, f.options.map((o) => h('button', {
        type: 'button', class: `${f.key === 'ench' ? 'e' : 't'}${o}`, 'aria-pressed': String(on.has(String(o))),
        onclick: (e) => {
          const k = String(o);
          if (!on.delete(k)) on.add(k);
          e.currentTarget.setAttribute('aria-pressed', String(on.has(k)));
          set(f.key, [...on].join(','));
        },
      }, f.key === 'ench' ? `.${o}` : String(o)))));
    }
    if (f.type === 'place') {
      const { cities } = app.state.settings;
      const { islands, hideouts } = app.state.places;
      const option = (o, text, disabled) => h('option', { value: o, selected: o === v, disabled }, text);
      return h('label', {}, f.label, h('select', { class: 'field', onchange: (e) => set(f.key, e.target.value) },
        option('', f.any), h('optgroup', { label: 'Cities' }, cities.map((c) => option(c, c))),
        h('optgroup', { label: 'Your islands' }, islands.length ? islands.map((x) => option(x.pick, x.name, !x.here)) : option('island', 'An island in any city')),
        h('optgroup', { label: 'Your hideouts' }, hideouts.length ? hideouts.map((x) => option(x.pick, x.name, !x.here)) : option('hideout', 'Add one under Islands and hideouts', true)),
        h('optgroup', { label: 'Rests' }, RESTS.map((c) => option(c, c)))));
    }
    if (f.type === 'ground') {
      const mine = myPlaces().filter((x) => x[f.what] > 0);
      const option = (o, text) => h('option', { value: o, selected: o === v }, text);
      return h('label', {}, f.label, h('select', { class: 'field', onchange: (e) => set(f.key, e.target.value) }, option('', mine.length ? 'All my islands' : 'Best city'),
        mine.length ? h('optgroup', { label: 'Your islands' }, mine.map((x) => option(x.pick, x.name))) : null,
        h('optgroup', { label: f.what === 'farm' ? 'One plot beside' : 'One labourer beside' }, app.state.settings.cities.map((c) => option(c, c)))));
    }
    if (f.type === 'setting') return feeBox({ label: f.label, help: f.help, value: () => app.state.settings[f.key], change: (n) => ({ [f.key]: n }) }, changed);
    if (f.type === 'amount') {
      return h('label', {}, f.label, h('input', {
        class: 'field money num', inputmode: 'numeric', value: v ? silver(Number(v)) : '', placeholder: '0',
        onchange: (e) => { const n = amount(e.target.value); e.target.value = n ? silver(n) : ''; set(f.key, n ? String(n) : ''); },
      }));
    }
    if (f.type === 'select' || f.type === 'city') {
      const options = f.type === 'city' ? [['', f.any], ...app.state.settings.cities.map((c) => [c, c])] : f.options;
      return h('label', {}, f.label, h('select', { class: 'field', onchange: (e) => set(f.key, e.target.value) },
        options.map(([o, text]) => h('option', { value: o, selected: o === v }, text))));
    }
    return h('label', {}, f.label, h('input', {
      class: `field ${f.type === 'number' ? 'small num' : ''}`, type: f.type === 'number' ? 'number' : 'search', min: f.type === 'number' ? 0 : null, value: v, oninput: later(f.key),
    }));
  };
  const parts = { main: [], ways: [], levels: [], ticks: [], limits: [] };
  for (const f of defOf(view).filters) {
    parts[f.say ? 'limits' : f.type === 'tiers' ? 'levels' : f.type === 'check' ? 'ticks' : f.type === 'seg' ? 'ways' : 'main'][f.key === 'text' ? 'unshift' : 'push'](control(f));
    for (const fee of f.fees ? feesOf(f) : []) {
      fees.set(fee, feeBox(fee, changed));
      parts.limits.push(fees.get(fee));
    }
  }
  showFees();
  const few = parts.limits.length < 3;
  // Artefact melding starts with the tier, as the Artifact Foundry does.
  if (defOf(view).filters[0].type === 'tiers') parts.main.unshift(...parts.levels.splice(0), ...parts.ways.splice(0, 2));
  parts.main.push(...parts.ways, ...(few ? parts.limits : []));
  const ticks = [parts.ticks.length ? h('div', { class: 'ticks' }, parts.ticks) : null, reset];
  return h('div', { class: 'filters' },
    h('div', { class: 'line-of' }, parts.main, parts.levels.length ? null : ticks),
    parts.levels.length ? h('div', { class: 'line-of' }, parts.levels, ticks) : null,
    few ? null : h('details', { class: 'limits', open: app.filters.limits?.open === true, ontoggle: (e) => { app.filters.limits = { open: e.currentTarget.open }; saveFilters(); } },
      h('summary', {}, lineIcon('choices'), words, h('span', { class: 'more' }, 'Change')), h('div', { class: 'line-of' }, parts.limits)));
}

function queryFor(view) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(valuesFor(view))) {
    if (v === true) q.set(k, '1');
    else if (v === false) q.set(k, '0');
    else if (v !== '') q.set(k, v);
  }
  // An emptied number box means no limit, not the built-in one.
  if (defOf(view).filters.some((f) => f.key === 'vol') && valuesFor(view).vol === '') q.set('vol', '0');
  if (VIEWS[view]) q.set('sort', app.sort[view] || VIEWS[view].sort || 'total');
  return q;
}

export function itemCell(r, asButton = true) {
  const more = [r.maxQ > 1 ? QUALITY[r.q] : null, r.makes > 1 ? `makes ${small(Math.round(r.makes * 10) / 10)}` : null, r.tag || null, r.unchecked ? 'not checked' : null].filter(Boolean).join(', ');
  const falling = r.falling ? h('span', { class: 'falls', title: `What it sells for in ${r.to} has come down in the last two days` }, `${more ? ', ' : '  '}price down ${percent(-r.falling)}`) : null;
  return h(asButton ? 'button' : 'span', { class: 'item', type: asButton ? 'button' : null }, pic(r.id, r.q),
    h('span', { class: 'name' }, r.name), h('span', { class: 'sub' }, r.tier ? level(r.tier, r.ench) : null, more ? `  ${more}` : '', falling));
}

/** Green is what can be counted on. What rests on an old price is not green until somebody has looked. */
const gainClass = (r) => (r.total < 0 ? 'bad' : r.total > 0 ? (r.fresh === false ? 'maybe' : 'good') : '');
/** What a page's results count for next to those of other pages, going by the log. */
const learned = (view) => app.state.learned?.[view];
const expected = (view, r) => r.total * (r.total > 0 ? learned(view)?.factor ?? 1 : 1);

const how = (r) => ({ now: 'buy order', order: 'sell order' }[r.how] || '');
const routeCell = (r) => h('div', { class: 'route' }, stop(r.from, r.supply && `from ${r.supply}`, r.flag), r.to ? (r.to === r.from ? h('span', { class: 'stop' }, h('small', {}, `Sell here, ${how(r)}`)) : stop(r.to, how(r))) : null);

const buyPrices = (r) => pricesIn(r.lines.filter((l) => l.silver < 0));
const sellPrices = (r) => pricesIn(r.lines.filter((l) => l.silver > 0));

/** Says that prices can be changed, and how many the player has changed. */
function ownLine() {
  const n = app.state.own;
  return n ? [h('a', { href: '#prices', class: 'mine' }, n > 1 ? `${silver(n)} of your own prices are in use` : 'One of your own prices is in use')] : ['Double-click a price to use your own'];
}

function cell(key, r) {
  const n = (text, cls = '') => h('span', { class: `num ${cls}` }, text);
  switch (key) {
    case 'item': return itemCell(r);
    case 'route': return routeCell(r);
    case 'sellin': return h('div', { class: 'route' }, stop(r.to, how(r)));
    case 'load': return n(silver(r.load));
    case 'each': return n(small(r.net));
    case 'perKg': return n(silver(r.perKg));
    case 'cost': return n(silver(r.cost));
    case 'net': return n(silver(r.net));
    case 'profit': return n(silver(r.profit), r.profit < 0 ? 'bad' : '');
    case 'roi': return n(percent(r.roi));
    case 'units': return n(r.total < 0 ? '' : silver(r.units));
    case 'days': return n(silver(r.days));
    case 'total': return n(silver(r.total), `total ${gainClass(r)}`);
    case 'perHour': return h('span', { class: 'num', title: r.minutes ? `Counted as ${lasting(r.minutes)}. Change the times under Settings.` : null }, r.perHour > 0 ? silver(r.perHour) : '');
    case 'lose': return r.lose === undefined || r.total <= 0 ? '' : h('span', { class: 'num', title: 'How many of the trips through full-loot zones may end with losing everything before this no longer pays' }, `${oneIn(r.lose)} trips`);
    case 'perFocus': return n(small(r.perFocus));
    case 'vol': return n(r.vol === null ? '' : small(r.vol));
    default: return ageEl(r.age);
  }
}

/**
 * What to say while the price service keeps the order books waiting, and when to look again.
 * `again` runs until the check is done, unless the page has moved on.
 */
let lookAgain;
function pendingNote(box, data, again) {
  clearTimeout(lookAgain);
  if (!data.pending) { box.replaceChildren(); return; }
  box.replaceChildren(h('p', { class: 'notice' },
    `${data.pending === 1 ? 'One result is' : `${data.pending} results are`} not checked against the order book yet, because the price service is busy. The real profit is often much lower, since fewer may be for sale than it says. This updates by itself ${data.wait > 3 ? `in ${about(data.wait)}` : 'in a moment'}.`));
  const look = () => {
    if (!box.isConnected) return;
    if (editing()) lookAgain = setTimeout(look, 2000); // Not under someone who is typing a price.
    else again();
  };
  lookAgain = setTimeout(look, Math.min(Math.max(data.wait + 2, 3), 20) * 1000);
}

/** The open panel showed an unchecked result, and now the check is in. */
function checkedPanel(view, rows) {
  if (detail.hidden || opened?.view !== view || !opened.row.unchecked) return;
  const row = rows.find((r) => r.key === opened.row.key);
  if (row) { openDetail(view, row, opened.query, { stay: true }); return; }
  detail.replaceChildren(detail.querySelector('.head'), h('p', { class: 'notice' }, 'The order book is checked now: too few are really for sale at this price. That is why it left the list.'));
}

/** What to do with every plot or labourer, island by island. */
function planBox(view, rows = []) {
  const { what } = VIEWS[view];
  if (!rows.length && (what !== 'labourers' || !app.state.ready)) return '';
  const unit = (n, crew) => (what === 'farm' ? `${n} plot${n > 1 ? 's' : ''}` : crew ? `${people(crew.name, n)}, tier ${crew.tier}` : `${n} labourer${n > 1 ? 's' : ''}`);
  const sum = (list) => list.reduce((s, r) => s + r.total, 0);
  const picked = valuesFor(view).city;
  const list = myPlaces().filter((x) => x[what] > 0 && (!picked || picked === x.pick));
  if (!list.length) return '';
  const query = String(queryFor(view));
  return h('details', { class: 'plan', open: app.filters.plan?.open !== false, ontoggle: (e) => { app.filters.plan = { open: e.currentTarget.open }; saveFilters(); } },
    h('summary', {}, h('h2', {}, what === 'farm' ? 'What to put on your plots' : 'What to give your labourers'), h('span', { class: 'num total good' }, silver(sum(rows))), h('span', { class: 'dim' }, 'a day')),
    h('div', { class: 'sections' }, list.map((x) => {
      const here = rows.filter((r) => r.ground === x.pick).sort((a, b) => b.total - a.total);
      const used = here.reduce((n, r) => n + r.units, 0);
      return h('section', { class: 'section' }, h('header', {}, h('h3', {}, stop(x.name, null, x.flag)), h('span', { class: 'num total good' }, silver(sum(here)))),
        here.map((r) => h('button', { class: 'pick', type: 'button', onclick: () => openDetail(view, r, query) },
          h('span', { class: 'item' }, pic(r.id, r.q), h('span', { class: 'name' }, `${r.name} `, level(r.tier, r.ench)),
            h('span', { class: 'sub' }, unit(r.units, r.crew) + (r.supply ? `, journal${r.units > 1 ? 's' : ''} from ${r.supply}` : '') + (r.focused ? `, ${r.focused === r.units ? 'all' : r.focused} with focus` : '') + (r.tag === 'Raise' ? ', raise' : ''))),
          h('span', { class: 'right num' }, silver(r.total)))),
        used < x[what] ? h('p', { class: 'dim' }, what === 'farm' ? `Nothing pays for the other ${unit(x[what] - used)} right now.`
          : idle(x, here)) : null);
    })), h('p', { class: 'dim' }, what === 'farm'
      ? (valuesFor(view).shop === 'keep' ? '' : 'Eggs and milk are left out, because you need the grown animals first. Pick them under Type to plan with them.')
      : kindless(list) ? 'A labourer only takes journals of their own kind. For the ones without a kind, this is also what to hire.'
        : 'Each of your labourers gets a journal of their own kind, and never one above their tier.'));
}

/** Which labourers of an island get nothing, and where a journal for them was looked for. */
function idle(x, here) {
  const left = new Map(x.crew.map((w) => [w.name, 0]));
  for (const w of x.crew) left.set(w.name, left.get(w.name) + w.n);
  let rest = kindless([x]);
  for (const r of here) {
    if (r.crew) left.set(r.crew.name, left.get(r.crew.name) - r.units);
    else rest -= r.units;
  }
  const who = [...left].filter(([, n]) => n > 0).map(([name, n]) => people(name, n));
  if (rest > 0) who.push(who.length || here.length ? `${rest} without a kind` : `${rest} labourer${rest > 1 ? 's' : ''}`);
  return `No journal for ${and(who)} that pays and fits your silver${valuesFor('labour').buyWhere === 'city' ? ` in ${x.city}. Allow journals from any city to find more` : ` in the cities you have switched on`}.`;
}

/** How many labourers on these islands have no kind yet. */
const kindless = (list) => list.reduce((n, x) => n + x.labourers - x.crew.reduce((m, w) => m + w.n, 0), 0);

/** Without an island of their own the figures are for one plot, and the page says how to get more out of it. */
function groundLine(view) {
  const { what } = VIEWS[view];
  if (!what) return '';
  const mine = myPlaces().filter((x) => x[what] > 0);
  const n = mine.reduce((s, x) => s + x[what], 0);
  const link = (text) => h('a', { href: '#places' }, text);
  if (!mine.length) return h('p', { class: 'intro' }, link('Add your islands'), what === 'farm' ? ' to see what all your plots earn, and what to put on each.' : ' to see what all your labourers earn, and what to give each.');
  return h('p', { class: 'intro' }, `Counting ${what === 'farm' ? `${n} plot${n > 1 ? 's' : ''}` : `${n} labourer${n > 1 ? 's' : ''}`} on ${mine.length > 1 ? `${mine.length} islands` : mine[0].name}. `,
    what === 'labourers' && kindless(mine) ? [`${kindless(mine) === n ? 'Which kinds they are is not filled in' : `${kindless(mine)} of them have no kind yet`}, so the plan picks what pays best. `, link('Choose the kinds')] : link('Change them'));
}

/** Whose specs the focus is counted with, once focus is used. */
function focusLine(view, again) {
  if (valuesFor(view).focus !== true) return '';
  const { settings } = app.state;
  const { list, now } = charactersOf(settings);
  const link = (text) => h('a', { href: '#specs' }, text);
  if (!now || (now.empty && list.length === 1)) return h('p', { class: 'intro' }, 'Focus is counted at its full cost, without any specs. ', link('Add your specs'));
  return h('p', { class: 'intro' }, 'Focus is counted with the specs of ', list.length > 1 ? characterMenu(settings, (character) => saveSettings({ character }, again)) : now.name, '. ', link('Change them'));
}

async function results(view) {
  const v = VIEWS[view];
  const count = h('p', { class: 'count', role: 'status' });
  const own = h('p', { class: 'count own' });
  const watch = h('div', { class: 'count' });
  const busy = h('div', { role: 'status' });
  const planned = h('div');
  const ground = h('div');
  const focus = h('div');
  const holder = h('div');
  /** quiet: only look whether the order books have come in, and leave the list alone until they have. */
  const load = async ({ quiet = false } = {}) => {
    const mine = ++request;
    if (!quiet) holder.firstChild?.setAttribute('aria-busy', 'true');
    if (!holder.firstChild) count.textContent = 'Searching';
    let data;
    try {
      data = await get(`/api/find/${view}?${queryFor(view)}${quiet ? '&wait=0' : ''}`);
    } catch (err) {
      if (mine !== request) return;
      if (quiet) { lookAgain = setTimeout(() => { if (busy.isConnected) load({ quiet: true }); }, 10_000); return; }
      count.textContent = err.message;
      holder.replaceChildren();
      planned.replaceChildren();
      return;
    }
    if (mine !== request) return;
    pendingNote(busy, data, () => load({ quiet: true }));
    if (quiet && data.pending) return;
    if (quiet) checkedPanel(view, data.rows);
    shownAt = stamp();
    own.replaceChildren(...ownLine());
    planned.replaceChildren(planBox(view, data.plan));
    ground.replaceChildren(groundLine(view));
    focus.replaceChildren(focusLine(view, load));
    const alone = !!v.what && !myPlaces().some((x) => x[v.what] > 0);
    watch.replaceChildren(...(data.rows.length ? watchPage(view, String(queryFor(view)), data.rows, app.state.settings.server) : []));
    const old = data.rows.filter((r) => !r.fresh);
    const cols = v.columns.filter((c) => !(alone && (c === 'units' || (c === 'total' && view === 'labour'))));
    if (v.perFocus && valuesFor(view).focus === true) cols.splice(cols.indexOf('total') + 1, 0, 'perFocus');
    count.textContent = data.rows.length ? `${data.found > data.rows.length ? `Best ${data.rows.length} of ${silver(data.found)}` : `${data.rows.length} found`}${old.length && old.length < data.rows.length ? `, ${data.rows.length - old.length} with fresh prices` : ''}${data.error ? `. Order books could not be checked: ${data.error}` : ''}` : '';
    if (!data.rows.length) { holder.replaceChildren(empty()); return; }
    if (view === 'meld') count.textContent += `, ${data.rows.filter((r) => r.total > 0).length} of them profitable`;
    const by = app.sort[view] || (alone && view === 'labour' ? 'profit' : v.sort) || 'total';
    holder.replaceChildren(h('table', { class: 'rows' },
      h('thead', {}, h('tr', {}, cols.map((c) => {
        const col = COLUMNS[c];
        const text = (alone && v.alone?.[c]) || v.labels?.[c] || col.label;
        return h('th', { class: `${col.left ? 'left' : ''} ${col.hide || ''}`, scope: 'col', 'aria-sort': by === c ? (c === 'cost' || c === 'age' ? 'ascending' : 'descending') : null },
          col.sort ? h('button', { type: 'button', onclick: () => { app.sort[view] = c; load(); } }, text) : text);
      }))),
      h('tbody', {}, data.rows.flatMap((r) => {
        const show = () => { for (const x of tr.parentNode.children) x.classList.toggle('on', x === tr); openDetail(view, r, String(queryFor(view))); };
        let wait;
        const tr = h('tr', {
          class: !detail.hidden && opened?.view === view && opened.row.key === r.key ? 'on' : null,
          onclick: (e) => {
            clearTimeout(wait);
            // The first half of a double-click on a price must not open the panel: that would move the price away.
            if (!e.target.closest('.price')) show();
            else if (e.detail < 2) wait = setTimeout(show, 280);
          },
        }, cols.map((c) => {
          const td = h('td', { class: `${COLUMNS[c].left ? 'left' : ''} ${COLUMNS[c].hide || ''}` }, cell(c, r));
          return c === 'cost' ? editable(td, buyPrices(r), pricesChanged) : c === 'net' || c === 'each' ? editable(td, sellPrices(r), pricesChanged) : td;
        }));
        // Fresh prices come first, however the list is sorted. Under this line are the ones that rest on an older one.
        return r === old[0] ? [h('tr', { class: 'part-of' }, h('td', { colspan: cols.length }, h('b', {}, 'Look at these in the game first.'), ' A price they rest on is more than 3 hours old, or not in the order book any more.')), tr] : [tr];
      }))));
  };
  let bar = filterBar(view, load);
  main.replaceChildren(h('h1', {}, v.name), h('p', { class: 'intro' }, v.intro), ground, v.bonus ? bonusLine(v.bonus) : '', status(), h('div', { class: 'controls' }, bar, cityBar(() => {
    const next = filterBar(view, load); // The menus only offer the cities that are left.
    bar.replaceWith(next);
    bar = next;
    load();
  })), focus, planned, h('div', { class: 'counts' }, count, watch, own), busy, holder);
  reload = load;
  await load();
}

function bonusLine(matters = () => true) {
  const bonuses = app.state.bonuses.filter((b) => matters(b.cat));
  if (!bonuses.length) return '';
  return h('p', { class: 'intro today' }, 'Extra return today: ', bonuses.map((b, k) => [k ? ', ' : '', h('b', {}, `${category(b.cat)} +${Math.round(b.value * 100)}%`)]), '. Already counted below.');
}

/** Says what is missing while it is still being fetched, and what went wrong. */
function status() {
  const box = h('div', { id: 'status' });
  fillStatus(box);
  return box;
}
function fillStatus(box = $('status')) {
  if (!box) return;
  const { state } = app;
  const out = [];
  if (state.error) out.push(h('p', { class: 'notice' }, `${state.error}. ${state.pricesAt ? 'The last known prices are shown.' : 'Check your internet connection and press Refresh prices.'}`));
  else if (!state.historyAt) out.push(h('p', { class: 'notice' }, 'Sales history is still loading. Until it is done, only sales to buy orders can be worked out.'));
  box.replaceChildren(...out);
}

const empty = () => h('p', { class: 'intro' }, app.state.ready
  ? 'Nothing profitable matches these filters right now. Allow older prices, a lower return or fewer sales a day to see more.'
  : 'Prices are on their way. The list fills in by itself.');

/* ---------- Overview ---------- */

async function overview() {
  const busy = h('div', { role: 'status' });
  const holder = h('div');
  main.replaceChildren(h('h1', {}, 'What pays best right now'),
    h('p', { class: 'intro' }, `Limited to what you can pay for, carry and sell in a day with ${silver(app.state.settings.budget)} silver. Pick a line to see the full calculation.`), bonusLine(), status(), cityBar(draw), busy, holder);
  reload = draw;
  await fillOverview(busy, holder);
}

async function fillOverview(busy, holder, quiet = false) {
  const mine = ++request;
  let data;
  try {
    data = await get(`/api/overview${quiet ? '?wait=0' : ''}`);
  } catch (err) {
    if (mine !== request) return;
    if (quiet) lookAgain = setTimeout(() => { if (busy.isConnected) fillOverview(busy, holder, true); }, 10_000);
    else holder.replaceChildren(h('p', {}, err.message));
    return;
  }
  if (mine !== request) return;
  pendingNote(busy, data, () => fillOverview(busy, holder, true));
  if (quiet && data.pending) return;
  if (quiet && opened) checkedPanel(opened.view, data.sections.find((s) => s.view === opened.view)?.rows || []);
  shownAt = stamp();
  const unit = (view, r) => ({
    farm: r.places ? `${r.units} plot${r.units > 1 ? 's' : ''}, a day` : 'per plot a day', labour: r.places ? `${r.units} labourer${r.units > 1 ? 's' : ''}, a day` : 'per job',
  }[view]);
  holder.replaceChildren(lead(data.sections), h('div', { class: 'sections' }, data.sections.map((s) => h('section', { class: 'section', 'data-group': VIEWS[s.view].group },
    h('header', {}, h('h2', {}, lineIcon(s.view), VIEWS[s.view].name), h('a', { href: `#${s.view}`, 'aria-label': `See all ${VIEWS[s.view].name.toLowerCase().replace('black market', 'Black Market')}` }, s.rows.length ? 'See all' : 'Open')),
    s.rows.length ? s.rows.map((r) => h('button', { class: 'pick', type: 'button', onclick: () => openDetail(s.view, r, String(new URLSearchParams(s.query))) },
      h('span', { class: 'item' }, pic(r.id, r.q), h('span', { class: 'name' }, `${r.name} `, level(r.tier, r.ench)),
        h('span', { class: 'sub leg' }, stop(r.from, null, r.flag), r.to && r.to !== r.from ? stop(r.to) : null, [r.maxQ > 1 && ['flips', 'trade', 'enchant'].includes(s.view) ? QUALITY[r.q] : null, r.unchecked ? 'not checked' : null].filter(Boolean).join(', '), staleEl(r))),
      h('span', { class: 'right' }, h('div', { class: `num total ${gainClass(r)}` }, silver(r.total)), h('div', { class: 'dim num' }, unit(s.view, r) || (r.units > 1 ? `${silver(r.units)} at ${silver(r.profit)}` : 'for one'))))) : h('p', { class: 'dim' }, 'Nothing profitable right now.')))));
}

/**
 * The best deal of the moment, and next to it the best of every way to earn. What is not checked yet waits, and what rests on an old
 * price comes after everything that does not. When the log says that a page promises too much, that is taken off here.
 */
function lead(sections) {
  const best = sections.map((s) => {
    const good = s.rows.filter((r) => !r.unchecked && r.total > 0);
    const r = (good.some((x) => x.fresh) ? good.filter((x) => x.fresh) : good).reduce((a, x) => (!a || x.total > a.total ? x : a), null);
    return { s, r, worth: r && expected(s.view, r) };
  }).filter((x) => x.r).sort((a, b) => b.r.fresh - a.r.fresh || b.worth - a.worth);
  if (best.length < 2) return '';
  const [{ s, r, worth }] = best;
  const most = Math.max(...best.map((x) => x.worth));
  const log = Math.abs(worth / r.total - 1) > 0.01;
  return h('section', { class: 'lead', 'aria-label': 'The best of each way to earn' },
    h('div', { class: 'deal' }, pic(r.id, r.q, true),
      h('div', {}, h('p', { class: 'dim' }, `${VIEWS[s.view].name}, ${r.units > 1 ? `${silver(r.units)} at ${silver(r.profit)}` : 'one'}`),
        h('h2', {}, `${r.name} `, r.tier ? level(r.tier, r.ench) : null), h('p', { class: 'leg' }, stop(r.from, null, r.flag), r.to && r.to !== r.from ? stop(r.to) : null)),
      h('div', { class: 'sum' }, h('div', {}, h('span', { class: `num ${gainClass(r)}` }, silver(worth)), h('span', { class: 'dim' }, [r.fresh ? (log ? 'to expect going by your log' : 'profit after everything you pay') : `if a price from ${age(r.age)} ago still holds`, r.perHour > 0 ? `, ${silver(r.perHour * worth / r.total)} an hour` : '', log ? `. The numbers alone say ${silver(r.total)}` : ''])),
        h('button', { class: 'btn main-btn', type: 'button', onclick: () => openDetail(s.view, r, String(new URLSearchParams(s.query))) }, 'See what to do')), split(r.lines)),
    h('div', {}, h('h3', {}, 'The best of each way to earn'), h('ol', { class: 'ranks' }, best.map((x, k) => {
      const bar = h('i');
      bar.style.width = `${(x.worth / most) * 100}%`;
      return h('li', { class: [k ? '' : 'first', x.r.fresh ? '' : 'old'].join(' ').trim() || null }, h('a', { href: `#${x.s.view}` }, VIEWS[x.s.view].name, bar, h('span', { class: 'num' }, silver(x.worth))));
    })), best.some((x) => !x.r.fresh) ? h('p', { class: 'dim' }, 'A hollow bar rests on a price that is more than 3 hours old.') : null));
}

/* ---------- Detail panel ---------- */

/** The plan in order: what to buy and how much to pay at most, what to do with it, where to sell. */
function todo(view, r) {
  if (view === 'farm' || r.total <= 0) return null;
  const n = r.units;
  const many = n > 1;
  const each = many ? ' each' : '';
  const it = many || r.makes > 1 ? 'them' : 'it';
  const times = many ? `${silver(n)} times` : 'once';
  if (view === 'labour') {
    return h('ol', { class: 'todo' }, r.buys.map((b) => editable(h('li', {}, `${b.order ? `Place a buy order for ${silver(b.amount)} ${b.name} in ${b.city} at` : `Buy ${silver(b.amount)} ${b.name} in ${b.city} at about`} ${silver(b.top)}${b.amount > 1 ? ' each' : ''}.${b.amount > 1 && !b.order ? ' Look how many there are at that price first.' : ''}`), b.order ? buyPrices(r) : [b.ref], pricesChanged)),
      h('li', {}, `Hand ${it} to your ${r.crew ? people(r.crew.name, n).replace(/^\S+ /, '') : `labourer${many ? 's' : ''}`} ${r.places ? `on ${r.from}` : `on an island by ${r.from}`}.`), h('li', {}, 'Sell what comes back in the cities shown below.'));
  }
  const lines = r.buys
    ? r.buys.map((b) => ({ text: `Buy ${silver(b.amount)} ${b.name} in ${b.city}, paying up to ${silver(b.top)}${b.amount > 1 ? ' each' : ''}.`, prices: [b.ref] }))
    : view === 'gather' ? [`Gather ${silver(n)} ${r.name}.`] : view === 'trade' ? [{ text: `Place a buy order for ${silver(n)} in ${r.from} at ${silver(-r.lines[0].silver)}${each}.`, prices: buyPrices(r) }] : ['Buy the materials listed below.'];
  if (r.tag.startsWith('Enchant')) lines.push(`Raise ${it} to .${r.ench} with the runes, souls or relics.`);
  if (['craft', 'refine', 'food'].includes(view)) lines.push(`${view === 'refine' ? 'Refine' : 'Craft'} ${times} ${r.phrase}${r.focusCost ? `, using ${silver(r.focusCost * n)} focus` : ''}${many && r.lines.some((l) => l.text.startsWith('Materials returned')) ? ', and use what comes back for the next ones' : ''}.`);
  if (view === 'transmute') lines.push(`Transmute ${it} to ${r.tier}.${r.ench} in ${r.from}.`);
  if (r.journals) lines.splice(view === 'gather' ? 0 : lines.length - 1, 0, `Carry empty journals while you ${view === 'gather' ? 'gather' : 'craft'}, about ${small(Math.max(1, Math.ceil(r.journals.each * n)))} × ${r.journals.name}. Sell the full ones.`);
  if (view === 'meld') lines.push(`Choose ${r.phrase} at the Artifact Foundry in ${r.from}, and meld ${times}.`, 'Sell each artefact in the city shown below.');
  else if (r.how === 'now' && view === 'gather') lines.push({ text: `Sell to the buy orders in ${r.to}${r.sellDown ? `, down to ${silver(r.sellDown)} each` : ''}.`, prices: sellPrices(r) });
  else if (r.how === 'now') lines.push({ text: `Sell to the buy orders in ${r.to}${r.sellDown ? `, down to ${silver(r.sellDown)}${many || r.makes > 1 ? ' each' : ''}` : ''}.`, prices: sellPrices(r) });
  else {
    lines.push({ text: `${r.to === r.from ? 'List' : `Take ${it} to ${r.to} and list`} ${it} at about ${silver(r.price)}${each}.`, prices: sellPrices(r) });
  }
  return h('ol', { class: 'todo' }, lines.map((l) => (l.text ? editable(h('li', {}, l.text), l.prices, pricesChanged) : h('li', {}, l))));
}

/** What the profit at the top of the panel is for. */
function gainOf(view, r) {
  const n = silver(r.units);
  if (r.places) return `a day from ${n} ${view === 'farm' ? 'plot' : 'labourer'}${r.units > 1 ? 's' : ''}`;
  if (view === 'farm') return 'a day from one plot';
  if (r.units <= 1) return 'profit from one';
  return `profit from ${n} ${{ craft: 'crafts', refine: 'crafts', food: 'batches', meld: 'melds', gather: 'pieces', labour: 'jobs' }[view] || ''}`.trimEnd();
}

/** Where the silver of one sale goes: to what was bought, to fees and taxes, and to the player. */
function split(lines) {
  const back = (l) => l.text.startsWith('Materials returned');
  const sum = (test) => lines.filter(test).reduce((s, l) => s + l.silver, 0);
  const bought = -sum((l) => l.silver < 0 && l.ref) - sum(back);
  const fees = -sum((l) => l.silver < 0 && !l.ref);
  const got = sum((l) => l.silver > 0 && !back(l));
  const parts = [['', bought, 'what you buy'], ['fee', fees, 'fees and taxes'], ['win', got - bought - fees, 'profit']].filter(([, n]) => n / got >= 0.005);
  if (!(got > 0) || got - bought - fees <= 0 || bought < 0) return null;
  return [h('div', { class: 'parts-bar', 'aria-hidden': 'true' }, parts.map(([cls, n]) => { const el = h('i', { class: cls }); el.style.flex = String(n / got); return el; })),
    h('p', { class: 'key' }, parts.map(([cls, n, text], k) => h('span', { class: cls }, `${percent(k < parts.length - 1 ? n / got : 1 - parts.slice(0, -1).reduce((s, [, m]) => s + Math.round((m / got) * 100) / 100, 0))} ${text}`)))];
}

export function openDetail(view, r, query, { stay = false, notice = [] } = {}) {
  const scroll = stay ? detail.scrollTop : 0;
  opened = { view, query, row: r };
  const line = (text, note, value, cls = '', ref) => h('div', { class: cls }, h('dt', {}, text, note ? h('small', {}, note) : null),
    editable(h('dd', { class: `num ${value < 0 ? 'bad' : value > 0 || cls ? 'good' : ''}` }, value ? `${value > 0 && !cls ? '+' : ''}${silver(value)}`.replace('-', '−') : ''), ref ? [ref] : [], pricesChanged, { focus: true }));
  const sum = r.lines.reduce((s, l) => s + l.silver, 0);
  const one = { gather: 'one piece', craft: 'one craft', refine: 'one craft', food: 'one batch', meld: 'one meld', farm: r.places ? 'one plot, one harvest' : 'one harvest', labour: 'one job' }[view] || 'one';
  const what = (r.units > 1 && !r.places) || view === 'meld' ? `${one}, on average` : one;
  const steps = todo(view, r);
  detail.classList.toggle('enter', detail.hidden);
  detail.replaceChildren(...[
    h('div', { class: 'head' }, pic(r.id, r.q, true),
      h('div', {}, h('h2', {}, r.name), h('p', { class: 'dim' }, 'Tier ', level(r.tier, r.ench), `${r.maxQ > 1 ? `, ${QUALITY[r.q]}` : ''}${r.tag ? `, ${r.tag[0].toLowerCase()}${r.tag.slice(1)}` : ''}`)),
      h('button', { class: 'close', type: 'button', 'aria-label': 'Close details', onclick: closeDetail }, lineIcon('close'))),
    ...notice,
    h('p', { class: 'gain' }, h('span', { class: `num ${gainClass({ ...r, total: r.total || sum })}` }, silver(r.total || sum).replace('-', '−')), h('span', { class: 'dim' }, gainOf(view, r))),
    ...(split(r.lines) || []),
    ...factsOf(view, r),
    ...(steps ? [h('h3', {}, 'What to do'), steps] : []),
    h('h3', {}, `The numbers for ${what}`),
    h('dl', { class: 'ledger' }, r.lines.map((l) => line(l.text, l.note, l.silver, '', l.ref)), line('Profit', null, sum, 'sum')),
    ...(r.units > 1 ? [
      h('h3', {}, r.places ? `All ${silver(r.units)} ${view === 'farm' ? 'plots' : 'labourers'} on ${r.from}, a day` : view === 'flips' || view === 'trade' || view === 'enchant' ? `All ${silver(r.units)} together` : `${silver(r.units)} times`),
      h('dl', { class: 'ledger' }, line('You pay', null, -(r.spent ?? r.cost * r.units)), line(r.lines.some((l) => l.text.startsWith('Market taxes are not')) ? 'You get' : 'You get after taxes', null, r.earned ?? r.net * r.units), line('Profit', null, r.total, 'sum')),
    ] : []),
    ...(r.focusCost ? [h('p', { class: 'dim' }, `Uses ${silver(r.focusCost)} focus${r.perFocus ? ` each, worth ${small(r.perFocus)} silver a point` : ''}.`)] : []),
    ...(r.unchecked ? [h('p', { class: 'notice' }, 'This is not checked against the order book yet. The real profit is often much lower, since fewer may be for sale than it says.')] : []),
    ...(r.checked === false ? [h('p', { class: 'notice' }, 'The order book is missing recent entries for some of this, so how many you can do is a guess based on daily sales.')] : []),
    ...(view === 'meld' && r.total < 0 ? [h('p', { class: 'notice' }, 'This one loses silver on average right now.')] : []),
    ...(r.note ? [h('p', { class: 'notice' }, r.note)] : []),
    h('p', { class: 'dim' }, 'Double-click a price above to use your own.'),
    r.fresh === false ? null : h('p', { class: 'dim' }, `The oldest price used was seen ${r.age < 1 ? 'just now' : `${age(r.age)} ago`}. Check it in the game before you buy a lot.`),
    h('div', { class: 'actions' }, r.total > 0 ? doing(app, view, r) : null, h('a', { class: 'btn', href: `#prices/${encodeURIComponent(r.id)}` }, 'See all prices'),
      h('button', { class: 'btn plain', type: 'button', title: 'You can bring it back under Settings', onclick: () => hide(r) }, 'Never show this item')),
  ].filter(Boolean));
  detail.hidden = false;
  document.body.classList.add('with-detail');
  detail.scrollTop = scroll;
}

/** Leaves an item out of every list from now on. */
async function hide(r) {
  closeDetail();
  await saveSettings({ hidden: [...app.state.settings.hidden, r.id] }, () => reload());
  toast(`${r.name} is hidden. You can bring it back under Settings`);
}

/** What else there is to know before starting: old and falling prices, the time it takes, the trips it can lose and what the log says. */
function factsOf(view, r) {
  if (!(r.total > 0)) return [];
  const old = r.old || [];
  const log = learned(view);
  const facts = [
    r.perHour > 0 ? ['Per hour', silver(r.perHour), `counted as ${lasting(r.minutes)}`] : null,
    r.lose !== undefined ? ['Pays until you lose', `${oneIn(r.lose)} trips`, 'without your gear and mount'] : null,
    log ? ['Going by your log', silver(expected(view, r)), `you got ${percent(log.ratio)} of what ${log.count} deals like this promised`] : null,
  ].filter(Boolean);
  return [
    old.length ? h('div', { class: 'notice' }, h('div', {}, h('b', {}, 'Look at this in the game first'), h('ul', { class: 'plain' }, old.map((x) => h('li', {}, `${x.name} in ${x.city}: ${silver(x.price)}, seen ${age(x.age)} ago`))))) : null,
    r.falling ? h('p', { class: 'notice' }, `What this sells for in ${r.to} is ${percent(-r.falling)} lower in the last two days than earlier this week. It may be lower still by the time yours is sold.`) : null,
    facts.length ? h('dl', { class: 'facts' }, facts.map(([label, value, note]) => h('div', {}, h('dt', {}, label), h('dd', { class: 'num' }, value), h('dd', { class: 'dim' }, note)))) : null,
  ];
}

/** After prices were changed: the list again, and the panel with the new numbers. */
async function pricesChanged(state, changes, undo) {
  app.state = state;
  const was = detail.hidden ? null : opened;
  await reload();
  if (!was) return;
  if (was.query === null) { closeDetail(); return; } // Part of a plan, and the plan has been made again.
  const data = await get(`/api/find/${was.view}?${was.query}&key=${encodeURIComponent(was.row.key)}`).catch(() => null);
  if (!data || opened !== was || detail.hidden) return; // Something else was opened meanwhile.
  const [row] = data.rows;
  const back = h('button', { class: 'btn', type: 'button', onclick: async () => pricesChanged(await post('/api/prices', { prices: undo }), [], []) }, 'Undo my change');
  // A price that is not part of the best way any more would vanish from the panel without a word.
  const used = row ? pricesIn(row.lines) : [];
  const left = changes.some((c) => c.price && !used.some((x) => x.id === c.id && x.city === c.city && x.q === c.q && (x.side === c.side || x.own.includes(c.side))));
  if (row) {
    openDetail(was.view, row, was.query, left ? { notice: [h('p', { class: 'notice' }, 'With your price another way pays better, so the calculation shows that one now.'), h('div', { class: 'actions' }, back)] } : { stay: true });
    return;
  }
  detail.replaceChildren(detail.querySelector('.head'),
    h('p', { class: 'notice' }, 'With your price this no longer pays, or it no longer fits the filters. That is why it left the list.'),
    h('div', { class: 'actions' }, back, h('a', { class: 'btn', href: `#prices/${encodeURIComponent(was.row.id)}` }, 'See all prices')));
}
export function closeDetail() {
  detail.hidden = true;
  opened = null;
  document.body.classList.remove('with-detail');
  for (const x of main.querySelectorAll('tr.on')) x.classList.remove('on');
}

/* ---------- Routing and refreshing ---------- */

// A plan takes a few seconds to make. It is not made again for every page of the market that is looked at in the game.
const PLANS = new Set(['day', 'trip', 'next']);
const stamp = () => `${app.state.pricesAt}/${app.state.historyAt}/${app.state.settings.server}/${app.state.reader?.read?.changed || ''}${PLANS.has(route().name) ? '' : `/${app.state.reader?.market?.changed || ''}`}`;

async function draw() {
  const { name, arg } = route();
  app.tick = null;
  drawNav();
  shownAt = stamp();
  if (name === 'overview') await overview();
  else if (name === 'prices') await prices(main, arg, app);
  else if (name === 'manual') { const mine = ++request; await manualPage(main, arg, app, () => mine === request && route().name === 'manual'); }
  else if (name === 'specs') { const mine = ++request; await specsPage(main, app, saveSettings, () => mine === request && route().name === 'specs'); }
  else if (name === 'places') await placesPage(main, app, saveSettings);
  else if (name === 'day' || name === 'trip' || name === 'next') await planned(name);
  else if (name === 'log') { const mine = ++request; await logPage(main, app, () => mine === request && route().name === 'log'); }
  else if (name === 'alerts') { const mine = ++request; await alertsPage(main, arg, app, () => mine === request && route().name === 'alerts'); }
  else if (name === 'settings') await settingsPage(main, app, saveSettings);
  else await results(name);
}

/** The pages that put several things together: their filters on top, and under it what `show` makes of the answer. */
async function planned(name) {
  const page = { day: dayPage, trip: tripPage, next: nextPage }[name];
  const busy = h('div', { role: 'status' });
  const holder = h('div');
  const load = async ({ quiet = false } = {}) => {
    const mine = ++request;
    if (!quiet) holder.setAttribute('aria-busy', 'true');
    if (!holder.firstChild) holder.replaceChildren(h('p', { class: 'intro' }, 'Working it out'));
    let data;
    try {
      data = await get(`/api/${name}?${queryFor(name)}${quiet ? '&wait=0' : ''}`);
    } catch (err) {
      if (mine !== request) return;
      if (quiet) lookAgain = setTimeout(() => { if (busy.isConnected) load({ quiet: true }); }, 10_000);
      else holder.replaceChildren(h('p', { class: 'notice' }, err.message));
      holder.removeAttribute('aria-busy');
      return;
    }
    if (mine !== request) return;
    pendingNote(busy, data, () => load({ quiet: true }));
    if (quiet && data.pending) return;
    shownAt = stamp();
    holder.removeAttribute('aria-busy');
    holder.replaceChildren(...[data.error ? h('p', { class: 'notice' }, `Order books could not be checked: ${data.error}`) : null, page.show(data, { app, openDetail, pricesChanged, values: valuesFor(name), redo: () => { if (holder.isConnected && !editing()) load({ quiet: true }); } })].flat(3).filter(Boolean));
  };
  const v = PAGES[name];
  let bar = filterBar(name, load);
  main.replaceChildren(h('h1', {}, v.name), h('p', { class: 'intro' }, page.intro(app)), status(), h('div', { class: 'controls' }, bar, cityBar(() => { const next = filterBar(name, load); bar.replaceWith(next); bar = next; load(); })), busy, holder);
  reload = load;
  await load();
}

let pollTimer;
async function poll() {
  clearTimeout(pollTimer);
  try {
    app.state = await get('/api/state');
    drawFresh();
    fillStatus();
    tellNews(app.state.news);
    app.tick?.();
    // New prices: redo the list, but never under someone who is typing or on the settings page.
    const typing = main.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName);
    if (stamp() !== shownAt && !typing && !editing() && !['settings', 'prices', 'places', 'specs', 'log', 'alerts'].includes(route().name)) draw();
  } catch {
    const box = $('fresh');
    if (box) box.textContent = 'The program has stopped. Start it again.';
  }
  // On the page with the specs you wait for them to come in from the game.
  pollTimer = setTimeout(poll, app.state?.progress ? 1000 : app.tick && app.state?.settings.readGame ? 2000 : 15_000);
}

addEventListener('hashchange', () => { closeEditor(); closeDetail(); main.scrollTop = 0; draw(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !detail.hidden) closeDetail(); });

app.taxLabel = taxLabel;
app.state = await get('/api/state');
buildTop();
await draw();
tellNews(app.state.news);
poll();
