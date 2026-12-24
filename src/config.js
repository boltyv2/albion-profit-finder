import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
export const PORT = Number(process.env.PORT) || 8310;

/** The version in package.json. A release on GitHub has to carry the same number for the update message to work. */
export const { version: VERSION } = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
// Sent with every outside request. Deliberately generic: no names, no contact details.
export const USER_AGENT = `albion-profit-finder/${VERSION}`;

export const API_HOSTS = {
  europe: 'https://europe.albion-online-data.com',
  americas: 'https://west.albion-online-data.com',
  asia: 'https://east.albion-online-data.com',
};

// The order is the index used in the price tables. The Black Market is always 0.
export const CITIES = [
  'Black Market', 'Brecilien', 'Bridgewatch', 'Caerleon',
  'Fort Sterling', 'Lymhurst', 'Martlock', 'Thetford',
];
export const BLACK_MARKET = 0;
export const cityIndex = (name) => CITIES.indexOf(name);
export const CAERLEON = cityIndex('Caerleon');

// Cluster ids the game files use for each city.
export const CLUSTER_CITY = {
  '0000': 'Thetford', 1000: 'Lymhurst', 2000: 'Bridgewatch', 3004: 'Martlock',
  4000: 'Fort Sterling', 3003: 'Caerleon', 5000: 'Brecilien',
};
export const CLUSTER_REST = { 4300: "Arthur's Rest", 1012: "Merlyn's Rest", '0008': "Morgana's Rest" };
// The marketplace of a city is a place of its own. The one in the middle of Caerleon is the Black Market.
export const CLUSTER_MARKET = {
  '0007': 'Thetford', 1002: 'Lymhurst', 2004: 'Bridgewatch', 3008: 'Martlock', 4002: 'Fort Sterling', 5003: 'Brecilien',
  3005: 'Caerleon', '3013-Auction2': 'Caerleon', 3003: 'Black Market',
};
// Plots by level, from the game's own upgrade texts. An island of your own has multipurpose plots, which take farms too.
// A guild island only has building plots, and a farm cannot stand on those. The small plots are not counted.
const PLOTS = { own: [1, 3, 6, 9, 12, 16], guild: [4, 7, 10, 13, 16, 20] };
export const plotsOf = (island) => (island.guild ? PLOTS.guild : PLOTS.own)[island.level - 1];
/** The most labourers there is room for: three in a house on every plot, and fifteen in the guild hall. */
export const mostLabourers = (island) => (island.guild ? 15 + 3 * (plotsOf(island) - 1) : 3 * plotsOf(island));

/** The kinds of labourers, by what the game files call their journals. */
export const LABOURERS = {
  WOOD: 'Lumberjack', STONE: 'Stonecutter', ORE: 'Prospector', FIBER: 'Cropper', HIDE: 'Gamekeeper', FISHING: 'Fisherman',
  WARRIOR: 'Blacksmith', HUNTER: 'Fletcher', MAGE: 'Imbuer', TOOLMAKER: 'Tinker', MERCENARY: 'Mercenary',
};

/** Hours a price stays fresh. Older ones can still be right, but have to be looked at in the game first. */
export const FRESH_HOURS = 3;
/** A material that costs less than this part of the profit changes little when its price does, so how old that price is does not count. */
export const MINOR = 0.05;
/** What a deal with older prices counts for when it is held against one with fresh prices. */
export const OLD_COUNTS = 0.5;

export const RESTS = ["Arthur's Rest", "Merlyn's Rest", "Morgana's Rest"];
