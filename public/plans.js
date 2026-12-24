// The two pages that put several things together: a whole day on one route, and one trip with a full mount.
import { age, FRESH, get, h, lasting, level, people, percent, pic, QUALITY, silver, stop } from './dom.js';
import { editable } from './edit.js';

const figure = (label, value, cls = '') => h('div', {}, h('dt', {}, label), h('dd', { class: `num ${cls}` }, value));
const kg = (n) => `${silver(n)} kg`;
/** The cities of a trip, joined by the road between them. */
const road = (cities) => h('span', { class: 'leg', role: 'img', 'aria-label': cities.join(' to ') }, cities.map((c) => stop(c)));
const times = (r) => `${silver(r.units)} × ${r.name}`;

/** Says that a result rests on an old price, and how old. */
export const staleEl = (r) => (r.fresh === false && !r.unchecked ? h('span', { class: 'falls' }, r.age > FRESH ? `price ${age(r.age)} old` : 'look first') : null);

/** One line that opens the full calculation. */
const step = (r, text, { openDetail }) => h('button', { class: 'pick', type: 'button', onclick: () => openDetail(r.view, r, null) },
  h('span', { class: 'item' }, pic(r.id, r.q), h('span', { class: 'name' }, `${times(r)} `, level(r.tier, r.ench)), h('span', { class: 'sub leg' }, text, staleEl(r))),
  h('span', { class: 'right' }, h('div', { class: `num total ${r.fresh ? 'good' : 'maybe'}` }, silver(r.total)), h('div', { class: 'dim num' }, r.spent > 0 ? `for ${silver(r.spent)}` : '')));

/** Everything to buy at one stop, with the most to pay for each. The same thing for several deals is one line. */
function shopping(steps, k) {
  const list = new Map();
  const add = (key, b) => { const seen = list.get(key); list.set(key, { ...b, amount: (seen?.amount || 0) + b.amount, top: Math.max(seen?.top || 0, b.top) }); };
  for (const r of steps) {
    (r.buys || []).forEach((b, n) => { if (r.on.buys[n] === k) add(`${b.id} ${b.q}`, b); });
    // What a merchant sells is there in any amount, so it is not in the list of what to look for on the market.
    if (r.on.make === k && !r.fixed) for (const l of r.lines) if (l.ref?.side === 'npc' && l.silver < 0) add(`npc ${l.ref.id}`, { id: l.ref.id, q: 1, name: l.ref.name, amount: Math.ceil(-l.silver / l.ref.price * r.units - 1e-9), top: l.ref.price, merchant: true });
  }
  if (!list.size) return null;
  return h('div', {}, h('p', { class: 'dim' }, 'Buy'), h('table', { class: 'shop' }, h('tbody', {}, [...list.values()].sort((x, y) => y.amount * y.top - x.amount * x.top).map((b) => h('tr', {},
    h('td', {}, h('span', { class: 'line' }, pic(b.id, b.q), `${b.name}${b.q > 1 ? `, ${QUALITY[b.q]}` : ''}`)), h('td', { class: 'num' }, silver(b.amount)), h('td', { class: 'num dim' }, b.merchant ? `${silver(b.top)} at the merchant` : `up to ${silver(b.top)}`))))));
}

/** One line of a stop, which opens the full calculation. The profit stands where the silver comes in. */
const task = (r, text, paid, { openDetail }) => h('button', { class: 'pick', type: 'button', onclick: () => openDetail(r.view, r, null) },
  h('span', { class: 'item' }, pic(r.id, r.q), h('span', { class: 'name' }, `${times(r)} `, level(r.tier, r.ench)), h('span', { class: 'sub leg' }, text, paid ? staleEl(r) : null)),
  h('span', { class: 'right' }, paid ? h('div', { class: `num total ${r.fresh ? 'good' : 'maybe'}` }, silver(r.total)) : null));

const DO = { refine: 'Refine', craft: 'Craft', food: 'Make', enchant: 'Enchant', transmute: 'Transmute' };
const sale = (r) => (r.how === 'now' ? `to the buy orders${r.to === 'Black Market' ? ' on the Black Market' : ''}${r.sellDown ? `, down to ${silver(r.sellDown)}` : ''}` : `by sell order${r.to === 'Black Market' ? ' on the Black Market' : ''} at about ${silver(r.price)}`);
const making = (r) => `${DO[r.view]}${r.tag && r.view === 'enchant' ? ` ${r.tag.replace('Enchant ', '')}` : ''}${r.maxQ > 1 && r.view === 'enchant' ? `, ${QUALITY[r.q]}` : ''}${r.focusCost ? ', with focus' : ''}`;
const ofIsland = (r) => (r.crew ? `${people(r.crew.name, r.units).replace(/^[\d,]+ (.)/, (m, c) => c.toUpperCase())}, tier ${r.crew.tier}` : r.view === 'farm' ? `On ${r.units} plot${r.units > 1 ? 's' : ''}` : 'Labourers');

/** What to do at one stop, in the order it is done. */
function stopOf(d, k, tools) {
  const here = (of, some = () => true) => d.steps.filter((r) => some(r) && of(r) === k);
  const part = (title, list) => (list.length ? h('div', {}, h('p', { class: 'dim' }, title), list) : null);
  const isle = here((r) => r.on.make, (r) => r.fixed);
  const made = here((r) => r.on.make, (r) => !r.fixed && DO[r.view]);
  const sold = here((r) => r.on.sell, (r) => !r.fixed && !(DO[r.view] && r.on.make === r.on.sell));
  return [
    shopping(d.steps, k),
    part('On your island', isle.map((r) => task(r, ofIsland(r), true, tools))),
    part('Make', made.map((r) => (r.on.sell === k ? task(r, `${making(r)}, then sell ${sale(r)}`, true, tools) : task(r, making(r), false, tools)))),
    part('Sell', sold.map((r) => task(r, `${sale(r)[0].toUpperCase()}${sale(r).slice(1)}${r.maxQ > 1 ? `, ${QUALITY[r.q]}` : ''}${r.unchecked ? ', not checked' : ''}`, true, tools))),
  ];
}

const ticked = new Map(); // What was looked at since the program opened, by price: { look, price, at }.
const SHOWN = 20 * 60_000; // How long a tick stays in the list.
const SETTLE = 6000; // Pages of the market come in one after another. The plan is made again once it has been quiet for this long.
const SIDE = { ask: 'For sale at', list: 'You can list it at', bid: 'Somebody pays', place: 'You can order it at' };

/** The few old prices that decide most, city by city. One that is seen in the game, or typed in, ticks itself off. */
function looksBox(d, { app, openDetail, pricesChanged, redo }) {
  const now = Date.now();
  for (const [key, x] of ticked) if (now - x.at > SHOWN || x.server !== app.state.settings.server) ticked.delete(key);
  const open = d.looks.filter((x) => !ticked.has(x.key));
  const all = [...open, ...[...ticked.values()].map((x) => x.look)];
  if (!all.length) return null;
  const rows = new Map();
  const where = (city) => (city === 'Black Market' ? 'Caerleon' : city);
  const row = (x) => {
    const mark = h('span', { class: 'tick', role: 'img' });
    const price = editable(h('span', { class: 'num' }, silver(x.price)), [x], pricesChanged, { focus: true });
    const seen = h('span', { class: 'dim' });
    const el = h('li', {}, mark, pic(x.id, x.q), h('div', {}, h('div', {}, `${x.name}${x.graded ? `, ${QUALITY[x.q]}` : ''} `, level(x.tier, x.ench)), h('div', { class: 'dim' }, `${SIDE[x.side]} `, price, ', ', seen, x.id === x.for.id ? null : `, for ${x.for.name} ${x.for.tier}.${x.for.ench}`)),
      h('button', { class: 'btn plain', type: 'button', title: 'See the calculation', onclick: () => openDetail(x.for.view, x.for, null) }, x.used ? `${silver(x.for.total)} of the plan` : `could add ${silver(x.for.total)}`));
    const draw = () => {
      const got = ticked.get(x.key);
      el.classList.toggle('done', !!got);
      mark.setAttribute('aria-label', got ? 'Looked at' : 'Not looked at yet');
      if (got) price.textContent = silver(got.price);
      seen.textContent = !got ? `${age(x.age)} ago` : Math.round(got.price) === Math.round(x.price) ? 'still, seen just now' : `now, it was ${silver(x.price)}`;
    };
    draw();
    rows.set(x.key, draw);
    return el;
  };
  const route = d.stops.map((x) => x.name);
  const cities = [...new Set(all.map((x) => where(x.city)))].sort((x, y) => (route.indexOf(x) + 1 || 99) - (route.indexOf(y) + 1 || 99));
  const { reader, settings } = app.state;
  let asked = '';
  let wait;
  app.tick = async () => {
    const news = `${app.state.reader?.market?.at || 0} ${app.state.pricesAt} ${app.state.own}`;
    if (!open.length || news === asked) return;
    const first = !asked;
    asked = news;
    if (first && !app.state.reader?.market?.at) return;
    const got = await get(`/api/ages?${new URLSearchParams(open.map((x) => ['of', x.key]))}`).catch(() => []);
    let more = false;
    for (const x of got) {
      const look = open.find((y) => y.key === x.key);
      if (!x.fresh || !look || ticked.has(x.key)) continue;
      ticked.set(x.key, { look, price: x.price, at: Date.now(), server: app.state.settings.server });
      rows.get(x.key)();
      more = true;
    }
    if (more) { clearTimeout(wait); wait = setTimeout(redo, SETTLE); }
  };
  return h('section', { class: 'looks' }, h('h2', {}, 'Look at these first'),
    h('p', { class: 'intro' }, 'These prices are more than 3 hours old, and they decide most. ', settings.readGame && settings.readMarket && !['nodriver', 'missing', 'failed'].includes(reader?.status) ? 'Look the item up on the market of that city. It ticks itself off, and the plan is made again with what you saw.'
      : ['Look them up in the game, and double-click a price here to correct it. ', h('a', { href: '#settings' }, 'Let the program read along'), ' and they tick themselves off.']),
    h('div', { class: 'sections' }, cities.map((c) => h('section', { class: 'section' }, h('header', {}, h('h3', {}, stop(c, route.includes(c) ? null : 'not on this route'))), h('ul', { class: 'look' }, all.filter((x) => where(x.city) === c).map(row))))));
}

export const dayPage = {
  intro: ({ state }) => `One route for the ${silver(state.settings.budget)} silver, ${silver(state.settings.focusPerDay)} focus and ${silver(state.settings.carry)} kg in the bar at the top. Everything on it fits together: no listing, buyer or silver is counted twice.`,
  show(d, tools) {
    const { app } = tools;
    const s = app.state.settings;
    const many = d.going?.count > 1;
    const going = d.going?.silver || d.going?.sales ? h('p', { class: 'intro' }, h('a', { href: '#log' }, many ? `${d.going.count} deals in your log` : 'One deal in your log'), many ? ' are not finished.' : ' is not finished.',
      d.going.silver ? ` The ${silver(d.going.silver)} silver in ${many ? 'them' : 'it'} is not spent again here.` : '', d.going.sales ? ' What you still have to sell there takes its share of the daily sales.' : '') : null;
    if (!d.steps.length) return [going, h('p', { class: 'intro' }, app.state.ready ? 'Nothing fits right now. Allow another ride, or raise the silver to spend.' : 'Prices are on their way.')];
    const unsure = d.total - d.sure;
    const log = Math.abs(d.expected / d.total - 1) > 0.01;
    return [
      h('dl', { class: 'figures' }, figure(unsure > 0 ? 'Sure' : 'This day earns', silver(d.sure), 'big good'), unsure > 0 ? figure('Needs checking', silver(unsure), 'big maybe') : null, log ? figure('Going by your log', silver(d.expected)) : null,
        figure('Silver you need', silver(d.silver)), figure('Focus used', `${silver(d.focus)} of ${silver(s.focusPerDay)}`), figure('Takes about', lasting(d.minutes)), figure('Per hour', silver(d.total / d.minutes * 60))),
      going,
      looksBox(d, tools),
      h('h2', { class: 'apart' }, 'Your route'),
      h('p', { class: 'intro' }, 'What goes by sell order takes a while to sell, so part of the profit comes in the days after. Pick a line for the full calculation.'),
      h('ol', { class: 'stops' }, d.stops.map((x, k) => h('li', {}, h('h3', {}, stop(x.name, null, x.flag)), stopOf(d, k, tools),
        k < d.stops.length - 1 ? h('p', { class: 'ride dim' }, `Ride to ${d.stops[k + 1].name}${d.kg[k] ? ` with ${kg(d.kg[k])}, ${percent(d.kg[k] / s.carry)} full` : ', with nothing to carry'}`) : null))),
    ];
  },
};

export const tripPage = {
  intro: ({ state }) => `Fill your mount with several things at once and sell them along the way, with the ${silver(state.settings.budget)} silver and ${silver(state.settings.carry)} kg in the bar at the top.`,
  show(d, tools) {
    if (!d.trips.length) return h('p', { class: 'intro' }, tools.app.state.ready ? 'No trip pays with these choices right now. Allow another city or older prices.' : 'Prices are on their way.');
    const s = tools.app.state.settings;
    return d.trips.map((t, k) => h('details', { class: 'plan trip', open: k === 0 },
      h('summary', {}, h('h2', {}, road(t.route)), h('span', { class: 'num total good' }, silver(t.total)), h('span', { class: 'dim' }, `for ${silver(t.spent)}, ${percent(t.spent ? t.total / t.spent : 0)} return, about ${lasting(t.minutes)}`)),
      t.unsure > 0 ? h('p', { class: 'dim' }, `${silver(t.unsure)} of it rests on prices that are more than 3 hours old. Look at those in the game first.`) : null,
      h('ol', { class: 'stops' }, t.route.map((city, n) => {
        const buy = t.goods.filter((g) => g.from === city);
        const sell = t.goods.filter((g) => g.stop === city);
        const weight = t.loads[n];
        return h('li', {}, h('h3', {}, stop(city)),
          sell.length ? h('div', {}, h('p', { class: 'dim' }, 'Sell'), sell.map((g) => step(g, [g.how === 'now' ? `To buy orders${g.to === 'Black Market' ? ' on the Black Market' : ''}, down to ${silver(g.sellDown ?? g.price)}` : `By sell order at about ${silver(g.price)}`, g.maxQ > 1 ? `, ${QUALITY[g.q]}` : '', g.unchecked ? ', not checked' : ''].join(''), tools))) : null,
          buy.length ? h('div', {}, h('p', { class: 'dim' }, 'Buy'), h('table', { class: 'shop' }, h('tbody', {}, buy.map((g) => h('tr', {}, h('td', {}, h('span', { class: 'line' }, pic(g.id, g.q), `${g.name}${g.maxQ > 1 ? `, ${QUALITY[g.q]}` : ''} `, level(g.tier, g.ench))), h('td', { class: 'num' }, silver(g.units)), h('td', { class: 'num dim' }, `up to ${silver(g.buys?.[0]?.top ?? g.cost)}`), h('td', { class: 'dim hide-5' }, `for ${g.stop}`)))))) : null,
          n < t.route.length - 1 ? h('p', { class: 'ride dim' }, `Ride to ${t.route[n + 1]} with ${kg(weight)}, ${percent(weight / s.carry)} full`) : null);
      })),
      t.toll ? h('p', { class: 'dim' }, `${silver(t.toll)} is taken off for the gear and mount you lose now and then.`) : null));
  },
};
