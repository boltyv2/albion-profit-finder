// The two pages that put several things together: a whole day, and one trip with a full mount.
import { h, level, percent, pic, QUALITY, silver, stop } from './dom.js';
import { VIEWS } from './views.js';

const figure = (label, value, cls = '') => h('div', {}, h('dt', {}, label), h('dd', { class: `num ${cls}` }, value));
const kg = (n) => `${silver(n)} kg`;
/** The cities of a trip, joined by the road between them. */
const road = (cities) => h('span', { class: 'leg', role: 'img', 'aria-label': cities.join(' to ') }, cities.map((c) => stop(c)));
const times = (r) => `${silver(r.units)} × ${r.name}`;

/** One line that opens the full calculation. */
const step = (r, text, { openDetail }) => h('button', { class: 'pick', type: 'button', onclick: () => openDetail(r.view, r, null) },
  h('span', { class: 'item' }, pic(r.id, r.q), h('span', { class: 'name' }, `${times(r)} `, level(r.tier, r.ench)), h('span', { class: 'sub leg' }, text)),
  h('span', { class: 'right' }, h('div', { class: 'num total good' }, silver(r.total)), h('div', { class: 'dim num' }, r.spent > 0 ? `for ${silver(r.spent)}` : '')));

const DO = { refine: 'Refine', craft: 'Craft', food: 'Make', flips: 'Flip', enchant: 'Enchant', trade: 'Trade', transmute: 'Transmute', farm: 'Grow', labour: 'Labourers' };
const sold = (r) => (r.to ? h('span', { class: 'inline' }, stop(r.to, r.how === 'now' ? 'buy order' : 'sell order')) : null);
/** What to do in a few words: where, and where it goes. */
const words = (r) => [`${DO[r.view]}${r.focusCost && !r.fixed ? ' with focus' : ''}${r.tag && r.view === 'enchant' ? ` ${r.tag.replace('Enchant ', '')}` : ''}${r.maxQ > 1 && ['flips', 'enchant', 'trade'].includes(r.view) ? `, ${QUALITY[r.q]}` : ''}${r.unchecked ? ', not checked' : ''} `,
  h('span', { class: 'inline' }, stop(r.from, r.supply && `from ${r.supply}`, r.flag)), r.to && r.to !== r.from ? sold(r) : r.to ? h('small', {}, r.how === 'now' ? ' sell to buy orders' : ' sell by sell order') : null];

/** Everything to buy, city by city, with the most to pay for each. */
function shopping(steps) {
  const cities = new Map();
  for (const r of steps) {
    for (const b of r.buys || []) {
      if (!cities.has(b.city)) cities.set(b.city, new Map());
      const list = cities.get(b.city);
      const key = `${b.id} ${b.q}`;
      const seen = list.get(key);
      list.set(key, { ...b, amount: (seen?.amount || 0) + b.amount, top: Math.max(seen?.top || 0, b.top) });
    }
  }
  if (!cities.size) return null;
  return [h('h2', { class: 'apart' }, 'Shopping list'), h('div', { class: 'sections' }, [...cities].map(([city, list]) => h('section', { class: 'section' }, h('header', {}, h('h3', {}, stop(city))),
    h('table', { class: 'shop' }, h('tbody', {}, [...list.values()].sort((a, b) => b.amount * b.top - a.amount * a.top).map((b) => h('tr', {},
      h('td', {}, h('span', { class: 'line' }, pic(b.id, b.q), `${b.name}${b.q > 1 ? `, ${QUALITY[b.q]}` : ''}`)), h('td', { class: 'num' }, silver(b.amount)), h('td', { class: 'num dim' }, `up to ${silver(b.top)}`))))))))];
}

export const dayPage = {
  intro: ({ state }) => `One plan for the ${silver(state.settings.budget)} silver, ${silver(state.settings.focusPerDay)} focus and ${silver(state.settings.carry)} kg in the bar at the top. Everything in it fits together: no listing, buyer or silver is counted twice.`,
  show(d, tools) {
    if (!d.steps.length) return h('p', { class: 'intro' }, tools.app.state.ready ? 'Nothing fits right now. Allow another trip, or raise the silver to spend.' : 'Prices are on their way.');
    const s = tools.app.state.settings;
    const steps = [...d.steps].sort((a, b) => b.total - a.total);
    const part = (title, views) => {
      const list = steps.filter((r) => views.includes(r.view));
      return list.length ? h('section', { class: 'section', 'data-group': VIEWS[views[0]].group }, h('header', {}, h('h2', {}, title), h('span', { class: 'num total good' }, silver(list.reduce((n, r) => n + r.total, 0)))), list.map((r) => step(r, words(r), tools))) : null;
    };
    return [
      h('dl', { class: 'figures' }, figure('This day earns', silver(d.total), 'big good'), figure('Silver you need', silver(d.silver)), figure('Focus used', `${silver(d.focus)} of ${silver(s.focusPerDay)}`), figure('Trips', silver(d.trips.length))),
      h('p', { class: 'intro' }, 'What goes by sell order takes a while to sell, so part of the profit comes in the days after. Pick a line for the full calculation.'),
      h('div', { class: 'sections' }, part('Refine, craft and transmute', ['refine', 'craft', 'food', 'transmute']), part('Buy and sell', ['trade', 'flips', 'enchant']), part('On your islands', ['farm', 'labour'])),
      d.trips.length ? [h('h2', { class: 'apart' }, 'Your trips'), h('p', { class: 'intro' }, 'Full means the weight you can carry. Take these in the order that suits you, after the crafting that fills them.'), h('ul', { class: 'trips' }, d.trips.map((t) => h('li', {}, road([t.from, t.to]), h('span', { class: 'dim num' }, `${kg(t.kg)}, ${percent(t.kg / s.carry)} full`))))] : null,
      shopping(steps),
    ];
  },
};

export const tripPage = {
  intro: ({ state }) => `Fill your mount with several things at once and sell them along the way, with the ${silver(state.settings.budget)} silver and ${silver(state.settings.carry)} kg in the bar at the top.`,
  show(d, tools) {
    if (!d.trips.length) return h('p', { class: 'intro' }, tools.app.state.ready ? 'No trip pays with these choices right now. Allow another city or older prices.' : 'Prices are on their way.');
    const s = tools.app.state.settings;
    return d.trips.map((t, k) => h('details', { class: 'plan trip', open: k === 0 },
      h('summary', {}, h('h2', {}, road(t.route)), h('span', { class: 'num total good' }, silver(t.total)), h('span', { class: 'dim' }, `for ${silver(t.spent)}, ${percent(t.spent ? t.total / t.spent : 0)} return`)),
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
