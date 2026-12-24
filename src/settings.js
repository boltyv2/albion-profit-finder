import fs from 'node:fs/promises';
import path from 'node:path';
import { API_HOSTS, CITIES, DATA_DIR, FRESH_HOURS, LABOURERS, mostLabourers, plotsOf, RESTS } from './config.js';

const FILE = path.join(DATA_DIR, 'settings.json');

export const DEFAULTS = {
  server: 'europe',
  premium: true,
  budget: 5_000_000,
  carry: 1000,
  focusPerDay: 10_000,
  // Silver a crafting station charges per 100 nutrition.
  stationFee: 500,
  // Server-wide factor on fixed silver fees. Last published value; not in the API or the game files.
  silverFactor: 1.156,
  // { server, at } once it came from the game: for which server, and when it was last seen.
  factorRead: null,
  // Part of an item's daily sales one player can expect to take, in percent.
  marketShare: 20,
  // For someone without an island of their own in the list; every island has its own.
  labourYield: 150,
  autoRefresh: 10,
  // How many of a hundred trips through full-loot zones end with losing everything.
  risk: 0,
  // Hours a buy order on the Black Market may be old, on every page.
  bmHours: FRESH_HOURS,
  // Rough minutes, for the profit per hour: a ride between two cities, one to or from a full-loot zone, and buying, making and selling one thing.
  timeRide: 10,
  timeRisky: 15,
  timeDeal: 5,
  // Whether what came of earlier deals changes what is expected of the next.
  learn: true,
  // Items the player never wants to see again, by id.
  hidden: [],
  cities: CITIES.slice(1),
  // { id, name, guild, city, level, farm, labourers, crew, yield, fee, craft }: `farm` is how many plots are used for farming.
  // `crew` says what kinds of labourers there are: { kind, tier, n, yield }. The rest of `labourers` have no kind yet, and `yield` is theirs.
  islands: [],
  // { id, name, zone, power, fee, craft }: the zone settles the bonuses. `craft` makes "Best place" look at it.
  hideouts: [],
  // The Rests that "Best place" looks at too.
  alsoCraftAt: [],
  // { id, name, levels, points, guid, server, readAt }: `levels` are those of the Destiny Board, by spec. `points` is what was typed in per category up to version 1.3.
  // The last three are there once the specs came from the game: its own number for the character, the server, and when.
  characters: [],
  // Whose specs count: the id of one of them.
  character: '',
  // Whether to listen along with the game, and take the specs of whoever logs in.
  readGame: false,
  // What else is taken while it listens: the market pages the player opens, and the mails about their trades.
  readMarket: true,
  readTrades: true,
};

const RANGES = {
  budget: [0, 1e12], carry: [1, 100_000], focusPerDay: [0, 1_000_000], stationFee: [0, 10_000],
  silverFactor: [0.01, 10], marketShare: [1, 100], risk: [0, 100], labourYield: [50, 150], autoRefresh: [0, 1440],
  bmHours: [0.25, 72], timeRide: [1, 240], timeRisky: [1, 240], timeDeal: [1, 240],
};

/** Keeps only known settings with sane values; anything else falls back to what was there before. */
export function clean(input, before = DEFAULTS) {
  const out = { ...DEFAULTS, ...before };
  if (!input || typeof input !== 'object') return out;
  if (Object.hasOwn(API_HOSTS, input.server)) out.server = input.server;
  for (const k of ['premium', 'readGame', 'readMarket', 'readTrades', 'learn']) if (typeof input[k] === 'boolean') out[k] = input[k];
  for (const [k, [lo, hi]] of Object.entries(RANGES)) {
    const v = Number(input[k]);
    if (input[k] !== undefined && input[k] !== '' && Number.isFinite(v)) out[k] = Math.min(hi, Math.max(lo, v));
  }
  if (Array.isArray(input.islands)) out.islands = cleanList(input.islands, 30, cleanIsland);
  if (Array.isArray(input.hideouts)) out.hideouts = cleanList(input.hideouts, 15, cleanHideout);
  if (Array.isArray(input.alsoCraftAt)) out.alsoCraftAt = RESTS.filter((x) => input.alsoCraftAt.includes(x));
  if (Array.isArray(input.hidden)) out.hidden = [...new Set(input.hidden.filter((x) => typeof x === 'string' && /^[A-Z0-9_]{2,80}(@\d)?$/.test(x)))].slice(0, 1000);
  if (Array.isArray(input.cities)) {
    const picked = CITIES.slice(1).filter((c) => input.cities.includes(c));
    if (picked.length) out.cities = picked;
  }
  if (input.factorRead && Object.hasOwn(API_HOSTS, input.factorRead.server)) out.factorRead = { server: input.factorRead.server, at: whole(input.factorRead.at, 0, 1e14, 0) };
  if (Array.isArray(input.characters)) out.characters = cleanList(input.characters, 30, cleanCharacter);
  if (typeof input.character === 'string') out.character = input.character;
  if (!out.characters.some((x) => x.id === out.character)) out.character = out.characters[0]?.id || '';
  return out;
}

const whole = (v, lo, hi, fallback) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : fallback);
// Names are free text. Only what would break a line is taken out.
const nameOf = (x) => (typeof x === 'string' ? x.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 40) : '');
// There is no guild island in Brecilien.
export const islandCities = (guild) => CITIES.slice(1).filter((c) => !guild || c !== 'Brecilien');

function cleanList(list, most, one) {
  const seen = new Set();
  return list.map((x) => (x && typeof x === 'object' && /^[a-z0-9]{1,12}$/.test(x.id) ? one(x) : null))
    .filter((x) => x && !seen.has(x.id) && seen.add(x.id)).slice(0, most);
}

function cleanIsland(x) {
  const guild = x.guild === true;
  const out = {
    id: x.id, name: nameOf(x.name), guild, city: islandCities(guild).includes(x.city) ? x.city : islandCities(guild)[0], level: whole(x.level, 1, 6, 1),
  };
  const crew = cleanCrew(x.crew, mostLabourers(out));
  return {
    ...out, farm: guild ? 0 : whole(x.farm, 0, plotsOf(out), 0),
    labourers: Math.max(whole(x.labourers, 0, mostLabourers(out), 0), crew.reduce((sum, w) => sum + w.n, 0)), crew,
    yield: whole(x.yield, 50, 150, 150), fee: whole(x.fee, 0, 10_000, 500), craft: x.craft === true,
  };
}

/** No more of them than the island has room for. */
function cleanCrew(list, room) {
  const out = [];
  for (const x of Array.isArray(list) ? list.slice(0, 40) : []) {
    const n = x && Object.hasOwn(LABOURERS, x.kind) ? whole(x.n, 0, room, 0) : 0;
    if (n) out.push({ kind: x.kind, tier: whole(x.tier, 2, 8, 2), n, yield: whole(x.yield, 50, 150, 150) });
    room -= n;
  }
  return out;
}

/** Whether there is such a zone is up to the game files; a hideout in an unknown one simply does not count. */
function cleanHideout(x) {
  return {
    id: x.id, name: nameOf(x.name), zone: typeof x.zone === 'string' && /^[A-Za-z' -]{0,60}$/.test(x.zone) ? x.zone.trim() : '',
    power: whole(x.power, 1, 9, 1), fee: whole(x.fee, 0, 10_000, 500), craft: x.craft !== false,
  };
}

const numbers = (x, key, most) => Object.fromEntries(Object.entries(x && typeof x === 'object' ? x : {})
  .map(([k, v]) => [k, whole(v, 0, most, 0)]).filter(([k, v]) => key.test(k) && v > 0).slice(0, 1000));

function cleanCharacter(x) {
  const out = { id: x.id, name: nameOf(x.name), levels: numbers(x.levels, /^[A-Z][A-Z0-9_]{2,50}$/, 100), points: numbers(x.points, /^[a-z_]{2,30}$/, 100_000) };
  if (typeof x.guid !== 'string' || !/^[0-9a-f]{32}$/.test(x.guid)) return out;
  return { ...out, guid: x.guid, server: Object.hasOwn(API_HOSTS, x.server) ? x.server : '', readAt: whole(x.readAt, 0, 1e14, 0) };
}

/**
 * Gives the specs the game sent to the character they belong to: the one that was read before, or else one with that name,
 * or else a new one. The only character counts as the one when it has no name and no levels yet.
 */
export function takeSpecs(s, { guid, name, server, levels }, at = Date.now()) {
  const list = s.characters;
  const same = (x) => x.name.toLowerCase() === name.toLowerCase();
  const blank = (x) => list.length === 1 && !x.name && !Object.keys(x.levels).length;
  const old = list.find((x) => x.guid === guid) || list.find((x) => !x.guid && same(x)) || list.find((x) => !x.guid && blank(x));
  const read = { levels, points: {}, guid, server, readAt: at };
  if (old) return { characters: list.map((x) => (x === old ? { ...x, name: x.name || name, ...read } : x)) };
  const id = [guid.slice(0, 12), guid.slice(12, 24), guid.slice(20)].find((x) => !list.some((y) => y.id === x));
  return { characters: [...list, { id, name, ...read }] };
}

/** The character whose specs count. */
export const characterOf = (s) => s.characters.find((x) => x.id === s.character) || s.characters[0] || null;

/** Up to version 1.3 there was one hideout, one island and one set of specs. They become the first of each list. */
export function migrate(old) {
  if (!old || typeof old !== 'object') return old;
  const out = { ...old };
  if (!Array.isArray(old.hideouts) && old.hideoutZone) {
    out.hideouts = [{ id: 'first', name: '', zone: old.hideoutZone, power: old.hideoutPower, fee: old.hideoutFee, craft: true }];
  }
  if (!Array.isArray(old.islands) && CITIES.slice(1).includes(old.islandCity)) {
    // One plot, as it was counted before. How big the island is was never asked.
    out.islands = [{
      id: 'first', name: '', guild: false, city: old.islandCity, level: 1, farm: 1, labourers: 0, yield: old.labourYield, fee: old.islandFee,
      craft: Array.isArray(old.alsoCraftAt) && old.alsoCraftAt.includes('island'),
    }];
  }
  if (!Array.isArray(old.characters) && old.specs && Object.keys(old.specs).length) out.characters = [{ id: 'first', name: '', levels: {}, points: old.specs }];
  return out;
}

export async function load() {
  try {
    return clean(migrate(JSON.parse(await fs.readFile(FILE, 'utf8'))));
  } catch {
    return { ...DEFAULTS };
  }
}

let saving = Promise.resolve();
/** One at a time, and each in full before it takes the place of the old file: what the game sends can come in twice at once. */
export function save(settings, file = FILE) {
  const text = JSON.stringify(settings, null, 2);
  saving = saving.catch(() => {}).then(async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(`${file}.tmp`, text);
    await fs.rename(`${file}.tmp`, file);
  });
  return saving;
}
