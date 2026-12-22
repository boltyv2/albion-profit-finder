// Where things can be made. A city and an island beside it have a market at hand.
// A hideout and the three Rests do not, so everything is carried there and back.
import { CITIES, RESTS } from './config.js';
import { returnRate } from './pricing.js';

const RISK = 'Getting the materials there and the finished items back crosses full-loot zones. The profit does not include the risk of losing them.';

/** The hideout from the settings, or null when its zone is not filled in. */
export function hideout({ game, s }) {
  if (!Object.hasOwn(game.hideouts, s.hideoutZone)) return null;
  const zone = game.hideouts[s.hideoutZone];
  return {
    name: 'Your hideout', phrase: 'in your hideout', market: null, bonus: zone, power: game.power[s.hideoutPower - 1], fee: s.hideoutFee, note: RISK,
  };
}

/** The places one search looks at. `pick` is a city, "hideout", "island", a Rest, or "any" for all the player uses. */
export function placesFor(p, pick = 'any') {
  const { game, s } = p;
  const wanted = (id) => pick === id || (pick === 'any' && s.alsoCraftAt.includes(id));
  const out = [];
  for (const c of p.cities) {
    const city = CITIES[c];
    if (pick === 'any' || pick === city) {
      out.push({ name: city, phrase: `in ${city}`, market: c, bonus: game.cities[city], fee: s.stationFee });
    }
    // An island keeps the specialties of its city, but not the bonus every city gives.
    if (wanted('island') && ['best', city].includes(s.islandCity)) {
      out.push({
        name: `Island by ${city}`, phrase: `on your island by ${city}`, market: c, bonus: { ...game.cities[city], refining: 0, crafting: 0 }, fee: s.islandFee,
      });
    }
  }
  for (const rest of RESTS) {
    if (wanted(rest) && game.rests[rest]) {
      out.push({ name: rest, phrase: `at ${rest}`, market: null, bonus: game.rests[rest], fee: s.stationFee, note: RISK });
    }
  }
  const mine = pick === 'any' || pick === 'hideout' ? hideout(p) : null;
  if (mine) out.push(mine);
  return out;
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

/** What the hideout in the settings gives back, for the settings page. */
export function hideoutSummary(p) {
  const at = hideout(p);
  if (!at) return null;
  const rate = (group, cat) => {
    const b = bonusAt(at, group, cat);
    return returnRate(b.base + b.specialty + b.power);
  };
  const cats = Object.keys(at.bonus.cats);
  const special = cats.filter((c) => !RAW.includes(c));
  const resource = cats.find((c) => RAW.includes(c)) || null;
  return {
    zone: p.s.hideoutZone, what: at.bonus.what, special, specialRate: rate('gear', special[0]), otherRate: rate('gear', null),
    refiningRate: rate('refining', null), resource, resourceRate: resource ? rate('refining', resource) : null,
  };
}
