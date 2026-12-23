// Which spec is worth levelling next, for the character whose specs count.
import { h, level, pic, silver, small } from './dom.js';

const days = (n) => (n < 1 ? 'less than a day' : `${small(Math.round(n))} day${Math.round(n) > 1 ? 's' : ''}`);
const HOW = { craft: 'craft and sell', study: 'buy and study' };

export const nextPage = {
  intro: () => 'How much more your daily focus earns once a spec is higher, and what the fame for it costs. The best is on top: what it has brought you after three months, with the cost taken off.',
  show(d, { app }) {
    const link = (text) => h('a', { href: '#specs' }, text);
    if (!app.state.ready) return h('p', { class: 'intro' }, 'Prices are on their way.');
    const who = h('p', { class: 'intro' }, d.any ? ['Counted for ', h('b', {}, d.name || 'your character'), `. With the levels of today, ${silver(d.focus)} focus earns about ${silver(d.today)} a day. `, link('See the levels')] : ['No specs are filled in, so this starts from level 0. ', link('Fill in your specs'), ' first, or have them read from the game.']);
    if (!d.specs.length) return [who, h('p', { class: 'intro' }, d.focus ? 'No spec pays for itself within three months right now.' : 'Fill in how much focus you have a day in the bar at the top.')];
    return [who, h('table', { class: 'next' }, h('thead', {}, h('tr', {}, [['Spec'], ['Level'], ['More a day'], ['Costs'], ['Takes'], ['Paid back', 'hide-5'], ['How', 'left hide-3']].map(([t, c]) => h('th', { scope: 'col', class: c }, t)))),
      h('tbody', {}, d.specs.map((x) => h('tr', {},
        h('td', {}, h('span', { class: 'item' }, pic(x.icon), h('span', { class: 'name' }, x.name), h('span', { class: 'sub' }, 'Then your focus goes to ', x.best.name, ' ', level(x.best.tier, x.best.ench)))),
        h('td', { class: 'num nowrap' }, `${x.from} to ${x.goal}`), h('td', { class: 'num total good' }, `+${silver(x.gain)}`),
        h('td', { class: 'num' }, x.cost > 0 ? silver(x.cost) : h('span', { class: 'good' }, 'nothing')), h('td', { class: 'num nowrap' }, days(x.days)),
        h('td', { class: 'num nowrap hide-5' }, x.cost > 0 ? `after ${days(x.back)}` : ''),
        h('td', { class: 'left hide-3' }, x.parts.map((p) => h('div', { class: 'way' }, `${silver(p.n)} × ${p.name} `, level(p.tier, p.ench), h('small', {}, `${HOW[p.how]}, ${p.each > 0 ? `${silver(p.each)} each` : p.how === 'craft' ? 'pays for itself' : 'free'}`)))))))),
    h('p', { class: 'intro' }, 'How long it takes follows from your share of what sells in a day. “Nothing” means the crafts that give the fame sell for what they cost or more. Better quality, focus and filled journals are counted. Farming specs, Learning Points and today\'s study bonuses are not.')];
  },
};
