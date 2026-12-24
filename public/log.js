// What the player set out to do, what the program said it would earn, and what it did.
import { age, amount, get, h, level, percent, pic, post, silver, stop, toast } from './dom.js';
import { PAGES, VIEWS } from './views.js';

const newId = () => Date.now().toString(36);
const added = new Map(); // What was added from the panel since the program opened, so it is not added twice by mistake.

/** The button in the panel that puts a result in the log, with what the program says about it. */
export function doing(app, view, r) {
  const key = `${view} ${r.key} ${r.units} ${Math.round(r.total)}`;
  const link = () => h('a', { class: 'btn', href: '#log' }, 'In your profit log');
  if (added.has(key)) return link();
  const button = h('button', {
    class: 'btn main-btn', type: 'button',
    onclick: async () => {
      const spent = Math.round(r.spent ?? r.cost * r.units);
      // What has to be bought, so that the mails about it can say what it really cost.
      const buys = [...(r.buys || []), ...(r.orders || [])].map((b) => ({ item: b.id, city: b.city, amount: b.amount, each: b.each ?? b.top }));
      try {
        await post('/api/log', { id: newId(), at: Date.now(), server: app.state.settings.server, view, item: r.id, q: r.q, name: r.name, from: r.from || '', to: r.to || '', how: r.how, units: r.units, made: Math.max(1, Math.round(r.units * (r.makes || 1))), buys, said: { spent, earned: Math.round(spent + r.total) }, spent, earned: null });
        added.set(key, true);
        button.replaceWith(link());
        toast('Added to your profit log');
      } catch (err) { toast(err.message); }
    },
  }, 'I\'m doing this');
  return button;
}

const when = (at) => { const min = Math.floor((Date.now() - at) / 60_000); return min < 1 ? 'just now' : `${age(min)} ago`; };
const signed = (n) => `${n > 0 ? '+' : ''}${silver(n)}`.replace('-', '−');
const colour = (n) => (n > 0 ? 'good' : n < 0 ? 'bad' : '');

export async function logPage(main, app, current) {
  let data = await get('/api/log').catch(() => null);
  if (!current()) return;
  const head = [h('h1', {}, PAGES.log.name),
    h('p', { class: 'intro' }, 'Press “I\'m doing this” on a result to put it here. When it is sold, fill in what you really got, and see how close the program was. Taxes are already taken off what it says you get. Until it is finished, Today\'s plan leaves its silver and its sales alone.')];
  if (!data) { main.replaceChildren(...head, h('p', { class: 'intro' }, 'Prices are on their way.')); setTimeout(() => { if (current()) logPage(main, app, current); }, 2000); return; }
  const holder = h('div');
  const send = async (body) => { try { data = await post('/api/log', body); draw(); } catch (err) { toast(err.message); } };

  /** A number the player fills in. Empty is unknown. */
  const box = (e, key, label) => h('input', {
    class: 'field money num', inputmode: 'numeric', value: e[key] === null ? '' : silver(e[key]), 'aria-label': `${label} for ${e.name}`, placeholder: key === 'earned' && e.said ? silver(e.said.earned) : '',
    onchange: (ev) => { const n = ev.target.value.trim() === '' ? null : amount(ev.target.value); if (n === null && ev.target.value.trim()) { ev.target.value = e[key] === null ? '' : silver(e[key]); return; } send({ id: e.id, [key]: n }); },
  });
  const line = (e) => {
    const profit = e.earned === null ? null : e.earned - (e.spent ?? 0);
    const said = e.said ? e.said.earned - e.said.spent : null;
    let sure = false;
    const remove = h('button', { class: 'btn plain', type: 'button', onclick: () => { if (sure) send({ id: e.id, gone: true }); else { sure = true; remove.textContent = 'Sure?'; } } }, 'Remove');
    return h('tr', {},
      h('td', {}, h('span', { class: 'item' }, e.item ? pic(e.item, e.q) : h('span', { class: 'nopic' }), h('span', { class: 'name' }, `${e.units > 1 ? `${silver(e.units)} × ` : ''}${e.name}`), h('span', { class: 'sub' }, e.tier ? [level(e.tier, e.ench), '  '] : null, [VIEWS[e.view]?.name, when(e.at), e.sold && e.sold < e.made ? `${silver(e.sold)} of ${silver(e.made)} sold` : null].filter(Boolean).join(', ')))),
      h('td', { class: 'left hide-3' }, h('div', { class: 'route' }, e.from ? stop(e.from) : null, e.to && e.to !== e.from ? stop(e.to) : null)),
      h('td', {}, box(e, 'spent', 'Paid')), h('td', {}, box(e, 'earned', 'Got')),
      h('td', { class: `num total ${colour(profit)}` }, profit === null ? '' : signed(profit)), h('td', { class: 'num dim hide-3' }, said === null ? '' : signed(said)),
      h('td', { class: 'nowrap' }, e.done ? h('button', { class: 'btn plain', type: 'button', onclick: () => send({ id: e.id, done: false }) }, 'Open again')
        : h('button', { class: 'btn', type: 'button', disabled: e.earned === null, title: e.earned === null ? 'Fill in what you got first' : null, onclick: () => send({ id: e.id, done: true }) }, 'Finished'), remove));
  };
  const table = (list) => h('table', { class: 'log' }, h('thead', {}, h('tr', {}, [['What'], ['Where', 'left hide-3'], ['Paid'], ['Got, after taxes'], ['Profit'], ['Program said', 'hide-3'], ['']].map(([t, c]) => h('th', { scope: 'col', class: c }, t)))), h('tbody', {}, list.map(line)));

  const draw = () => {
    const { entries, trades, total } = data;
    const [open, done] = [entries.filter((e) => !e.done), entries.filter((e) => e.done)];
    const figure = (label, value, cls = '') => h('div', {}, h('dt', {}, label), h('dd', { class: `num ${cls}` }, value));
    holder.replaceChildren(...[
      total.count ? h('dl', { class: 'figures' }, figure('Earned so far', signed(total.profit), `big ${colour(total.profit)}`), figure('Finished', silver(total.count)),
        total.compared ? figure('The program said', signed(total.said)) : null, total.compared && total.said > 0 ? figure('Of that, you got', percent(total.real / total.said)) : null) : null,
      lessons(),
      open.length ? h('h2', { class: 'apart' }, 'Not finished yet') : null, open.length ? table(open) : null,
      done.length ? h('h2', { class: 'apart' }, 'Finished') : null, done.length ? table(done) : null,
      !entries.length ? h('p', { class: 'intro' }, 'Nothing here yet. Open a result on any page, such as ', h('a', { href: '#overview' }, 'the overview'), ', and press “I\'m doing this”. You can also write something down yourself below.') : null,
      own(),
      trades.length ? h('h2', { class: 'apart' }, 'Trades from your mails') : null,
      trades.length ? h('p', { class: 'intro' }, 'Buy and sell orders that ended, read when you opened the mail in the game. What belongs to something above is filled in there by itself: a sale under Got, and what you bought under Paid, unless you typed that in yourself.') : h('p', { class: 'intro apart' }, app.state.settings.readGame && app.state.settings.readTrades ? 'Open the mails about your buy and sell orders in the game, and they show up here. Buying from and selling to someone else\'s order at once sends no mail, so those you fill in yourself.'
        : ['The program can fill in what your orders sold for, from the mails in the game. ', h('a', { href: '#settings' }, 'Turn that on in Settings'), '.']),
      trades.length ? h('table', {}, h('thead', {}, h('tr', {}, [['Item'], ['Where', 'left'], ['How many'], ['Silver'], ['After taxes'], ['When']].map(([t, c]) => h('th', { scope: 'col', class: c }, t)))),
        h('tbody', {}, trades.map((t) => h('tr', {}, h('td', {}, h('a', { class: 'item', href: `#prices/${encodeURIComponent(t.item)}` }, pic(t.item), h('span', { class: 'name' }, t.title || t.item), h('span', { class: 'sub' }, t.tier ? [level(t.tier, t.ench), '  '] : null, `${t.kind === 'sold' ? 'Sold' : 'Bought'}${t.entry ? ', counted above' : ''}`))),
          h('td', { class: 'left' }, t.city ? stop(t.city) : ''), h('td', { class: 'num' }, t.amount < t.of ? `${silver(t.amount)} of ${silver(t.of)}` : silver(t.amount)), h('td', { class: 'num' }, silver(t.silver)),
          h('td', { class: `num ${t.kind === 'sold' ? 'good' : ''}` }, silver(t.net)), h('td', {}, when(t.at)))))) : null].filter(Boolean));
  };

  /** How close the program was on each page, and whether that counts from now on. */
  const lessons = () => {
    const pages = Object.entries(data.pages || {}).filter(([v]) => VIEWS[v]).sort((a, b) => b[1].count - a[1].count);
    if (!pages.length) return total0() ? h('p', { class: 'intro' }, 'After three finished deals from the same page, the program shows how close it was there, and counts with that.') : null;
    return h('section', { class: 'fromgame' }, h('b', {}, 'How much of the promised profit you got'),
      h('ul', { class: 'plain' }, pages.map(([v, x]) => h('li', {}, `${VIEWS[v].name}: `, h('b', { class: 'num' }, percent(x.ratio)), h('span', { class: 'dim' }, `, over ${x.count} finished deals`)))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: app.state.settings.learn, onchange: async (e) => { try { app.state = await post('/api/settings', { learn: e.target.checked }); toast('Saved'); } catch (err) { toast(err.message); } } }), 'Count with this from now on'),
      h('p', { class: 'dim' }, 'The overview and Today\'s plan then expect as much of the next deals. The fewer deals there are to go by, the less it changes.'));
  };
  const total0 = () => data.total.count > 0;

  /** Something the program had no part in. */
  const own = () => {
    const name = h('input', { class: 'field', maxlength: 80, placeholder: 'Chests from a dungeon', 'aria-label': 'What you did' });
    const paid = h('input', { class: 'field money num', inputmode: 'numeric', placeholder: '0' });
    const got = h('input', { class: 'field money num', inputmode: 'numeric' });
    return h('form', {
      class: 'filters apart',
      onsubmit: (e) => {
        e.preventDefault();
        const earned = got.value.trim() ? amount(got.value) : null;
        if (!name.value.trim()) { name.focus(); return; }
        send({ id: newId(), at: Date.now(), server: app.state.settings.server, name: name.value, spent: amount(paid.value) || 0, earned, done: earned !== null });
      },
    }, h('label', {}, 'Write something down yourself', name), h('label', {}, 'Paid', paid), h('label', {}, 'Got', got), h('button', { class: 'btn' }, 'Add'));
  };
  main.replaceChildren(...head, holder);
  draw();
  let seen = app.state.reader?.logged;
  app.tick = async () => {
    if (app.state.reader?.logged === seen || (main.contains(document.activeElement) && document.activeElement.matches('input'))) return;
    seen = app.state.reader?.logged;
    const next = await get('/api/log').catch(() => null);
    if (next && current()) { data = next; draw(); }
  };
}
