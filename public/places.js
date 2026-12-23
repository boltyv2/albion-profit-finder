// The player's islands and hideouts: as many as they have, each with its own level, plots, labourers and fee.
import { flag, get, h, percent, seg, silver, toast } from './dom.js';
import { category, PAGES, RESTS } from './views.js';

const ISLAND_LEVELS = [1, 2, 3, 4, 5, 6];
const HIDEOUT_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const MOST = { islands: 30, hideouts: 15 };
const and = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] || '');
const lower = (cats) => cats.map((c) => category(c).toLowerCase());
const pct = (x) => `${Number((x * 100).toFixed(1))}%`;

export async function placesPage(main, app, save) {
  let info = { zones: [], gives: {}, cities: {}, guildCities: [] };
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
  const update = (kind, id, patch) => change(kind, (list) => list.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const field = (label, control, after) => h('label', {}, label, h('span', { class: 'with' }, control, after || null));
  const choice = (options, value, onpick) => h('select', { class: 'field', onchange: (e) => onpick(e.target.value) },
    options.map((o) => h('option', { value: o, selected: String(o) === String(value) }, String(o))));

  /** The parts every place has: its name, a way to remove it, and the fee. `sync` shows what was really saved. */
  function block(kind, id, fields, about, sync) {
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
        h('label', {}, h('span', { class: 'check' }, craft, 'Compare when crafting'))), text);
    show();
    return el;
  }

  function island(x) {
    const farmMost = h('small', {});
    const labourMost = h('small', {});
    let farm;
    let menus; // City and level are made again when a change limits them.
    return block('islands', x.id, ({ set, raw, mine, number }) => {
      // When every plot was a farm, a new level fills up as well.
      const resize = (patch) => set({ ...patch, ...(!raw().guild && raw().farm === mine().plots ? { farm: 99 } : {}) });
      const city = h('span', {});
      const level = h('span', {});
      farm = number('farm', 'Farming plots', farmMost);
      menus = () => {
        city.replaceChildren(choice(raw().guild ? info.guildCities : cities, raw().city, (v) => set({ city: v })));
        level.replaceChildren(choice(ISLAND_LEVELS, raw().level, (v) => resize({ level: Number(v) })));
      };
      return [
        h('fieldset', {}, h('legend', {}, 'Whose'), seg([[false, 'My own'], [true, 'Guild']], raw().guild, (v) => set({ guild: v, farm: v ? 0 : 99 }), 'Whose island')),
        field('City', city), field('Level', level), farm, number('labourers', 'Labourers', labourMost), number('yield', 'Labourer yield, %'),
      ];
    }, (m) => islandText(m, info.cities[m.city], app.state.settings.cities), (m, r) => {
      menus();
      farm.hidden = r.guild;
      farmMost.textContent = `of ${m.plots}`;
      labourMost.textContent = `of ${m.most}`;
    });
  }

  const known = () => new Map(info.zones.map(([name]) => [name.toLowerCase(), name]));
  function hideout(x) {
    let zone;
    return block('hideouts', x.id, ({ set, raw }) => {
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
    }, (m) => (m.here ? hideoutText(info.gives[m.id]) : [h('p', {}, 'Pick the zone it is in. The biome, the quality and the bonuses follow from that.')]), (m, r) => { zone.value = r.zone; });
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
    h('div', { class: 'mine-head' }, h('h2', {}, 'Islands'), total, add('islands', 'Add an island', () => ({ guild: false, city: cities.find((c) => app.state.settings.cities.includes(c)), level: 1, farm: 1, labourers: 0, yield: app.state.settings.labourYield, craft: false }))), lists.islands,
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
