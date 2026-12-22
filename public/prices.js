import { ageEl, get, h, level, pic, QUALITY, seg, silver, small, stop } from './dom.js';
import { PAGES } from './views.js';

export async function prices(main, id, app) {
  const body = h('div');
  main.replaceChildren(h('h1', {}, pic(PAGES.prices.icon), 'Item prices'), h('p', { class: 'intro' }, 'Every city side by side, with the last 30 days of sales. Add a level to narrow it down, such as “broadsword 6.1”.'), searchBox(), body);
  if (!app.state.ready) { body.replaceChildren(h('p', { class: 'intro' }, 'Prices are on their way.')); return; }
  try {
    if (id) await one(body, id);
    else await traded(body);
  } catch (err) {
    body.replaceChildren(h('p', { class: 'notice' }, err.message));
  }
}

function searchBox() {
  const hits = h('div', { class: 'hits', hidden: true });
  let wait;
  let latest = 0;
  const input = h('input', {
    class: 'field', type: 'search', placeholder: 'Find an item', 'aria-label': 'Find an item',
    oninput: () => {
      clearTimeout(wait);
      wait = setTimeout(async () => {
        const mine = ++latest;
        const text = input.value.trim();
        const found = text.length > 1 ? await get(`/api/search?text=${encodeURIComponent(text)}`).catch(() => []) : [];
        if (mine !== latest) return;
        hits.hidden = text.length < 2;
        hits.replaceChildren(...(found.length ? found.map((x) => h('a', { href: `#prices/${encodeURIComponent(x.id)}` }, pic(x.id), x.name, level(x.tier, x.ench))) : [h('p', { class: 'dim' }, 'No item has that name.')]));
      }, 150);
    },
    onkeydown: (e) => {
      if (e.key === 'Enter') hits.querySelector('a')?.click();
      if (e.key === 'ArrowDown') { e.preventDefault(); hits.querySelector('a')?.focus(); }
      if (e.key === 'Escape') hits.hidden = true;
    },
  });
  hits.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' }[e.key];
    if (step) { e.preventDefault(); (document.activeElement[step] || input).focus(); }
  });
  return h('div', { class: 'search' }, input, hits);
}

async function traded(body) {
  const rows = await get('/api/traded');
  if (!rows[0]?.silver) { body.replaceChildren(h('p', { class: 'intro' }, 'Sales history is still loading.')); return; }
  body.replaceChildren(h('h2', {}, 'Most silver changing hands'), h('p', { class: 'intro' }, 'Average per day over the last week, all cities together.'),
    h('table', {}, h('thead', {}, h('tr', {}, ['Item', 'Sold a day', 'Average price', 'Silver a day'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, rows.map((r) => h('tr', {},
        h('td', {}, h('a', { class: 'item', href: `#prices/${encodeURIComponent(r.id)}` }, pic(r.id), h('span', { class: 'name' }, r.name), h('span', { class: 'sub' }, level(r.tier, r.ench)))),
        h('td', { class: 'num' }, silver(r.sold)), h('td', { class: 'num' }, silver(r.price)), h('td', { class: 'num good' }, silver(r.silver)))))));
}

async function one(body, id) {
  const it = await get(`/api/item/${encodeURIComponent(id)}`);
  let q = it.cells.find((c) => c.q === 1) ? 1 : it.cells[0]?.q || 1;
  const table = h('div');
  const chart = h('div', { class: 'chart' });
  const showCity = async (city) => {
    chart.replaceChildren(h('h2', {}, `30 days in ${city}`), h('p', { class: 'dim' }, 'Loading'));
    const mine = `${city}${q}`;
    chart.dataset.want = mine;
    try {
      const data = await get(`/api/history/${encodeURIComponent(id)}?q=${q}`);
      if (chart.dataset.want === mine) drawChart(chart, city, data.find((d) => d.city === city)?.days || []);
    } catch (err) {
      if (chart.dataset.want === mine) chart.replaceChildren(h('h2', {}, `30 days in ${city}`), h('p', { class: 'dim' }, err.message));
    }
  };
  const draw = () => {
    const cells = it.cells.filter((c) => c.q === q);
    if (!cells.length) {
      table.replaceChildren(h('p', { class: 'intro' }, 'No prices are known for this. Someone running the Albion Online Data client has to open it in the market first.'));
      chart.replaceChildren();
      return;
    }
    const low = Math.min(...cells.filter((c) => c.ask && c.city !== 'Black Market').map((c) => c.ask));
    const high = Math.max(...cells.map((c) => c.bid || 0));
    table.replaceChildren(h('table', {},
      h('thead', {}, h('tr', {}, ['City', 'Lowest listing', 'Seen', 'Highest buy order', 'Seen', 'Usual price', 'Sold a day', ''].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, cells.map((c) => h('tr', {}, h('td', {}, stop(c.city)),
        h('td', { class: `num ${c.ask === low ? 'best' : ''}` }, c.ask ? silver(c.ask) : ''), h('td', {}, c.ask ? ageEl(c.askAge) : ''),
        h('td', { class: `num ${c.bid && c.bid === high ? 'best' : ''}` }, c.bid ? silver(c.bid) : ''), h('td', {}, c.bid ? ageEl(c.bidAge) : ''),
        h('td', { class: 'num' }, c.avg ? silver(c.avg) : ''), h('td', { class: 'num' }, c.vol ? small(c.vol) : ''),
        h('td', {}, c.vol ? h('button', { class: 'btn plain', type: 'button', onclick: () => showCity(c.city) }, 'Show 30 days') : ''))))));
    const busiest = [...cells].sort((a, b) => b.vol - a.vol)[0];
    if (busiest.vol) showCity(busiest.city);
    else chart.replaceChildren();
  };
  body.replaceChildren(
    h('div', { class: 'itemhead' }, pic(id), h('div', { class: 'grow' }, h('h2', {}, it.name), h('p', { class: 'dim' }, 'Tier ', level(it.tier, it.ench), `, ${small(it.weight)} kg${it.npc ? `, ${silver(it.npc)} from the merchant` : ''}`)),
      it.siblings.length > 1 ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Enchantment' }, it.siblings.map((s) => h('button', {
        type: 'button', class: `e${/@(\d)$/.exec(s)?.[1] || 0}`, 'aria-pressed': String(s === id), onclick: () => { location.hash = `prices/${encodeURIComponent(s)}`; },
      }, `.${/@(\d)$/.exec(s)?.[1] || 0}`))) : null,
      it.maxQ > 1 ? seg([1, 2, 3, 4, 5].map((x) => [x, QUALITY[x]]), q, (x) => { q = x; draw(); }, 'Quality') : null),
    table, chart);
  draw();
}

const W = 900;
const LEFT = 78;
const nice = (max) => { const p = 10 ** Math.floor(Math.log10(max)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= max); };
const dayName = (d) => new Date(`${d}T00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Price as a line, sales as bars in their own strip underneath, sharing one time axis. */
function drawChart(box, city, days) {
  const title = h('h2', {}, stop(city, 'last 30 days'));
  if (days.length < 2) { box.replaceChildren(title, h('p', { class: 'dim' }, 'Too few sales to draw.')); return; }
  const from = Date.parse(days[0].day);
  const span = Math.max(1, (Date.parse(days.at(-1).day) - from) / 864e5);
  const slotW = (W - LEFT - 10) / (span + 1);
  const x = (d) => LEFT + slotW * ((Date.parse(d.day) - from) / 864e5 + 0.5);
  const top = nice(Math.max(...days.map((d) => d.price)) * 1.02);
  const most = nice(Math.max(...days.map((d) => d.sold)));
  const y = (p) => 200 - (p / top) * 180;
  const yb = (s) => 300 - (s / most) * 70;
  const svg = h('svg', { viewBox: `0 0 ${W} 326`, role: 'img', 'aria-label': `Average price and number sold per day in ${city}` });
  for (const f of [0, 0.5, 1]) {
    svg.append(h('line', { class: 'grid', x1: LEFT, x2: W, y1: y(top * f), y2: y(top * f) }), h('text', { x: LEFT - 10, y: y(top * f) + 4, 'text-anchor': 'end' }, silver(top * f)));
  }
  svg.append(h('line', { class: 'grid', x1: LEFT, x2: W, y1: 300, y2: 300 }), h('text', { x: LEFT - 10, y: 234, 'text-anchor': 'end' }, silver(most)), h('text', { x: LEFT - 10, y: 304, 'text-anchor': 'end' }, '0'));
  svg.append(h('text', { x: LEFT, y: 14 }, 'Average price'), h('text', { x: LEFT, y: 222 }, 'Sold'));
  const bw = Math.max(2, Math.min(18, slotW - 3));
  const bars = days.map((d) => h('rect', { class: 'bar', x: x(d) - bw / 2, width: bw, y: yb(d.sold), height: Math.max(1, 300 - yb(d.sold)), rx: 2 }));
  const every = Math.ceil(days.length / 7);
  days.forEach((d, i) => { if (i % every === 0) svg.append(h('text', { x: x(d), y: 320, 'text-anchor': 'middle' }, dayName(d.day))); });
  const cross = h('line', { class: 'cross', y1: 20, y2: 300, visibility: 'hidden' });
  const dot = h('circle', { class: 'dot', r: 5, visibility: 'hidden' });
  box.className = `chart ${title.firstChild.className.replace('stop ', '')}`; // The line wears the city's colour.
  svg.append(...bars, cross, h('path', { class: 'line', d: days.map((d, i) => `${i ? 'L' : 'M'}${x(d).toFixed(1)} ${y(d.price).toFixed(1)}`).join('') }), dot);
  const tip = h('div', { class: 'tip', hidden: true });
  const point = (i) => {
    const d = days[i];
    bars.forEach((b, k) => b.classList.toggle('on', k === i));
    for (const [k, v] of Object.entries({ x1: x(d), x2: x(d), visibility: 'visible' })) cross.setAttribute(k, v);
    for (const [k, v] of Object.entries({ cx: x(d), cy: y(d.price), visibility: 'visible' })) dot.setAttribute(k, v);
    tip.replaceChildren(h('div', { class: 'dim' }, dayName(d.day)), h('div', {}, h('b', { class: 'num' }, silver(d.price)), ' silver'), h('div', {}, h('b', { class: 'num' }, silver(d.sold)), ' sold'));
    tip.hidden = false;
    const at = (x(d) / W) * svg.clientWidth;
    tip.style.left = `${at > svg.clientWidth * 0.7 ? at - tip.offsetWidth - 14 : at + 14}px`;
  };
  const leave = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); bars.forEach((b) => b.classList.remove('on')); };
  svg.addEventListener('pointermove', (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    point(days.reduce((best, d, i) => (Math.abs(x(d) - px) < Math.abs(x(days[best]) - px) ? i : best), 0));
  });
  svg.addEventListener('pointerleave', leave);
  box.replaceChildren(title, svg, tip, h('details', {}, h('summary', {}, 'Show as a table'),
    h('table', {}, h('thead', {}, h('tr', {}, ['Day', 'Average price', 'Sold'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, [...days].reverse().map((d) => h('tr', {}, h('td', {}, dayName(d.day)), h('td', { class: 'num' }, silver(d.price)), h('td', { class: 'num' }, silver(d.sold))))))));
}
