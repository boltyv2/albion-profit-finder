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

// Cluster ids the game files use for each city.
export const CLUSTER_CITY = {
  '0000': 'Thetford', 1000: 'Lymhurst', 2000: 'Bridgewatch', 3004: 'Martlock',
  4000: 'Fort Sterling', 3003: 'Caerleon', 5000: 'Brecilien',
};
export const CLUSTER_REST = { 4300: "Arthur's Rest", 1012: "Merlyn's Rest", '0008': "Morgana's Rest" };
export const RESTS = ["Arthur's Rest", "Merlyn's Rest", "Morgana's Rest"];
