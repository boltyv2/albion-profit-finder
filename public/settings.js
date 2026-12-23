import { h, silver } from './dom.js';
import { gameSection } from './game.js';
import { DOWNLOAD } from './views.js';

const SERVERS = [['europe', 'Europe'], ['americas', 'Americas'], ['asia', 'Asia']];

/** Where the factor comes from, or how to find it when the game is not read along. */
function factorHelp({ server, readGame, factorRead }) {
  const name = (x) => SERVERS.find(([id]) => id === x)[1];
  const what = 'The game multiplies fixed silver fees, such as transmuting, by this.';
  const by = `To find it yourself, look up what transmuting tier 4 wood to tier 5 costs, subtract the station fee and divide by 781.`;
  if (factorRead && factorRead.server !== server) return `${what} This one is from the ${name(factorRead.server)} server. Log in on the ${name(server)} server with the program open to get the right one. ${by}`;
  const seen = factorRead ? ` Read from the game on ${new Date(factorRead.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}.` : '';
  if (readGame) return `${what}${seen} It is kept up to date by itself when you play on the ${name(server)} server.`;
  return `${what}${seen} ${by} Or let the program read it from the game: tick that above.`;
}

export async function settingsPage(main, app, save) {
  const s = () => app.state.settings;
  const row = (label, help, control) => h('label', { class: 'row' }, h('span', {}, label, help ? h('small', {}, help) : null), control);
  const number = (key, label, help) => row(label, help, h('input', {
    class: 'field num', type: 'number', step: 'any', min: 0, value: s()[key],
    onchange: async (e) => { await save({ [key]: Number(e.target.value) }); e.target.value = s()[key]; },
  }));
  const select = (key, label, help, options) => row(label, help, h('select', { class: 'field', onchange: (e) => save({ [key]: e.target.value }) },
    options.map(([v, text]) => h('option', { value: v, selected: v === s()[key] }, text))));

  const game = gameSection(app, save);
  app.tick = game.draw; // What comes in from the game shows while the page is open.
  main.replaceChildren(h('h1', {}, 'Settings'), h('p', { class: 'intro' }, 'Changes are saved as you make them. Silver, weight, focus and premium are in the bar at the top. Station fees and the cities to leave out are on the pages with the results, and your islands and hideouts have ', h('a', { href: '#places' }, 'a page of their own'), '.'),
    h('div', { class: 'form' },
      h('section', {}, h('h2', {}, 'Server'),
        select('server', 'Take prices from', 'The server you play on. Prices, sales history, gold and daily bonuses all come from it.', SERVERS)),
      game.el,
      h('section', {}, h('h2', {}, 'Crafting'),
        number('silverFactor', 'Global discount factor', factorHelp(s())),
        h('p', { class: 'dim' }, 'Your levels on the Destiny Board have their own page: ', h('a', { href: '#specs' }, 'Crafting specs'))),
      h('section', {}, h('h2', {}, 'Labourers'),
        number('labourYield', 'Labourer yield, %', '150 is a happy labourer one tier above the journal. Tier 8 journals are capped lower by themselves. This is used until you add an island with labourers; each island has its own.')),
      h('section', {}, h('h2', {}, 'Results'),
        number('marketShare', 'Your share of daily sales, %', 'How much of what a city sells in a day you expect to sell yourself. Lower is more careful.'),
        number('risk', 'Trips you lose, %', 'Out of 100 trips through full-loot zones, how many end with you losing everything you carry. It counts for Caerleon, the Black Market, hideouts and the Rests, and is taken off the profit.'),
        number('autoRefresh', 'Fetch new prices every, minutes', '0 turns it off. Sales history is fetched every six hours.')),
      h('section', {}, h('h2', {}, 'Data'),
        h('p', { class: 'dim' }, `This is version ${app.state.version} of the program. `, app.state.update ? h('a', { href: DOWNLOAD, target: '_blank', rel: 'noopener' }, `Version ${app.state.update} is out`) : 'You get a message at the top when there is a newer one.'),
        h('p', { class: 'dim' }, app.state.game ? `Game files from ${new Date(app.state.game.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} with ${silver(app.state.game.items)} items and ${silver(app.state.game.recipes)} recipes. A newer version is looked for every week.` : 'Game files are not loaded.'),
        h('p', { class: 'dim' }, 'Prices come from the Albion Online Data Project, where players share what they see in the market. Running its free client while you play shares the prices you look at with everyone.'))));
}
