import fs from 'node:fs/promises';
import path from 'node:path';
import { API_HOSTS, CITIES, DATA_DIR, RESTS } from './config.js';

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
  // Part of an item's daily sales one player can expect to take, in percent.
  marketShare: 20,
  labourYield: 150,
  autoRefresh: 10,
  cities: CITIES.slice(1),
  islandCity: 'best',
  // The zone the guild hideout stands in, and its power level from 1 to 9. No zone: no hideout.
  hideoutZone: '',
  hideoutPower: 1,
  hideoutFee: 500,
  islandFee: 500,
  // Places outside the cities that "Best place" looks at too.
  alsoCraftAt: [],
  // Focus cost efficiency points per crafting category, from the Destiny Board.
  specs: {},
};

const RANGES = {
  budget: [0, 1e12], carry: [1, 100_000], focusPerDay: [0, 1_000_000], stationFee: [0, 10_000],
  hideoutPower: [1, 9], hideoutFee: [0, 10_000], islandFee: [0, 10_000],
  silverFactor: [0.01, 10], marketShare: [1, 100], labourYield: [50, 150], autoRefresh: [0, 1440],
};

/** Keeps only known settings with sane values; anything else falls back to what was there before. */
export function clean(input, before = DEFAULTS) {
  const out = { ...DEFAULTS, ...before };
  if (!input || typeof input !== 'object') return out;
  if (Object.hasOwn(API_HOSTS, input.server)) out.server = input.server;
  if (typeof input.premium === 'boolean') out.premium = input.premium;
  for (const [k, [lo, hi]] of Object.entries(RANGES)) {
    const v = Number(input[k]);
    if (input[k] !== undefined && input[k] !== '' && Number.isFinite(v)) out[k] = Math.min(hi, Math.max(lo, v));
  }
  out.hideoutPower = Math.round(out.hideoutPower);
  // Whether there is such a zone is up to the game files; an unknown one simply counts as no hideout.
  if (typeof input.hideoutZone === 'string' && /^[A-Za-z' -]{0,60}$/.test(input.hideoutZone)) out.hideoutZone = input.hideoutZone.trim();
  if (Array.isArray(input.alsoCraftAt)) out.alsoCraftAt = ['island', ...RESTS].filter((x) => input.alsoCraftAt.includes(x));
  if (Array.isArray(input.cities)) {
    const picked = CITIES.slice(1).filter((c) => input.cities.includes(c));
    if (picked.length) out.cities = picked;
  }
  if (input.islandCity === 'best' || CITIES.slice(1).includes(input.islandCity)) out.islandCity = input.islandCity;
  if (input.specs && typeof input.specs === 'object') {
    out.specs = {};
    for (const [k, v] of Object.entries(input.specs)) {
      const n = Number(v);
      if (/^[a-z_]{2,30}$/.test(k) && Number.isFinite(n) && n > 0) out.specs[k] = Math.min(100_000, Math.round(n));
    }
  }
  return out;
}

export async function load() {
  try {
    return clean(JSON.parse(await fs.readFile(FILE, 'utf8')));
  } catch {
    return { ...DEFAULTS };
  }
}

export async function save(settings) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(settings, null, 2));
}
