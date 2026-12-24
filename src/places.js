// Where things can be made and grown. A city and an island beside it have a market at hand.
// A hideout and the three Rests do not, so everything is carried there and back.
import { CITIES, LABOURERS, mostLabourers, plotsOf, RESTS } from './config.js';
import { returnRate } from './pricing.js';

const RISK = 'Getting the materials there and the finished items back crosses full-loot zones. The profit does not include the risk of losing them.';
const HIDEOUT = 'Your hideout'; // The page has one colour for all of them.

/** Gives every place a name of its own: the player's, or one from where it is. A second one with the same name gets a number. */
function named(list, plain) {
  const taken = new Set();
  return list.map((x) => {
    const base = x.name || plain(x);
    let name = base;
    for (let k = 2; taken.has(name.toLowerCase()); k++) name = `${base} ${k}`;
    taken.add(name.toLowerCase());
    return { ...x, name };
  });
}

/** The player's islands. `here` is false while their city is switched off. */
export const islands = (s) => named(s.islands, (x) => (x.guild ? `${x.city} guild island` : `${x.city} island`))
  .map((x) => ({
    ...x, pick: `island:${x.id}`, flag: x.city, plots: plotsOf(x), most: mostLabourers(x), here: s.cities.includes(x.city),
    crew: x.crew.map((w) => ({ ...w, name: LABOURERS[w.kind] })),
  }));

/** The player's hideouts. `here` is false until their zone is one the game knows. */
export const hideouts = (game, s) => named(s.hideouts, (x) => x.zone || 'New hideout')
  .map((x) => ({ ...x, pick: `hideout:${x.id}`, flag: HIDEOUT, here: Object.hasOwn(game.hideouts, x.zone) }));

// An island keeps the specialties of its city, but not the bonus every city gives.
const islandBonus = (game, city) => ({ ...game.cities[city], refining: 0, crafting: 0 });

/** The places one search looks at. `pick` is a city, one of the player's own places, a Rest, "island" for one in any city, or "any". */
export function placesFor(p, pick = 'any') {
  const { game, s } = p;
  const wanted = (x) => pick === x.pick || (pick === 'any' && x.craft);
  const out = [];
  for (const c of p.cities) {
    const city = CITIES[c];
    if (pick === 'any' || pick === city) out.push({ name: city, flag: city, phrase: `in ${city}`, market: c, bonus: game.cities[city], fee: s.stationFee });
    if (pick === 'island') out.push({ name: `Island by ${city}`, flag: city, phrase: `on an island by ${city}`, market: c, bonus: islandBonus(game, city), fee: s.stationFee });
  }
  for (const x of islands(s)) {
    if (x.here && wanted(x)) out.push({ name: x.name, flag: x.flag, phrase: `on ${x.name}`, market: CITIES.indexOf(x.city), bonus: islandBonus(game, x.city), fee: x.fee });
  }
  for (const rest of RESTS) {
    if ((pick === rest || (pick === 'any' && s.alsoCraftAt.includes(rest))) && game.rests[rest]) {
      out.push({ name: rest, flag: rest, phrase: `at ${rest}`, market: null, bonus: game.rests[rest], fee: s.stationFee, note: RISK });
    }
  }
  for (const x of hideouts(game, s)) if (x.here && wanted(x)) out.push(hideoutSpot(game, x));
  return out;
}

const hideoutSpot = (game, x) => ({
  name: x.name, flag: x.flag, phrase: `in ${x.name}`, market: null, bonus: game.hideouts[x.zone], power: game.power[x.power - 1], fee: x.fee, note: RISK,
});

/** The labourers of an island by what they can take. The ones without a kind can stand for any. */
function crewsOf(x) {
  const rest = x.labourers - x.crew.reduce((sum, w) => sum + w.n, 0);
  return [...x.crew.map((w, k) => ({ ...w, id: `${k}` })), ...(rest > 0 ? [{ id: 'rest', n: rest, yield: x.yield }] : [])];
}

/**
 * Where to farm or keep labourers; `what` is 'farm' or 'labourers', and says how many places an island has for it.
 * A city as `pick`, or no island in the list, gives one plot or labourer beside each city.
 */
export function grounds(p, what, pick = 'any') {
  const mine = islands(p.s).filter((x) => x.here && x[what] > 0 && (pick === 'any' || pick === x.pick));
  if (mine.length || pick.includes(':')) {
    return mine.map((x) => ({
      id: x.pick, name: x.name, flag: x.flag, city: CITIES.indexOf(x.city), bonus: p.game.cities[x.city], places: x[what], crews: crewsOf(x), mine: true,
    }));
  }
  return p.cities.filter((c) => pick === 'any' || CITIES[c] === pick).map((c) => ({
    id: CITIES[c], name: CITIES[c], flag: CITIES[c], city: c, bonus: p.game.cities[CITIES[c]], places: 1, crews: [{ id: 'rest', n: 1, yield: p.s.labourYield }], mine: false,
  }));
}

/** The production bonuses a place gives. The power level of a hideout counts for crafting only. */
export function bonusAt(at, group, cat) {
  const refining = group === 'refining';
  const specialty = at.bonus.cats[cat] || 0;
  return {
    base: refining ? at.bonus.refining : at.bonus.crafting,
    specialty,
    power: at.power && !refining ? at.power.all + (specialty ? at.power.special : 0) : 0,
  };
}

const RAW = ['ore', 'wood', 'fiber', 'hide', 'rock'];

/** What one of the player's hideouts gives back, for the page where they are filled in. */
export function hideoutSummary(game, x) {
  const at = hideoutSpot(game, x);
  const rate = (group, cat) => {
    const b = bonusAt(at, group, cat);
    return returnRate(b.base + b.specialty + b.power);
  };
  const cats = Object.keys(at.bonus.cats);
  const special = cats.filter((c) => !RAW.includes(c));
  const resource = cats.find((c) => RAW.includes(c)) || null;
  return {
    what: at.bonus.what, special, specialRate: rate('gear', special[0]), otherRate: rate('gear', null),
    refiningRate: rate('refining', null), resource, resourceRate: resource ? rate('refining', resource) : null,
  };
}

/** What the islands beside a city are good for. */
export function islandSummary(game, city) {
  const { farm, cats } = game.cities[city];
  const grown = (id) => game.farm.find((f) => f.id === id);
  return {
    farm: Object.entries(farm).filter(([id]) => grown(id)).map(([id, bonus]) => ({ name: game.items[game.byId.get(grown(id).gives)].name, bonus })),
    craft: Object.keys(cats).filter((c) => !RAW.includes(c)), refine: Object.keys(cats).filter((c) => RAW.includes(c)),
  };
}
