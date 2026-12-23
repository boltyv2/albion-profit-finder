// What the player wants a message about, and the small form for it on the pages with results.
import { amount, get, h, level, pic, post, QUALITY, silver, stop, toast } from './dom.js';
import { line } from './icons.js';
import { askToNotify, canNotify, show } from './news.js';
import { searchBox } from './prices.js';
import { PAGES, VIEWS } from './views.js';

const newId = () => Date.now().toString(36);
/** Which filters of a page are set to something else than usual, in words. */
function filtersOf(view, query) {
  const q = new URLSearchParams(query);
  const out = [];
  for (const f of VIEWS[view].filters) {
    if (f.type === 'setting' || !q.has(f.key)) continue;
    const v = q.get(f.key);
    const usual = f.value === true ? '1' : f.value === undefined ? '' : String(f.value);
    if (v === usual || (f.type === 'check' && v === '0' && !f.value) || (f.key === 'vol' && v === '0' && !usual)) continue;
    const name = f.options?.find?.((o) => Array.isArray(o) && o[0] === v)?.[1];
    out.push(f.type === 'check' ? (v === '1' ? f.label : `not: ${f.label}`) : `${f.label} ${name || v.replaceAll(',', ', ')}`);
  }
  return out.join('. ');
}

/** "Tell me when something here earns …", under the filters it goes by. */
export function watchPage(view, query, rows, server) {
  const best = Math.max(...rows.map((r) => r.total));
  const start = Math.max(1000, Number((best * 1.2).toPrecision(2)));
  const open = h('button', { class: 'btn plain', type: 'button', onclick: () => { form.hidden = false; open.hidden = true; input.focus(); input.select(); } }, line('alerts'), 'Tell me about good ones');
  const input = h('input', { class: 'field money num', inputmode: 'numeric', value: silver(start), 'aria-label': 'Total profit' });
  const form = h('form', {
    class: 'watch', hidden: true,
    onsubmit: async (e) => {
      e.preventDefault();
      const n = amount(input.value);
      if (!n) { input.focus(); return; }
      try {
        await post('/api/alerts', { alerts: [...await get('/api/alerts'), { id: newId(), server, kind: 'page', view, query, amount: n }] });
        toast('You will get a message');
        form.replaceChildren(h('a', { href: '#alerts' }, 'See your alerts'));
        if (canNotify() === 'default') askToNotify();
      } catch (err) { toast(err.message); }
    },
  }, 'Send a message when something with these filters earns at least', input, h('button', { class: 'btn' }, 'Set alert'));
  return [open, form];
}
export async function alertsPage(main, id, app, current) {
  const serverOf = () => app.state.settings.server;
  let list = await get('/api/alerts').catch(() => null);
  if (!current()) return;
  const head = [h('h1', {}, PAGES.alerts.name),
    h('p', { class: 'intro' }, 'Get a message when an item is cheap or dear enough, or when a page finds something good. The program has to be open for it; it may be minimised. Prices are looked at each time new ones come in.')];
  if (!list) { main.replaceChildren(...head, h('p', { class: 'intro' }, 'Prices are on their way.')); setTimeout(() => { if (current()) alertsPage(main, id, app, current); }, 2000); return; }
  const holder = h('div');
  const save = async (next) => {
    try { list = await post('/api/alerts', { alerts: next }); draw(); return true; } catch (err) { toast(err.message); return false; }
  };

  /* ---------- Whether Windows shows them ---------- */
  const allow = h('section', { class: 'fromgame' });
  const drawAllow = () => {
    const now = canNotify();
    allow.replaceChildren(h('b', {}, { granted: 'Windows messages are on', default: 'Windows messages are off', denied: 'Windows messages are blocked' }[now]), h('p', { class: 'dim' }, ...{
      granted: ['Nothing to see when you send a test? Then Windows has them off, or Focus assist is on. '],
      default: ['Without them you only see a message inside the program. '],
      denied: ['You still see them inside the program. To allow them: click the icon left of the title of this window or press Alt+Space, open the site settings, and allow notifications.'],
    }[now], now === 'default' ? h('button', { class: 'btn', type: 'button', onclick: async () => { await askToNotify(); drawAllow(); } }, 'Turn them on') : null,
    now === 'granted' ? h('button', { class: 'btn', type: 'button', onclick: () => show({ title: 'This is a test', text: 'A message about an alert looks like this.', link: 'alerts', at: Date.now() }) }, 'Send a test') : null));
  };
  drawAllow();

  /* ---------- A new one ---------- */
  const make = h('div');
  const one = async (item) => {
    const it = await get(`/api/item/${encodeURIComponent(item)}`).catch(() => null);
    if (!it || !current()) return;
    const cities = [...new Set(it.cells.map((c) => c.city))];
    const s = { when: 'below', city: '', q: 1 };
    const known = () => {
      const cells = it.cells.filter((c) => c.q === s.q && (!s.city || c.city === s.city) && (s.when === 'above' || c.city !== 'Black Market'));
      const p = cells.map((c) => (s.when === 'below' ? c.ask : c.bid)).filter(Boolean);
      return p.length ? (s.when === 'below' ? Math.min(...p) : Math.max(...p)) : 0;
    };
    const now = h('span', { class: 'dim' });
    const input = h('input', { class: 'field money num', inputmode: 'numeric', 'aria-label': 'Price' });
    const suggest = () => {
      const p = known();
      now.textContent = p ? `Now ${silver(p)}` : 'No price known right now';
      input.value = p ? silver(Number((p * (s.when === 'below' ? 0.9 : 1.1)).toPrecision(3))) : '';
    };
    const pick = (key, options, label) => h('label', {}, label, h('select', { class: 'field', onchange: (e) => { s[key] = key === 'q' ? Number(e.target.value) : e.target.value; suggest(); } }, options.map(([v, text]) => h('option', { value: v }, text))));
    suggest();
    make.replaceChildren(h('form', {
      class: 'filters new-alert',
      onsubmit: async (e) => {
        e.preventDefault();
        const n = amount(input.value);
        if (!n) { input.focus(); return; }
        if (canNotify() === 'default') { await askToNotify(); drawAllow(); }
        if (await save([...list, { id: newId(), server: serverOf(), kind: 'price', item: it.id, ...s, amount: n }])) { make.replaceChildren(); toast('You will get a message'); if (id) location.hash = 'alerts'; }
      },
    }, h('div', { class: 'item' }, pic(it.id), h('span', { class: 'name' }, it.name), h('span', { class: 'sub' }, level(it.tier, it.ench))),
    pick('when', [['below', 'Someone sells it for at most'], ['above', 'Someone pays at least']], 'Tell me when'),
    h('label', {}, 'Silver', input), pick('city', [['', 'Any city'], ...cities.map((c) => [c, c])], 'In'),
    it.maxQ > 1 ? pick('q', [1, 2, 3, 4, 5].slice(0, it.maxQ).map((q) => [q, QUALITY[q]]), 'Quality') : null,
    h('button', { class: 'btn main-btn' }, 'Set alert'), now));
    input.focus();
    input.select();
  };

  /* ---------- Those there are ---------- */
  const draw = () => {
    holder.replaceChildren(list.length ? h('table', {}, h('thead', {}, h('tr', {}, ['What', 'Tell me when', 'On', ''].map((t, k) => h('th', { scope: 'col', class: k === 1 ? 'left' : null }, t)))),
      h('tbody', {}, list.map((a) => h('tr', { class: a.on ? null : 'off' }, h('td', {}, what(a)), h('td', { class: 'left' }, when(a)),
        h('td', {}, h('input', { type: 'checkbox', checked: a.on, 'aria-label': 'On', onchange: (e) => save(list.map((x) => (x === a ? { ...x, on: e.target.checked } : x))) })),
        h('td', {}, h('button', { class: 'btn plain', type: 'button', onclick: () => save(list.filter((x) => x !== a)) }, 'Remove')))))) : h('p', { class: 'intro' }, 'No alerts yet. Find an item above, or press “Tell me about good ones” on a page with results, such as ', h('a', { href: '#flips' }, 'Black Market flips'), '.'));
  };
  const what = (a) => (a.kind === 'price'
    ? h('a', { class: 'item', href: `#prices/${encodeURIComponent(a.item)}` }, pic(a.item, a.q), h('span', { class: 'name' }, a.name), h('span', { class: 'sub' }, level(a.tier, a.ench), a.graded ? `  ${QUALITY[a.q]}` : ''))
    : h('a', { class: 'item', href: `#${a.view}` }, pic(VIEWS[a.view].icon), h('span', { class: 'name' }, VIEWS[a.view].name), h('span', { class: 'sub' }, filtersOf(a.view, a.query) || 'With the usual filters')));
  const when = (a) => (a.kind === 'price'
    ? [a.when === 'below' ? 'Someone sells it for at most ' : 'Someone pays at least ', h('b', { class: 'num' }, silver(a.amount)), a.city ? [' in ', h('span', { class: 'inline' }, stop(a.city))] : ' in any city', a.server !== serverOf() ? `, on the ${a.server} server` : '']
    : ['Something earns at least ', h('b', { class: 'num' }, silver(a.amount)), a.server !== serverOf() ? `, on the ${a.server} server` : '']);
  main.replaceChildren(...head, allow, searchBox({ to: 'alerts', text: 'Find an item to watch' }), make, holder);
  draw();
  if (id) one(id);
}
