import { h, level, pic, post, silver, toast } from './dom.js';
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

/** The items the player never wants to see, each with a way back. */
function hiddenItems(app, save) {
  const box = h('section', {});
  const draw = () => {
    const list = app.state.hidden;
    box.replaceChildren(h('h2', {}, 'Hidden items'), list.length ? h('div', { class: 'hidden-items' }, list.map((x) => h('span', {}, pic(x.id), `${x.name} `, level(x.tier, x.ench),
      h('button', { class: 'btn plain', type: 'button', 'aria-label': `Show ${x.name} ${x.tier}.${x.ench} again`, onclick: async () => { await save({ hidden: app.state.settings.hidden.filter((id) => id !== x.id) }); draw(); } }, 'Show again'))))
      : h('p', { class: 'dim' }, 'None. Open a result and press “Never show this item” to leave it out of every list.'));
  };
  draw();
  return box;
}

/** Saving everything of the player's own to a file, and bringing it back. */
function backupSection() {
  const ask = h('p', { class: 'notice', hidden: true });
  const file = h('input', {
    type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
      const [picked] = file.files;
      file.value = '';
      if (!picked) return;
      let backup;
      try { backup = JSON.parse(await picked.text()); } catch { toast('That is not a backup of this program'); return; }
      const from = new Date(backup?.at);
      const when = backup?.at && !Number.isNaN(from.getTime()) ? ` from ${from.toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })}` : '';
      ask.hidden = false;
      ask.replaceChildren(h('span', {}, `This puts the backup${when} in place of your settings, log, alerts and own prices. What is here now is gone after that.`),
        h('button', { class: 'btn main-btn', type: 'button', onclick: async () => {
          try {
            await post('/api/backup', { backup });
            toast('Everything is back');
            setTimeout(() => location.reload(), 600);
          } catch (err) { toast(err.message); ask.hidden = true; }
        } }, 'Restore'), h('button', { class: 'btn', type: 'button', onclick: () => { ask.hidden = true; } }, 'Cancel'));
    },
  });
  return h('section', {}, h('h2', {}, 'Backup'),
    h('p', { class: 'dim' }, 'Your settings, profit log, alerts, specs, islands and own prices in one file. The program also keeps a copy of its own on this PC. When you unpack a new version in another folder, it offers to bring everything back.'),
    h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/api/backup', download: '' }, 'Save a backup'), h('button', { class: 'btn', type: 'button', onclick: () => file.click() }, 'Restore a backup'), file), ask);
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
        number('bmHours', 'Black Market buyers seen within, hours', 'Its buy orders are gone within hours, so older ones are left out on every page.'),
        row('Count with my profit log', 'When the log shows that you get less, or more, than a page promises, the overview and Today\'s plan expect that of the next deals too.', h('input', { type: 'checkbox', checked: s().learn, onchange: (e) => save({ learn: e.target.checked }) })),
        number('autoRefresh', 'Fetch new prices every, minutes', '0 turns it off. Sales history is fetched every six hours.')),
      h('section', {}, h('h2', {}, 'How long things take'), h('p', { class: 'dim' }, 'Rough minutes are fine. They are only used for the profit per hour.'),
        number('timeRide', 'A ride from one city to the next, minutes'), number('timeRisky', 'A ride to or from Caerleon, a hideout or a Rest, minutes'), number('timeDeal', 'Buying, making and selling one kind of thing, minutes')),
      hiddenItems(app, save), backupSection(),
      h('section', {}, h('h2', {}, 'Data'),
        h('p', { class: 'dim' }, `This is version ${app.state.version} of the program. `, app.state.update ? h('a', { href: DOWNLOAD, target: '_blank', rel: 'noopener' }, `Version ${app.state.update} is out`) : 'You get a message at the top when there is a newer one.'),
        h('p', { class: 'dim' }, app.state.game ? `Game files from ${new Date(app.state.game.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} with ${silver(app.state.game.items)} items and ${silver(app.state.game.recipes)} recipes. A newer version is looked for every week.` : 'Game files are not loaded.'),
        h('p', { class: 'dim' }, 'Prices come from the Albion Online Data Project, where players share what they see in the market. Running its free client while you play shares the prices you look at with everyone.'))));
}
