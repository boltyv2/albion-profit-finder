import { get, h, pic, silver, toast } from './dom.js';
import { category, DOWNLOAD, PAGES, RESTS } from './views.js';

const SERVERS = [['europe', 'Europe'], ['americas', 'Americas'], ['asia', 'Asia']];

export async function settingsPage(main, app, save) {
  const s = () => app.state.settings;
  const row = (label, help, control) => h('label', { class: 'row' }, h('span', {}, label, help ? h('small', {}, help) : null), control);
  const number = (key, label, help) => row(label, help, h('input', {
    class: 'field num', type: 'number', step: 'any', min: 0, value: s()[key],
    onchange: async (e) => { await save({ [key]: Number(e.target.value) }); e.target.value = s()[key]; },
  }));
  const select = (key, label, help, options) => row(label, help, h('select', { class: 'field', onchange: (e) => save({ [key]: e.target.value }) },
    options.map(([v, text]) => h('option', { value: v, selected: v === s()[key] }, text))));

  const cities = app.state.cities.slice(1);

  // The hideout is picked by the name of its zone, which settles its bonuses.
  const zones = h('datalist', { id: 'zones' });
  const gives = h('div', { class: 'gives' });
  let known = new Map();
  const showHideout = async () => {
    const data = await get('/api/hideouts').catch(() => null);
    if (!data) return;
    if (!known.size) {
      known = new Map(data.zones.map(([name]) => [name.toLowerCase(), name]));
      zones.replaceChildren(...data.zones.map(([name, what]) => h('option', { value: name }, what)));
    }
    gives.replaceChildren(...hideoutText(data.mine));
  };
  const zone = h('input', {
    class: 'field zone', type: 'search', list: 'zones', value: s().hideoutZone, placeholder: 'No hideout', autocomplete: 'off', spellcheck: 'false',
    onchange: async (e) => {
      const name = e.target.value.trim() ? known.get(e.target.value.trim().toLowerCase()) : '';
      if (name === undefined) toast('There is no hideout zone with that name');
      else { await save({ hideoutZone: name }); await showHideout(); }
      e.target.value = s().hideoutZone;
    },
  });
  const power = h('select', { class: 'field', onchange: async (e) => { await save({ hideoutPower: Number(e.target.value) }); await showHideout(); } },
    [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => h('option', { value: n, selected: n === s().hideoutPower }, String(n))));
  const also = h('div', { class: 'cities' }, [['island', 'Your island'], ...RESTS.map((r) => [r, r])].map(([id, text]) => h('label', {}, h('input', {
    type: 'checkbox', value: id, checked: s().alsoCraftAt.includes(id),
    onchange: () => save({ alsoCraftAt: [...also.querySelectorAll('input:checked')].map((x) => x.value) }),
  }), text)));

  const specs = h('div', { class: 'specs' });
  main.replaceChildren(h('h1', {}, pic(PAGES.settings.icon), 'Settings'), h('p', { class: 'intro' }, 'Changes are saved as you make them. Silver, weight, focus and premium are in the bar at the top. Station fees and the cities to leave out are on the pages with the results.'),
    h('div', { class: 'form' },
      h('section', {}, h('h2', {}, 'Server'),
        select('server', 'Take prices from', 'The server you play on. Prices, sales history, gold and daily bonuses all come from it.', SERVERS)),
      h('section', {}, h('h2', {}, 'Crafting'),
        number('silverFactor', 'Global discount factor', 'The game multiplies fixed silver fees, such as transmuting, by this. To find it, look up what transmuting tier 4 wood to tier 5 costs, subtract the station fee and divide by 781.'),
        h('details', {}, h('summary', {}, 'Focus efficiency from your Destiny Board'),
          h('p', { class: 'dim' }, 'The focus cost efficiency points you have in each category. 10,000 points halve the focus cost.'), specs)),
      h('section', {}, h('h2', {}, 'Hideout'),
        row('Zone your hideout is in', 'Start typing the name. It works for the black zone and the Avalon roads. Leave it empty if you have none.', zone), zones,
        row('Power level', 'Shown in the hideout. It raises crafting, not refining.', power),
        gives),
      h('section', {}, h('h2', {}, 'Other places to craft'),
        h('p', { class: 'dim' }, 'Tick a place to have it compared with the cities every time. You can always pick one yourself on the crafting pages.'), also),
      h('section', {}, h('h2', {}, 'Island'),
        select('islandCity', 'Where your island is', 'It keeps the crafting and farming specialties of its city.', [['best', 'Best city for each'], ...cities.map((c) => [c, c])]),
        number('labourYield', 'Labourer yield, %', '150 is a happy labourer one tier above the journal. Tier 8 journals are capped lower by themselves.')),
      h('section', {}, h('h2', {}, 'Results'),
        number('marketShare', 'Your share of daily sales, %', 'How much of what a city sells in a day you expect to sell yourself. Lower is more careful.'),
        number('autoRefresh', 'Fetch new prices every, minutes', '0 turns it off. Sales history is fetched every six hours.')),
      h('section', {}, h('h2', {}, 'Data'),
        h('p', { class: 'dim' }, `This is version ${app.state.version} of the program. `, app.state.update ? h('a', { href: DOWNLOAD, target: '_blank', rel: 'noopener' }, `Version ${app.state.update} is out`) : 'You get a message at the top when there is a newer one.'),
        h('p', { class: 'dim' }, app.state.game ? `Game files from ${new Date(app.state.game.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} with ${silver(app.state.game.items)} items and ${silver(app.state.game.recipes)} recipes. A newer version is looked for every week.` : 'Game files are not loaded.'),
        h('p', { class: 'dim' }, 'Prices come from the Albion Online Data Project, where players share what they see in the market. Running its free client while you play makes the prices you look at appear here within minutes.'))));
  await showHideout();
  for (const cat of await get('/api/specs').catch(() => [])) {
    specs.append(h('label', {}, category(cat), h('input', {
      class: 'field num', type: 'number', min: 0, value: s().specs[cat] || '',
      onchange: (e) => save({ specs: { ...s().specs, [cat]: Number(e.target.value) } }),
    })));
  }
}

function hideoutText(mine) {
  if (!mine) return [];
  const pct = (x) => `${Number((x * 100).toFixed(1))}%`;
  const names = mine.special.map((c) => category(c).toLowerCase());
  const list = `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  const line = (rate, text) => h('div', {}, h('dt', {}, text), h('dd', { class: 'num' }, pct(rate)));
  return [h('p', {}, `${mine.zone} (${mine.what}). Materials you get back without focus:`), h('dl', { class: 'ledger' },
    line(mine.specialRate, `Crafting ${list}`), line(mine.otherRate, 'Crafting anything else'),
    mine.resource ? line(mine.resourceRate, `Refining ${category(mine.resource).toLowerCase()}`) : null,
    line(mine.refiningRate, mine.resource ? 'Refining anything else' : 'Refining'))];
}
