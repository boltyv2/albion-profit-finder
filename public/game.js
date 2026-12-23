// What is read from the game while the player plays: what to tick, and what came of it.
import { age, h, silver } from './dom.js';

const RECENT = 15 * 60_000;

/** For the top bar: that prices come straight from the game right now. */
export function seenLine({ reader, now }) {
  const m = reader?.market;
  if (!m?.at || now - m.at > RECENT) return null;
  const min = Math.floor((now - m.at) / 60_000);
  return `Read ${silver(m.count)} price${m.count > 1 ? 's' : ''} in ${m.city} ${min < 1 ? 'just now' : `${age(min)} ago`}`;
}

/** What to say about the market in the game: what was read, or what stands in the way. */
export function marketLine({ reader, now, settings }) {
  const m = reader?.market || {};
  const last = Math.max(m.locked || 0, m.where || 0, m.other || 0, m.elsewhere || 0);
  if (last > (m.at || 0)) {
    if (last === m.locked) return 'The game sends the market to your account encrypted, so its prices cannot be read. That differs from one character and account to the next, and nobody can change it. Prices keep coming from the price service.';
    if (last === m.where) return 'Leave the market and walk in again. You were there already when this started, so it is not known which city it is.';
    if (last === m.other) return `You are looking at the market of another server than ${settings.server[0].toUpperCase()}${settings.server.slice(1)}, where the prices here come from.`;
    return 'The market you are looking at is not in one of the cities. Portal towns have markets of their own, which are not used here.';
  }
  if (!m.at) return 'Open the market in a city and look around. Every page you see is used here, and goes before older prices.';
  return `Read ${silver(m.count)} price${m.count > 1 ? 's' : ''} in ${m.city}, the last one ${age(Math.floor((now - m.at) / 60_000)) === 'now' ? 'just now' : `${age(Math.floor((now - m.at) / 60_000))} ago`}. They are used until the price service has something newer.`;
}

/** The section on the settings page. */
export function gameSection(app, save) {
  const s = () => app.state.settings;
  const line = h('p', { class: 'dim', role: 'status' });
  const parts = h('div', { class: 'parts-of' });
  const check = (key, label, help) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s()[key], onchange: async (e) => { await save({ [key]: e.target.checked }); draw(); } }), h('span', {}, label, h('small', {}, help)));
  const draw = () => {
    parts.hidden = !s().readGame;
    const { status } = app.state.reader || {};
    line.textContent = !s().readGame ? 'It only listens to what the game sends to this PC, and changes nothing in the game. Everything stays on this PC.'
      : status === 'nodriver' ? 'This needs Npcap, a free driver. There is a link on the page Crafting specs.' : ['missing', 'failed'].includes(status) ? 'The reader is not running. The page Crafting specs says what is wrong.'
        : s().readMarket ? marketLine(app.state) : '';
  };
  parts.append(check('readMarket', 'Market prices', 'The pages of the market you open, with how many there are at each price'), check('readTrades', 'Trades', 'Mails about your buy and sell orders, once you open them. They go into the profit log'));
  draw();
  return { el: h('section', {}, h('h2', {}, 'Read from the game'), h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s().readGame, onchange: async (e) => { await save({ readGame: e.target.checked }); draw(); } }), h('span', {}, 'Read along while I play', h('small', {}, 'Your crafting specs and the Global discount factor, and what you tick below'))), parts, line), draw };
}
