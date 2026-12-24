// The player's islands and hideouts: as many as they have, each with its own level, plots, labourers and fee.
import { and, flag, get, h, percent, pic, seg, silver, toast } from './dom.js';
import { category, PAGES, RESTS } from './views.js';

const ISLAND_LEVELS = [1, 2, 3, 4, 5, 6];
const HIDEOUT_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const TIERS = [2, 3, 4, 5, 6, 7, 8];
const MOST = { islands: 30, hideouts: 15 };
// The kinds of labourers by what they bring back, with the keys the program uses.
const KINDS = [['Raw materials', ['WOOD', 'STONE', 'ORE', 'FIBER', 'HIDE', 'FISHING']], ['Refined materials', ['WARRIOR', 'HUNTER', 'MAGE', 'TOOLMAKER']], ['Silver', ['MERCENARY']]];
const lower = (cats) => cats.map((c) => category(c).toLowerCase());
const pct = (x) => `${Number((x * 100).toFixed(1))}%`;

export async function placesPage(main, app, save) {
  let info = { zones: [], gives: {}, cities: {}, guildCities: [], labourers: {} };
  const lists = { islands: h('div', { class: 'mine-list' }), hideouts: h('div', { class: 'mine-list' }) };
  const total = h('p', { class: 'dim' });
  const zones = h('datalist', { id: 'zones' });
  const cities = app.state.cities.slice(1);
  const shown = (kind) => app.state.places[kind];

  // One change at a time, each made on what the one before it left.
  let queue = Promise.resolve();
  const change = (kind, make) => {
    queue = queue.then(async () => {
      await save({ [kind]: make(app.state.settings[kind]) }, () => {});
      info = await get('/api/places').catch(() => info);
      count();
    });
    return queue;
  };
  const update = (kind, id, patch) => change(kind, (list) => list.map((x) => (x.id === id ? { ...x, ...(typeof patch === 'function' ? patch(x) : patch) } : x)));

  const field = (label, control, after) => h('label', {}, label, h('span', { class: 'with' }, control, after || null));
  const choice = (options, value, onpick) => h('select', { class: 'field', onchange: (e) => onpick(e.target.value) },
    options.map((o) => h('option', { value: o, selected: String(o) === String(value) }, String(o))));

  /** The parts every place has: its name, a way to remove it, and the fee. `more` comes below them, and `sync` shows what was really saved. */
  function block(kind, id, { fields, more, about, sync }) {
    const mine = () => shown(kind).find((x) => x.id === id);
    const raw = () => app.state.settings[kind].find((x) => x.id === id);
    const mark = h('span', { class: 'mark' });
    const name = h('input', { class: 'field title', value: raw().name, maxlength: 40, 'aria-label': 'Name', autocomplete: 'off', spellcheck: 'false', onchange: (e) => set({ name: e.target.value }) });
    let sure = false;
    const remove = h('button', {
      class: 'btn plain', type: 'button', onclick: async () => {
        if (!sure) { sure = true; remove.textContent = 'Click again to remove'; return; }
        await change(kind, (list) => list.filter((x) => x.id !== id));
        draw(kind);
      },
    }, 'Remove');
    const number = (key, label, after) => {
      const el = h('input', { class: 'field small num', type: 'number', min: 0, step: 1, onchange: (e) => set({ [key]: e.target.value === '' ? 0 : Number(e.target.value) }) });
      parts.push(() => { el.value = raw()[key]; });
      return field(label, el, after);
    };
    const parts = [];
    const text = h('div', { class: 'about' });
    const craft = h('input', { type: 'checkbox', onchange: (e) => set({ craft: e.target.checked }) });
    const show = () => {
      if (!mine()) return;
      mark.replaceChildren(flag(mine().flag));
      name.value = raw().name;
      name.placeholder = mine().name;
      craft.checked = raw().craft;
      for (const f of parts) f();
      sync?.(mine(), raw());
      text.replaceChildren(...about(mine()));
    };
    const set = async (patch) => { await update(kind, id, patch); show(); };
    const el = h('section', { class: 'mine-place' }, h('div', { class: 'top-line' }, mark, name, remove),
      h('div', { class: 'filters' }, fields({ set, raw, mine, number }), number('fee', 'Station fee per 100 nutrition'),
        h('label', {}, h('span', { class: 'check' }, craft, 'Compare when crafting'))), more?.({ set, raw, mine }) || null, text);
    show();
    return el;
  }

  /** Which kinds of labourers an island has: how many of each, their tier and what they bring back. */
  function crewBox({ set, raw, mine }) {
    const body = h('tbody', {});
    const table = h('table', { class: 'crew' }, h('thead', {}, h('tr', {}, ['Kind', 'Tier', 'How many', 'Yield, %', ''].map((t) => h('th', { scope: 'col' }, t)))), body);
    const help = h('p', { class: 'dim' }, 'The yield is for a journal of their own tier. For each tier the journal is lower they bring back 50 points more, up to 150%. A labourer never takes a journal above their own tier.');
    const left = h('span', { class: 'dim' });
    const rest = () => raw().labourers - raw().crew.reduce((n, w) => n + w.n, 0);
    const change = async (k, patch) => {
      let room;
      await set((x) => {
        // Never at the cost of the other kinds.
        room = mine().most - x.crew.reduce((n, w, m) => n + (m === k ? 0 : w.n), 0);
        return { crew: x.crew.map((w, m) => (m === k ? { ...w, ...patch, n: Math.min(patch.n ?? w.n, room) } : w)) };
      });
      if (patch.n > room) toast(`There is only room for ${silver(room)} of these`);
    };
    let rows = [];
    const row = (k) => {
      const picture = h('span', {});
      const kind = h('select', { class: 'field', 'aria-label': 'Kind of labourer', onchange: (e) => change(k, { kind: e.target.value }) },
        KINDS.map(([label, list]) => h('optgroup', { label }, list.map((t) => h('option', { value: t }, info.labourers[t])))));
      const tier = h('select', { class: 'field', 'aria-label': 'Tier', onchange: (e) => change(k, { tier: Number(e.target.value) }) }, TIERS.map((t) => h('option', { value: t }, String(t))));
      const number = (key, label, min, max) => h('input', {
        class: 'field small num', type: 'number', min, max, step: 1, 'aria-label': label,
        onchange: (e) => change(k, { [key]: Math.max(min, Math.round(Number(e.target.value)) || min) }),
      });
      const n = number('n', 'How many', 1);
      const brings = number('yield', 'Yield in percent', 50, 150);
      const remove = h('button', { class: 'btn plain', type: 'button', onclick: () => set((x) => ({ crew: x.crew.filter((w, m) => m !== k) })) }, 'Remove');
      let shown = '';
      return {
        el: h('tr', {}, h('td', {}, h('span', { class: 'who' }, picture, kind)), h('td', {}, tier), h('td', {}, n), h('td', {}, brings), h('td', {}, remove)),
        kind,
        sync(w) {
          kind.value = w.kind;
          tier.value = String(w.tier);
          n.value = w.n;
          brings.value = w.yield;
          remove.setAttribute('aria-label', `Remove the ${info.labourers[w.kind]} row`);
          const id = `T${w.tier}_JOURNAL_${w.kind}_FULL`;
          if (id !== shown) picture.replaceChildren(pic(shown = id));
        },
      };
    };
    const add = h('button', {
      class: 'btn', type: 'button', onclick: async () => {
        const free = rest() || (raw().labourers < mine().most ? 1 : 0);
        if (!free) { toast('There is no room for more. Lower one of the others first'); return; }
        const last = raw().crew.at(-1);
        const used = new Set(raw().crew.map((w) => w.kind));
        const kind = KINDS.flatMap(([, list]) => list).find((t) => !used.has(t)) || 'WOOD';
        await set((x) => ({ crew: [...x.crew, { kind, tier: last?.tier || 5, n: free, yield: last?.yield || x.yield }] }));
        rows.at(-1)?.kind.focus();
      },
    }, 'Add a kind of labourer');
    return {
      el: h('div', { class: 'crew-box' }, h('div', { class: 'scroll' }, table), help, h('p', { class: 'crew-add' }, add, left)),
      sync() {
        const { crew } = raw();
        if (rows.length !== crew.length) {
          rows = crew.map((w, k) => row(k));
          body.replaceChildren(...rows.map((r) => r.el));
        }
        crew.forEach((w, k) => rows[k].sync(w));
        table.hidden = help.hidden = !crew.length;
        const n = rest();
        left.textContent = !n ? '' : crew.length ? `${silver(n)} more ${n === 1 ? 'has' : 'have'} no kind yet. For those the program picks what pays best.`
          : 'Until you say what kinds you have, the program picks what pays best.';
      },
    };
  }

  function island(x) {
    const farmMost = h('small', {});
    const labourMost = h('small', {});
    let farm;
    let anyYield;
    let crew;
    let menus; // City and level are made again when a change limits them.
    const fields = ({ set, raw, mine, number }) => {
      // When every plot was a farm, a new level fills up as well.
      const resize = (patch) => set({ ...patch, ...(!raw().guild && raw().farm === mine().plots ? { farm: 99 } : {}) });
      const city = h('span', {});
      const level = h('span', {});
      farm = number('farm', 'Farming plots', farmMost);
      menus = () => {
        city.replaceChildren(choice(raw().guild ? info.guildCities : cities, raw().city, (v) => set({ city: v })));
        level.replaceChildren(choice(ISLAND_LEVELS, raw().level, (v) => resize({ level: Number(v) })));
      };
      anyYield = number('yield', 'Labourer yield, %');
      return [
        h('fieldset', {}, h('legend', {}, 'Whose'), seg([[false, 'My own'], [true, 'Guild']], raw().guild, (v) => set({ guild: v, farm: v ? 0 : 99 }), 'Whose island')),
        field('City', city), field('Level', level), farm, number('labourers', 'Labourers', labourMost), anyYield,
      ];
    };
    const more = (tools) => { crew = crewBox(tools); return crew.el; };
    const about = (m) => islandText(m, info.cities[m.city], app.state.settings.cities);
    return block('islands', x.id, { fields, more, about, sync: (m, r) => {
      menus();
      crew.sync();
      farm.hidden = r.guild;
      // Those with a kind have a yield of their own.
      anyYield.firstChild.textContent = r.crew.length ? 'Yield of the rest, %' : 'Labourer yield, %';
      anyYield.hidden = r.crew.length > 0 && r.crew.reduce((n, w) => n + w.n, 0) >= r.labourers;
      farmMost.textContent = `of ${m.plots}`;
      labourMost.textContent = `of ${m.most}`;
    } });
  }

  const known = () => new Map(info.zones.map(([name]) => [name.toLowerCase(), name]));
  function hideout(x) {
    let zone;
    const fields = ({ set, raw }) => {
      zone = h('input', {
        class: 'field zone', type: 'search', list: 'zones', placeholder: 'Start typing', autocomplete: 'off', spellcheck: 'false',
        onchange: (e) => {
          const text = e.target.value.trim();
          const name = text ? known().get(text.toLowerCase()) : '';
          if (name !== undefined) { set({ zone: name }); return; }
          toast('There is no hideout zone with that name');
          e.target.value = raw().zone;
        },
      });
      return [field('Zone', zone), field('Power level', choice(HIDEOUT_LEVELS, raw().power, (v) => set({ power: Number(v) })))];
    };
    const about = (m) => (m.here ? hideoutText(info.gives[m.id]) : [h('p', {}, 'Pick the zone it is in. The biome, the quality and the bonuses follow from that.')]);
    return block('hideouts', x.id, { fields, about, sync: (m, r) => { zone.value = r.zone; } });
  }

  const draw = (kind) => lists[kind].replaceChildren(...(shown(kind).length ? shown(kind).map(kind === 'islands' ? island : hideout) : [h('p', { class: 'dim' }, kind === 'islands'
    ? 'No islands yet. Until you add one, Farming shows one plot beside each city and Labourers one job.' : 'No hideouts yet.')]));
  const count = () => {
    const list = shown('islands').filter((x) => x.here);
    const sum = (k) => list.reduce((n, x) => n + x[k], 0);
    total.textContent = list.length ? `${silver(sum('farm'))} farming plots and ${silver(sum('labourers'))} labourers in all.` : '';
  };
  const add = (kind, text, first) => h('button', {
    class: 'btn', type: 'button', onclick: async () => {
      if (shown(kind).length >= MOST[kind]) { toast(`${MOST[kind]} is the most you can have here`); return; }
      const id = Date.now().toString(36);
      await change(kind, (list) => [...list, { id, name: '', fee: app.state.settings.stationFee, ...first() }]);
      draw(kind);
      lists[kind].lastElementChild.scrollIntoView({ block: 'nearest' });
      lists[kind].lastElementChild.querySelector('.filters select, .filters input')?.focus();
    },
  }, text);
  const rests = h('div', { class: 'cities' }, RESTS.map((r) => h('label', {}, h('input', {
    type: 'checkbox', value: r, checked: app.state.settings.alsoCraftAt.includes(r),
    onchange: () => save({ alsoCraftAt: [...rests.querySelectorAll('input:checked')].map((x) => x.value) }, () => {}),
  }), r)));

  main.replaceChildren(h('h1', {}, PAGES.places.name),
    h('p', { class: 'intro' }, 'Add every island and hideout you use. Farming, Labourers and the crafting pages count with them. Changes are saved as you make them.'), zones,
    h('div', { class: 'mine-head' }, h('h2', {}, 'Islands'), total, add('islands', 'Add an island', () => ({ guild: false, city: cities.find((c) => app.state.settings.cities.includes(c)), level: 1, farm: 1, labourers: 0, crew: [], yield: app.state.settings.labourYield, craft: false }))), lists.islands,
    h('div', { class: 'mine-head' }, h('h2', {}, 'Hideouts'), add('hideouts', 'Add a hideout', () => ({ zone: '', power: 1, craft: true }))), lists.hideouts,
    h('div', { class: 'mine-head' }, h('h2', {}, 'Rests')), h('p', { class: 'dim' }, 'Tick one to have it compared with the cities every time you craft.'), rests);
  info = await get('/api/places').catch(() => info);
  zones.replaceChildren(...info.zones.map(([name, what]) => h('option', { value: name }, what)));
  draw('islands');
  draw('hideouts');
  count();
}

/** What an island has room for, and what it is good for. */
function islandText(x, city, on) {
  const out = [];
  if (!on.includes(x.city)) out.push(h('p', { class: 'notice' }, `${x.city} is switched off in the row of cities, so this island is left out.`));
  const houses = x.guild ? Math.max(0, Math.ceil((x.labourers - 15) / 3)) + (x.labourers ? 1 : 0) : Math.ceil(x.labourers / 3);
  const free = x.plots - x.farm - houses;
  const plots = (n) => `${n} plot${n === 1 ? '' : 's'}`;
  if (free < 0) {
    out.push(h('p', { class: 'notice' }, `This does not fit: level ${x.level} has ${plots(x.plots)}, and you need ${x.farm} for farming and ${houses} for the labourers' houses.`));
  } else {
    const used = [x.farm ? `${x.farm} for farming` : null, houses ? `${houses} for ${x.guild ? 'the guild hall and houses' : 'houses'}` : null].filter(Boolean);
    out.push(h('p', {}, `Level ${x.level} has ${plots(x.plots)}${x.guild ? ' for buildings' : ''}${used.length ? `: ${and(used)}, ${free ? `${free} left` : 'none left'}` : ''}. ${x.guild
      ? 'Farms cannot be built on a guild island. The guild hall holds up to 15 labourers from tier 5.' : 'A house holds up to 3 labourers from tier 5.'}`));
  }
  if (city) {
    if (!x.guild && city.farm.length) out.push(h('p', { class: 'dim' }, `Grows ${percent(city.farm[0].bonus)} more ${and(city.farm.map((f) => f.name.toLowerCase()))}.`));
    out.push(h('p', { class: 'dim' }, `Returns more when crafting ${and(lower(city.craft.filter((c) => !c.startsWith('meat_'))))}${city.refine.length ? `, and when refining ${and(lower(city.refine))}` : ''}.`));
  }
  return out;
}

function hideoutText(x) {
  if (!x) return [];
  return [h('p', {}, `${x.what}. Without focus you get back ${pct(x.specialRate)} of the materials for ${and(lower(x.special))}, and ${pct(x.otherRate)} for anything else you craft.`),
    h('p', { class: 'dim' }, `Refining returns ${x.resource ? `${pct(x.resourceRate)} for ${category(x.resource).toLowerCase()} and ${pct(x.refiningRate)} for the rest` : pct(x.refiningRate)}. The power level does not change that.`)];
}
