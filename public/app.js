import { about, ageEl, age, amount, get, h, level, percent, pic, post, QUALITY, rate, seg, silver, small, stop, toast } from './dom.js';
import { closeEditor, editable, editing, pricesIn } from './edit.js';
import { prices } from './prices.js';
import { settingsPage } from './settings.js';
import { category, COLUMNS, DOWNLOAD, FEES, PAGES, RESTS, VIEWS } from './views.js';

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
  return { name: VIEWS[name] || ['prices', 'settings'].includes(name) ? name : 'overview', arg: rest.join('/') };
};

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
    h('button', { class: 'btn main-btn', id: 'refresh', type: 'button', onclick: async () => { app.state = await post('/api/refresh', {}); drawFresh(); setTimeout(poll, 400); } }, 'Refresh prices'),
    h('div', { class: 'update', id: 'update', role: 'status', hidden: true }),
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

function drawFresh() {
  const { state } = app;
  if ($('update')) drawUpdate();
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
      state.pricesAt ? `Prices fetched ${min < 1 ? 'just now' : `${age(min)} ago`}` : 'No prices yet',
    );
  }
}

function drawNav() {
  const here = route().name;
  const link = (name) => {
    const v = VIEWS[name] || PAGES[name];
    return h('a', { href: `#${name}`, 'aria-current': here === name ? 'page' : null, 'data-group': v.group }, pic(v.icon), v.name);
  };
  const groups = {};
  for (const [k, v] of Object.entries(VIEWS)) (groups[v.group] ??= []).push(link(k));
  groups.Trade.push(link('prices'));
  $('nav').replaceChildren(
    link('overview'),
    ...Object.entries(groups).flatMap(([g, links]) => [h('h2', { 'data-group': g }, g), ...links]),
    h('h2', { 'data-group': 'Program' }, 'Program'), link('settings'),
  );
}

export async function saveSettings(change, redraw = draw) {
  try {
    app.state = await post('/api/settings', { ...app.state.settings, ...change });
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
  for (const f of VIEWS[view].filters) out[f.key] = f.value ?? '';
  Object.assign(out, app.filters[view]);
  if (out.city === 'hideout' && !app.state.settings.hideoutZone) out.city = ''; // Chosen before the hideout was removed.
  const { cities } = app.state.settings;
  for (const key of ['city', 'from', 'to']) if (app.state.cities.includes(out[key]) && !cities.includes(out[key])) out[key] = ''; // Chosen before the city was left out.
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

/** Whether a fee matters for the place that is picked. Without one, every place that is compared counts. */
function feeMatters(key, place) {
  const { hideoutZone, alsoCraftAt } = app.state.settings;
  if (key === 'hideoutFee') return place ? place === 'hideout' : !!hideoutZone;
  if (key === 'islandFee') return place ? place === 'island' : alsoCraftAt.includes('island');
  return !['hideout', 'island'].includes(place);
}

function feeBox(key, onchange) {
  let wait;
  const commit = async (el) => {
    clearTimeout(wait);
    if (el.value !== '' && Number(el.value) !== app.state.settings[key]) await saveSettings({ [key]: Number(el.value) }, onchange);
  };
  return h('label', {}, FEES[key], h('input', {
    class: 'field small num', type: 'number', min: 0, step: 'any', value: app.state.settings[key],
    oninput: (e) => { const el = e.target; clearTimeout(wait); wait = setTimeout(() => commit(el), 600); },
    onchange: async (e) => { const el = e.target; await commit(el); el.value = app.state.settings[key]; },
  }));
}

function filterBar(view, onchange) {
  const now = valuesFor(view);
  const fees = new Map();
  const showFees = () => { for (const [key, el] of fees) el.hidden = !feeMatters(key, valuesFor(view).city); };
  const set = (key, value) => {
    app.filters[view] = { ...app.filters[view], [key]: value };
    saveFilters();
    showFees();
    onchange();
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
      const { cities, hideoutZone } = app.state.settings;
      const option = (o, text, disabled) => h('option', { value: o, selected: o === v, disabled }, text);
      return h('label', {}, f.label, h('select', { class: 'field', onchange: (e) => set(f.key, e.target.value) },
        option('', f.any), h('optgroup', { label: 'Cities' }, cities.map((c) => option(c, c))),
        h('optgroup', { label: 'Outside the cities' }, option('hideout', hideoutZone ? 'Your hideout' : 'Your hideout, fill it in under Settings', !hideoutZone),
          option('island', 'Your island'), RESTS.map((c) => option(c, c)))));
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
  const controls = VIEWS[view].filters.flatMap((f) => [control(f), ...(f.fees || []).map((key) => {
    fees.set(key, feeBox(key, onchange));
    return fees.get(key);
  })]);
  showFees();
  return h('div', { class: 'filters' }, controls, h('button', {
    class: 'btn plain', type: 'button', onclick: () => { delete app.filters[view]; saveFilters(); draw(); },
  }, 'Reset'));
}

function queryFor(view) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(valuesFor(view))) {
    if (v === true) q.set(k, '1');
    else if (v === false) q.set(k, '0');
    else if (v !== '') q.set(k, v);
  }
  // An emptied number box means no limit, not the built-in one.
  if (VIEWS[view].filters.some((f) => f.key === 'vol') && valuesFor(view).vol === '') q.set('vol', '0');
  q.set('sort', app.sort[view] || VIEWS[view].sort || 'total');
  return q;
}

export function itemCell(r, asButton = true) {
  const more = [r.maxQ > 1 ? QUALITY[r.q] : null, r.makes > 1 ? `makes ${small(Math.round(r.makes * 10) / 10)}` : null, r.tag || null, r.unchecked ? 'not checked' : null].filter(Boolean).join(', ');
  return h(asButton ? 'button' : 'span', { class: 'item', type: asButton ? 'button' : null }, pic(r.id, r.q),
    h('span', { class: 'name' }, r.name), h('span', { class: 'sub' }, r.tier ? level(r.tier, r.ench) : null, more ? `  ${more}` : ''));
}

const how = (r) => ({ now: 'buy order', order: 'sell order' }[r.how] || '');
const routeCell = (r) => h('div', { class: 'route' }, stop(r.from, r.supply && `from ${r.supply}`), r.to ? (r.to === r.from ? h('span', { class: 'stop' }, h('small', {}, `Sell here, ${how(r)}`)) : stop(r.to, how(r))) : null);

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
    case 'cost': return n(silver(r.cost));
    case 'net': return n(silver(r.net));
    case 'profit': return n(silver(r.profit), r.profit < 0 ? 'bad' : '');
    case 'roi': return n(percent(r.roi));
    case 'units': return n(r.total < 0 ? '' : silver(r.units));
    case 'days': return n(silver(r.days));
    case 'total': return n(silver(r.total), `total ${r.total < 0 ? 'bad' : r.total > 0 ? 'good' : ''}`);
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

async function results(view) {
  const v = VIEWS[view];
  const count = h('p', { class: 'count', role: 'status' });
  const own = h('p', { class: 'count own' });
  const busy = h('div', { role: 'status' });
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
      return;
    }
    if (mine !== request) return;
    pendingNote(busy, data, () => load({ quiet: true }));
    if (quiet && data.pending) return;
    if (quiet) checkedPanel(view, data.rows);
    shownAt = stamp();
    own.replaceChildren(...ownLine());
    const cols = [...v.columns];
    if (v.perFocus && valuesFor(view).focus === true) cols.splice(cols.indexOf('total') + 1, 0, 'perFocus');
    count.textContent = data.rows.length ? `${data.found > data.rows.length ? `Best ${data.rows.length} of ${silver(data.found)}` : `${data.rows.length} found`}${data.error ? `. Order books could not be checked: ${data.error}` : ''}` : '';
    if (!data.rows.length) { holder.replaceChildren(empty()); return; }
    if (view === 'meld') count.textContent += `, ${data.rows.filter((r) => r.total > 0).length} of them profitable`;
    const by = app.sort[view] || v.sort || 'total';
    holder.replaceChildren(h('table', { class: 'rows' },
      h('thead', {}, h('tr', {}, cols.map((c) => {
        const col = COLUMNS[c];
        const text = v.labels?.[c] || col.label;
        return h('th', { class: `${col.left ? 'left' : ''} ${col.hide || ''}`, scope: 'col', 'aria-sort': by === c ? (c === 'cost' || c === 'age' ? 'ascending' : 'descending') : null },
          col.sort ? h('button', { type: 'button', onclick: () => { app.sort[view] = c; load(); } }, text) : text);
      }))),
      h('tbody', {}, data.rows.map((r) => {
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
          return c === 'cost' ? editable(td, buyPrices(r), pricesChanged) : c === 'net' ? editable(td, sellPrices(r), pricesChanged) : td;
        }));
        return tr;
      }))));
  };
  let bar = filterBar(view, load);
  main.replaceChildren(h('h1', {}, pic(v.icon), v.name), h('p', { class: 'intro' }, v.intro), v.bonus ? bonusLine(v.bonus) : '', status(), bar, cityBar(() => {
    const next = filterBar(view, load); // The menus only offer the cities that are left.
    bar.replaceWith(next);
    bar = next;
    load();
  }), h('div', { class: 'counts' }, count, own), busy, holder);
  reload = load;
  await load();
}

function bonusLine(matters = () => true) {
  const bonuses = app.state.bonuses.filter((b) => matters(b.cat));
  if (!bonuses.length) return '';
  return h('p', { class: 'intro today' }, 'Extra return today:', bonuses.map((b) => h('span', { class: 'tag' }, `${category(b.cat)} +${Math.round(b.value * 100)}%`)), 'Already counted below.');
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
  const holder = h('div', { class: 'sections' });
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
  const unit = { farm: 'per plot a day', labour: 'per job' };
  holder.replaceChildren(...data.sections.map((s) => h('section', { class: 'section', 'data-group': VIEWS[s.view].group },
    h('header', {}, h('h2', {}, pic(VIEWS[s.view].icon), VIEWS[s.view].name), h('a', { href: `#${s.view}` }, s.rows.length ? `See all ${VIEWS[s.view].name.toLowerCase().replace('black market', 'Black Market')}` : 'Open')),
    s.rows.length ? s.rows.map((r) => h('button', { class: 'pick', type: 'button', onclick: () => openDetail(s.view, r, String(new URLSearchParams(s.query))) },
      h('span', { class: 'item' }, pic(r.id, r.q), h('span', { class: 'name' }, `${r.name} `, level(r.tier, r.ench)),
        h('span', { class: 'sub' }, stop(r.from), r.to && r.to !== r.from ? stop(r.to) : null, [r.maxQ > 1 && ['flips', 'trade', 'enchant'].includes(s.view) ? QUALITY[r.q] : null, r.unchecked ? 'not checked' : null].filter(Boolean).join(', '))),
      h('span', { class: 'right' }, h('div', { class: `num total ${r.total < 0 ? 'bad' : 'good'}` }, silver(r.total)), h('div', { class: 'dim num' }, unit[s.view] || (r.units > 1 ? `${silver(r.units)} at ${silver(r.profit)}` : 'for one'))))) : h('p', { class: 'dim' }, 'Nothing profitable right now.'))));
}

/* ---------- Detail panel ---------- */

/** The plan in order: what to buy and how much to pay at most, what to do with it, where to sell. */
function todo(view, r) {
  if (['farm', 'labour'].includes(view) || r.total <= 0) return null;
  const n = r.units;
  const many = n > 1;
  const each = many ? ' each' : '';
  const it = many || r.makes > 1 ? 'them' : 'it';
  const times = many ? `${silver(n)} times` : 'once';
  const lines = r.buys
    ? r.buys.map((b) => ({ text: `Buy ${silver(b.amount)} ${b.name} in ${b.city}, paying up to ${silver(b.top)}${b.amount > 1 ? ' each' : ''}.`, prices: [b.ref] }))
    : view === 'trade' ? [{ text: `Place a buy order for ${silver(n)} in ${r.from} at ${silver(-r.lines[0].silver)}${each}.`, prices: buyPrices(r) }] : ['Buy the materials listed below.'];
  if (r.tag.startsWith('Enchant')) lines.push(`Raise ${it} to .${r.ench} with the runes, souls or relics.`);
  if (['craft', 'refine', 'food'].includes(view)) lines.push(`${view === 'refine' ? 'Refine' : 'Craft'} ${times} ${r.phrase}${r.focusCost ? `, using ${silver(r.focusCost * n)} focus` : ''}${many && r.lines.some((l) => l.text.startsWith('Materials returned')) ? ', and use what comes back for the next ones' : ''}.`);
  if (view === 'transmute') lines.push(`Transmute ${it} to ${r.tier}.${r.ench} in ${r.from}.`);
  if (view === 'meld') lines.push(`Choose ${r.phrase} at the Artifact Foundry in ${r.from}, and meld ${times}.`, 'Sell each artefact in the city shown below.');
  else if (r.how === 'now') lines.push({ text: `Sell to the buy orders in ${r.to}${r.sellDown ? `, down to ${silver(r.sellDown)}${many || r.makes > 1 ? ' each' : ''}` : ''}.`, prices: sellPrices(r) });
  else {
    lines.push({ text: `${r.to === r.from ? 'List' : `Take ${it} to ${r.to} and list`} ${it} at about ${silver(r.price)}${each}.`, prices: sellPrices(r) });
  }
  return h('ol', { class: 'todo' }, lines.map((l) => (l.text ? editable(h('li', {}, l.text), l.prices, pricesChanged) : h('li', {}, l))));
}

export function openDetail(view, r, query, { stay = false, notice = [] } = {}) {
  const scroll = stay ? detail.scrollTop : 0;
  opened = { view, query, row: r };
  const line = (text, note, value, cls = '', ref) => h('div', { class: cls }, h('dt', {}, text, note ? h('small', {}, note) : null),
    editable(h('dd', { class: `num ${value < 0 ? 'bad' : value > 0 || cls ? 'good' : ''}` }, value ? `${value > 0 && !cls ? '+' : ''}${silver(value)}`.replace('-', '−') : ''), ref ? [ref] : [], pricesChanged, { focus: true }));
  const sum = r.lines.reduce((s, l) => s + l.silver, 0);
  const one = { craft: 'one craft', refine: 'one craft', food: 'one batch', meld: 'one meld', farm: 'one harvest', labour: 'one job' }[view] || 'one';
  const what = r.units > 1 || view === 'meld' ? `${one}, on average` : one;
  const steps = todo(view, r);
  detail.dataset.group = VIEWS[view].group;
  detail.replaceChildren(
    h('div', { class: `head t${r.tier}` }, pic(r.id, r.q),
      h('div', {}, h('h2', {}, r.name), h('p', { class: 'dim' }, 'Tier ', level(r.tier, r.ench), `${r.maxQ > 1 ? `, ${QUALITY[r.q]}` : ''}${r.tag ? `, ${r.tag[0].toLowerCase()}${r.tag.slice(1)}` : ''}`)),
      h('button', { class: 'close', type: 'button', 'aria-label': 'Close details', onclick: closeDetail }, '×')),
    ...notice,
    ...(steps ? [h('h3', {}, 'What to do'), steps] : []),
    h('h3', {}, `The numbers for ${what}`),
    h('dl', { class: 'ledger' }, r.lines.map((l) => line(l.text, l.note, l.silver, '', l.ref)), line('Profit', null, sum, 'sum')),
    ...(r.units > 1 ? [
      h('h3', {}, view === 'flips' || view === 'trade' || view === 'enchant' ? `All ${silver(r.units)} together` : `${silver(r.units)} times`),
      h('dl', { class: 'ledger' }, line('You pay', null, -(r.spent ?? r.cost * r.units)), line(r.lines.some((l) => l.text.startsWith('Market taxes are not')) ? 'You get' : 'You get after taxes', null, r.earned ?? r.net * r.units), line('Profit', null, r.total, 'sum')),
    ] : []),
    ...(r.focusCost ? [h('p', { class: 'dim' }, `Uses ${silver(r.focusCost)} focus${r.perFocus ? ` each, worth ${small(r.perFocus)} silver a point` : ''}.`)] : []),
    ...(r.unchecked ? [h('p', { class: 'notice' }, 'This is not checked against the order book yet. The real profit is often much lower, since fewer may be for sale than it says.')] : []),
    ...(r.checked === false ? [h('p', { class: 'notice' }, 'The order book is missing recent entries for some of this, so how many you can do is a guess based on daily sales.')] : []),
    ...(view === 'meld' && r.total < 0 ? [h('p', { class: 'notice' }, 'This one loses silver on average right now.')] : []),
    ...(r.note ? [h('p', { class: 'notice' }, r.note)] : []),
    h('p', { class: 'dim' }, 'Double-click a price above to use your own.'),
    h('p', { class: 'dim' }, `The oldest price used was seen ${r.age < 1 ? 'just now' : `${age(r.age)} ago`}. Check it in the game before you buy a lot.`),
    h('div', { class: 'actions' }, h('a', { class: 'btn', href: `#prices/${encodeURIComponent(r.id)}` }, 'See all prices')),
  );
  detail.hidden = false;
  document.body.classList.add('with-detail');
  detail.scrollTop = scroll;
}

/** After prices were changed: the list again, and the panel with the new numbers. */
async function pricesChanged(state, changes, undo) {
  app.state = state;
  const was = detail.hidden ? null : opened;
  await reload();
  if (!was) return;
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

const stamp = () => `${app.state.pricesAt}/${app.state.historyAt}/${app.state.settings.server}`;

async function draw() {
  const { name, arg } = route();
  document.body.dataset.group = (VIEWS[name] || PAGES[name]).group;
  drawNav();
  shownAt = stamp();
  if (name === 'overview') await overview();
  else if (name === 'prices') await prices(main, arg, app);
  else if (name === 'settings') await settingsPage(main, app, saveSettings);
  else await results(name);
}

let pollTimer;
async function poll() {
  clearTimeout(pollTimer);
  try {
    app.state = await get('/api/state');
    drawFresh();
    fillStatus();
    // New prices: redo the list, but never under someone who is typing or on the settings page.
    const typing = main.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName);
    if (stamp() !== shownAt && !typing && !editing() && !['settings', 'prices'].includes(route().name)) draw();
  } catch {
    const box = $('fresh');
    if (box) box.textContent = 'The program has stopped. Start it again.';
  }
  pollTimer = setTimeout(poll, app.state?.progress ? 1000 : 15_000);
}

addEventListener('hashchange', () => { closeEditor(); closeDetail(); main.scrollTop = 0; draw(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !detail.hidden) closeDetail(); });

app.taxLabel = taxLabel;
app.state = await get('/api/state');
buildTop();
await draw();
poll();
