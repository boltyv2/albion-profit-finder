// One craft or refine set up by hand. The player picks the place, the amounts and the prices;
// the return rate, today's bonus, the taxes and what is needed follow from that.
import { calculate, focusEach, returnRate } from './calc.js';
import { age, amount, get, h, level, pic, QUALITY, rate, seg, silver, small } from './dom.js';
import { searchBox } from './prices.js';
import { PAGES } from './views.js';

const BUY = { ask: 'Lowest listing', place: 'Your buy order', avg: 'Usual price', npc: 'Merchant' };
const SELL = { list: 'Your sell order', bid: 'Highest buy order', avg: 'Usual price' };
const AGE_OF = { ask: 'askAge', list: 'askAge', place: 'bidAge', bid: 'bidAge' };
const START = [['T4_METALBAR', 'Metal bars'], ['T4_PLANKS', 'Planks'], ['T4_CLOTH', 'Cloth'], ['T4_LEATHER', 'Leather'], ['T4_STONEBLOCK', 'Stone blocks']];
const FRESH = { id: null, pick: null, runs: 10, focus: false, tax: true, leftovers: true, other: 0, buyType: 'ask', sellType: 'list' };
// What belongs to one item, and starts over with the next.
const own = () => ({ recipe: 0, fee: null, points: null, buys: [], sell: { city: null, price: null, q: 1 } });

const read = () => { try { return JSON.parse(localStorage.getItem('manual')); } catch { return null; } };
let state = { ...FRESH, ...own(), ...read() };
const keep = () => { try { localStorage.setItem('manual', JSON.stringify(state)); } catch { /* It lasts until the window closes. */ } };

export async function manualPage(main, id, app, current) {
  if (id && id !== state.id) { state = { ...state, ...own(), id }; keep(); }
  const wanted = id || state.id;
  const data = wanted && app.state.ready ? await get(`/api/manual/${encodeURIComponent(wanted)}`).catch(() => null) : null;
  if (!current()) return;
  const start = h('div', { class: 'starts' }, h('span', { class: 'dim' }, 'Refine'), START.map(([key, name]) => h('a', { class: 'btn', href: `#manual/${key}` }, pic(key), name)));
  main.replaceChildren(h('h1', {}, PAGES.manual.name),
    h('p', { class: 'intro' }, 'Work out one craft or refine yourself. You choose the place, the amounts and the prices. The return rate, today\'s bonus, the taxes and how much you need are filled in for you.'),
    h('div', { class: 'choose' }, searchBox({ to: 'manual', text: 'Find something to craft', made: true }), start),
    data ? craft(data, app) : h('p', { class: 'intro' }, !app.state.ready ? 'Prices are on their way.' : wanted ? 'That item cannot be crafted.' : 'Find an item, or start with one of the resources.'));
}

function craft(data, app) {
  const recipe = () => data.recipes[state.recipe] || data.recipes[0];
  const bonusOf = (x, focus = state.focus) => x.base + x.specialty + x.power + data.daily + (focus && recipe().focus ? data.focusBonus : 0);
  // Without a choice: the place that gives most back. A city wins from its island.
  const places = data.places;
  const place = () => places.find((x) => x.pick === state.pick) || places.reduce((a, b) => (bonusOf(b) > bonusOf(a) ? b : a), places[0]);
  const set = (patch) => { state = { ...state, ...patch }; keep(); update(); };
  const buyOf = (k) => ({ city: null, type: null, price: null, ...state.buys[k] });
  const setBuy = (k, patch) => set({ buys: recipe().materials.map((_, j) => (j === k ? { ...buyOf(j), ...patch } : buyOf(j))) });
  const cellsOf = (id, q = 1) => data.items[id].cells.filter((c) => c.q === q);
  const priceAt = (id, cell, type) => (type === 'npc' ? data.items[id].npc : cell?.[type] || 0);

  /** Where a material is bought and what the market says there. The city of the craft goes first, if it has a price. */
  function buying(k) {
    const { id } = recipe().materials[k];
    const b = buyOf(k);
    const item = data.items[id];
    let type = b.type || state.buyType;
    if (type === 'npc' && !item.npc) type = 'ask';
    const cells = cellsOf(id).filter((c) => c.city !== 'Black Market');
    const priced = cells.filter((c) => priceAt(id, c, type) > 0);
    const cell = cells.find((c) => c.city === b.city) || priced.find((c) => c.city === place().market)
      || priced.reduce((a, c) => (!a || priceAt(id, c, type) < priceAt(id, a, type) ? c : a), null) || cells[0];
    const market = priceAt(id, cell, type);
    return { id, item, type, cells, cell, market, price: b.price ?? market, typed: b.price !== null, order: type === 'place' };
  }
  function selling() {
    const type = state.sellType;
    const cells = cellsOf(data.id, data.graded ? state.sell.q : 1);
    const priced = cells.filter((c) => priceAt(data.id, c, type) > 0);
    const cell = cells.find((c) => c.city === state.sell.city) || priced.find((c) => c.city === place().market)
      || priced.reduce((a, c) => (!a || priceAt(data.id, c, type) > priceAt(data.id, a, type) ? c : a), null) || cells[0];
    const market = priceAt(data.id, cell, type);
    return { id: data.id, item: data.items[data.id], type, cells, cell, market, price: state.sell.price ?? market, typed: state.sell.price !== null, order: type !== 'bid' };
  }
  const work = (buys, sell, focus = state.focus) => calculate({
    recipe: recipe(), runs: state.runs, bonus: bonusOf(place(), focus), stationFee: state.fee ?? place().fee, taxed: state.tax, tax: data.tax, setup: data.setup,
    buys, sell, leftovers: state.leftovers, other: state.other,
  });

  /* ---------- What can be set ---------- */

  const field = (label, control, after) => h('label', {}, label, control, after || null);
  const fixed = (label, title) => { const el = h('output', { class: 'field fixed num', title }); return { el, box: h('label', {}, label, el) }; };
  const options = (list, value) => list.map(([v, text]) => h('option', { value: v, selected: String(v) === String(value) }, text));
  /** A number box. Emptied, it goes back to what the program fills in. */
  const number = (value, onset, { cls = 'small', least = 0, empty = least } = {}) => h('input', {
    class: `field num ${cls}`, inputmode: 'numeric', autocomplete: 'off', value: value === null ? '' : silver(value),
    oninput: (e) => {
      const n = e.target.value.trim() === '' ? empty : amount(e.target.value);
      e.target.classList.toggle('wrong', n === null && empty !== null);
      if (n === null ? empty === null && e.target.value.trim() === '' : n >= least && n <= 1e10) onset(n);
    },
  });
  const check = (text, on, onset) => { const box = h('input', { type: 'checkbox', checked: on, onchange: (e) => onset(e.target.checked) }); return h('label', {}, h('span', { class: 'check' }, box, text)); };

  const where = h('select', { class: 'field', onchange: (e) => { set({ pick: e.target.value, fee: null }); fee.value = silver(place().fee); } });
  const back = fixed('Material return', 'Follows from the place, the focus and today\'s bonus');
  const today = fixed('Bonus today', 'From the game\'s events of today');
  const fee = number(state.fee ?? place().fee, (n) => set({ fee: n }));
  const runs = number(state.runs, (n) => set({ runs: Math.round(n) }), { least: 1 });
  const points = number(state.points ?? data.specs, (n) => set({ points: n }));
  const pointsBox = field(h('span', {}, 'Focus efficiency, ', h('a', { href: '#specs' }, 'from your specs')), points);
  const recipeBox = data.recipes.length > 1 ? field('Recipe', h('select', { class: 'field recipe', onchange: (e) => { state = { ...state, recipe: Number(e.target.value), buys: [] }; keep(); fill(); } },
    options(data.recipes.map((r, k) => [k, r.materials.map((m) => `${silver(m.n)} ${data.items[m.id].name}`).join(', ')]), state.recipe))) : null;
  const canFocus = data.recipes.some((r) => r.focus);
  const settings = h('div', { class: 'filters' }, recipeBox, field('Craft in', where), field('Runs', runs), back.box, today.box, field('Station fee per 100 nutrition', fee),
    field('Other costs', number(state.other, (n) => set({ other: n }))),
    canFocus ? check('Use focus', state.focus, (focus) => set({ focus })) : null, pointsBox,
    check('Count market taxes', state.tax, (tax) => set({ tax })), check('Sell leftover materials', state.leftovers, (leftovers) => set({ leftovers })));

  /* ---------- Materials and product ---------- */

  /** One item with where, how and for how much. `now` gives its current state, `change` saves what the player picks. */
  function card(id, types, now, change, extra) {
    const item = data.items[id];
    const count = h('p', { class: 'dim' });
    const city = h('select', { class: 'field', onchange: (e) => { change({ city: e.target.value, price: null }); show(true); } });
    const type = h('select', { class: 'field', onchange: (e) => { change({ type: e.target.value, price: null }); show(true); } }, options(Object.entries(types).filter(([k]) => k !== 'npc' || item.npc), now().type));
    const price = number(null, (n) => { change({ price: n }); }, { cls: 'wide', empty: null });
    const note = h('p', { class: 'dim' });
    const total = h('span', { class: 'num' });
    function show(all = false) {
      const x = now();
      const say = (c) => { const n = priceAt(id, c, x.type); return x.type === 'npc' ? c.city : `${c.city}, ${n ? silver(n) : 'no price'}`; };
      city.replaceChildren(...options(x.cells.map((c) => [c.city, say(c)]), x.cell?.city));
      type.value = x.type;
      if (all || document.activeElement !== price) { price.value = x.price ? silver(x.price) : ''; price.classList.remove('wrong'); }
      price.classList.toggle('typed', x.typed);
      const old = x.cell?.[AGE_OF[x.type]];
      const text = x.market ? `${types[x.type]}${old === undefined || old === null ? '' : `, ${old < 1 ? 'seen now' : `${age(old)} old`}`}: ${silver(x.market)}` : 'No price is known here. Type one.';
      note.replaceChildren(text, x.typed && x.market ? h('button', { class: 'btn plain', type: 'button', onclick: () => { change({ price: null }); show(true); } }, 'Use it') : '');
    }
    const el = h('section', { class: 'part' }, h('div', { class: 'item' }, pic(id), h('span', { class: 'name' }, item.name), h('span', { class: 'sub' }, item.tier ? level(item.tier, item.ench) : null)), count,
      field(id === data.id ? 'Sell in' : 'Buy in', city), field('Price', type), extra || null, field('Silver each', price), note, h('p', { class: 'sum' }, h('span', {}, id === data.id ? 'You get' : 'You pay'), total));
    return { el, show, count, total };
  }

  let parts = [];
  let product = null;
  const materials = h('div', { class: 'parts' });
  const products = h('div', { class: 'parts' });
  const heading = h('h2', {});
  const everyBuy = (type) => { state = { ...state, buyType: type, buys: recipe().materials.map((_, k) => ({ ...buyOf(k), type: null, price: null })) }; keep(); update(true); };
  const result = h('dl', { class: 'figures' });
  const missing = h('div', { role: 'status' });
  const breakdown = h('div', { class: 'breakdown' });

  /** Builds the cards for the recipe that is picked. */
  function fill() {
    parts = recipe().materials.map((m, k) => card(m.id, BUY, () => buying(k), (patch) => setBuy(k, patch)));
    product = card(data.id, SELL, selling, ({ type, ...patch }) => set({ ...(type ? { sellType: type } : {}), sell: { ...state.sell, ...patch } }),
      data.graded ? field('Quality', h('select', { class: 'field', onchange: (e) => { set({ sell: { ...state.sell, q: Number(e.target.value), price: null } }); product.show(true); } }, options([1, 2, 3, 4, 5].map((q) => [q, QUALITY[q]]), state.sell.q))) : null);
    materials.replaceChildren(...parts.map((x) => x.el));
    products.replaceChildren(product.el);
    heading.textContent = recipe().materials.length > 1 ? `Materials (${recipe().materials.length})` : 'Material';
    update(true);
  }

  function update(all = false) {
    if (!product) return;
    const at = place();
    const kinds = [...new Set(places.map((x) => x.kind))];
    where.replaceChildren(...kinds.map((kind) => h('optgroup', { label: kind }, places.filter((x) => x.kind === kind)
      .map((x) => h('option', { value: x.pick, selected: x === at }, `${x.name} (${rate(returnRate(bonusOf(x)))})`)))));
    back.el.value = rate(returnRate(bonusOf(at)));
    today.el.value = data.daily ? `+${rate(data.daily)}` : 'None';
    pointsBox.hidden = !(state.focus && recipe().focus);

    const buys = recipe().materials.map((_, k) => buying(k));
    const sell = selling();
    const r = work(buys, sell);
    const unknown = [...new Set([...buys, sell].filter((x) => !x.price && !x.typed).map((x) => x.item.name))];
    missing.replaceChildren(unknown.length ? h('p', { class: 'notice' }, `No price is known for ${unknown.join(' and ')}. Type one below to get the result.`) : '');

    parts.forEach((x, k) => {
      const i = r.inputs[k];
      x.count.replaceChildren('Buy ', h('b', { class: 'num' }, silver(i.need)), i.left ? `, ${silver(i.left)} left over` : '');
      x.total.textContent = silver(i.total);
      x.show(all);
    });
    product.count.replaceChildren('Makes ', h('b', { class: 'num' }, silver(r.output.count)));
    product.total.textContent = silver(r.output.net);
    product.show(all);

    const figure = (label, value, cls = '') => h('div', {}, h('dt', {}, label), h('dd', { class: `num ${cls}` }, value));
    const sign = (n) => (n > 0 ? 'good' : n < 0 ? 'bad' : '');
    const minus = (text) => text.replace('-', '−');
    const known = !unknown.length;
    const focus = state.focus && recipe().focus ? focusEach(recipe().focus, state.points ?? data.specs, data.focusBase) * state.runs : 0;
    const main = [
      figure('Total expenses', silver(r.expenses)), figure('Total income', silver(r.income)),
      figure('Profit', known ? minus(silver(r.profit)) : '?', known ? `big ${sign(r.profit)}` : 'big'), figure('Return', known ? minus(`${(r.roi * 100).toFixed(1)}%`) : '?', known ? sign(r.profit) : ''),
    ];
    result.replaceChildren(...main, figure('Profit per run', known ? minus(silver(r.profit / state.runs)) : '?'),
      figure('Materials weigh', `${small(Math.round(r.weightIn * 10) / 10)} kg`), figure('Product weighs', `${small(Math.round(r.weightOut * 10) / 10)} kg`),
      ...(focus ? [figure('Focus used', silver(focus)), figure('Silver per focus', known ? minus(small((r.profit - work(buys, sell, false).profit) / focus)) : '?')] : []));
    breakdown.replaceChildren(...tables(r, buys, sell, at));
  }

  /* ---------- Every cost and fee ---------- */

  function tables(r, buys, sell, at) {
    const n = (x, plus) => h('td', { class: `num ${x ? (plus ? 'good' : 'bad') : 'dim'}` }, x ? `${plus ? '+' : '−'}${silver(x)}` : '0');
    const line = (x, how, count, price, cells) => h('tr', {}, h('td', {}, h('span', { class: 'item' }, pic(x.id), h('span', { class: 'name' }, x.item.name), h('span', { class: 'sub' }, x.item.tier ? level(x.item.tier, x.item.ench) : null))),
      h('td', { class: 'num' }, silver(count)), h('td', { class: 'left' }, how, h('small', { class: 'num' }, `${silver(price)} each`)), cells);
    const table = (title, total, plus, heads, rows) => h('section', {}, h('header', {}, h('h3', {}, title), h('span', { class: `num ${plus ? 'good' : 'bad'}` }, `${plus ? '+' : '−'}${silver(total)}`)),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map((t, k) => h('th', { scope: 'col', class: k === 2 ? 'left' : null }, t)))), h('tbody', {}, rows))));
    const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);
    const sold = ['Item', 'Amount', 'Sell price', 'Before fees', 'Setup fee', 'Sales tax', 'After fees'];
    const left = r.inputs.map((x, k) => ({ ...x.back, x: buys[k] })).filter((x) => x.count);
    const costs = [[`Station fee ${at.market ? 'in' : 'at'} ${at.kind === 'Any island beside' ? `an island beside ${at.name}` : at.name}`, r.craftFee], ['Silver fee of the recipe', r.silverFee], ['Other costs', r.other]].filter(([, x], k) => x || !k);
    return [
      table('Materials', sum(r.inputs, (x) => x.total), false, ['Item', 'Amount', 'Buy price', 'Before fees', 'Setup fee', 'After fees'],
        r.inputs.map((x, k) => line(buys[k], buys[k].type === 'npc' ? `${buys[k].cell.city}, merchant` : `${buys[k].cell?.city}, ${BUY[buys[k].type].toLowerCase()}`, x.need, x.price, [n(x.gross), n(x.setup), n(x.total)]))),
      left.length ? table('Leftover materials', sum(left, (x) => x.net), true, sold, left.map((x) => line(x.x, 'Sold again by sell order', x.count, x.price, [n(x.gross, true), n(x.setup), n(x.tax), n(x.net, true)]))) : null,
      table('Product', r.output.net, true, sold, [line(sell, `${sell.cell?.city}, ${SELL[sell.type].toLowerCase()}`, r.output.count, r.output.price, [n(r.output.gross, true), n(r.output.setup), n(r.output.tax), n(r.output.net, true)])]),
      h('section', {}, h('header', {}, h('h3', {}, 'Other costs'), h('span', { class: 'num bad' }, `−${silver(sum(costs, ([, x]) => x))}`)), h('dl', { class: 'ledger' }, costs.map(([text, x]) => h('div', {}, h('dt', {}, text), h('dd', { class: 'num bad' }, `−${silver(x)}`))))),
    ].filter(Boolean);
  }

  const go = (id) => { location.hash = `manual/${encodeURIComponent(id)}`; };
  const levels = (list, value, cls, label, name) => (list.length > 1 ? tint(seg(list.map(([n]) => [n, name(n)]), value, (n) => go(list.find(([x]) => x === n)[1]), label), list, cls) : null);
  const el = h('div', { class: 'manual' },
    h('div', { class: 'itemhead' }, pic(data.id), h('div', { class: 'grow' }, h('h2', {}, data.name), h('p', { class: 'dim' }, 'Tier ', level(data.tier, data.ench))),
      levels(data.tiers, data.tier, 't', 'Tier', String), levels(data.enchants, data.ench, 'e', 'Enchantment', (n) => `.${n}`)),
    h('h2', {}, 'Settings'), settings, h('h2', {}, 'Result'), missing, result,
    h('div', { class: 'part-head' }, heading, h('button', { class: 'btn', type: 'button', onclick: () => everyBuy('ask') }, 'All from listings'), h('button', { class: 'btn', type: 'button', onclick: () => everyBuy('place') }, 'All by buy order')), materials,
    h('h2', {}, 'Product'), products, h('h2', {}, 'Breakdown'), breakdown);
  fill();
  return el;
}

/** Gives the buttons of a row the game's colours for tiers or enchantments. */
function tint(box, list, cls) {
  [...box.children].forEach((b, k) => b.classList.add(`${cls}${list[k][0]}`));
  return box;
}
