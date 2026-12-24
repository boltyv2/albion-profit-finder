// What the way from one place to another means for a result: which stops it takes, how long that is,
// and how many trips can go wrong before it no longer pays.
import { BLACK_MARKET, CAERLEON } from './config.js';

/** The Black Market stands in Caerleon, so it is no trip away from there. A place without a market goes by its name. */
export const site = (x) => (x === BLACK_MARKET ? CAERLEON : x);
/** Whether the way there and back goes through full-loot zones: Caerleon, hideouts and the Rests. */
export const lawless = (x) => typeof x === 'string' || site(x) === CAERLEON;
const risky = (a, b) => a !== b && (lawless(a) || lawless(b));

/** Where a result takes you, in order: where things are bought, where they are made or grown, where they are sold. */
export function pathOf(row) {
  const home = row.from >= 0 ? site(row.from) : row.where;
  if (home === undefined) return row.to >= 0 ? [site(row.to)] : [];
  const hauls = (row.hauls || []).map((x) => ({ from: site(x.from), to: site(x.to) })).filter((x) => x.from !== x.to);
  const sources = hauls.filter((x) => x.to === home).map((x) => x.from);
  const ends = hauls.filter((x) => x.from === home).map((x) => x.to);
  return [...new Set([...sources, home, ...ends])];
}

/** What one unit weighs on each stretch of that path. */
export function loadsOf(row, path = pathOf(row)) {
  const home = row.from >= 0 ? site(row.from) : row.where;
  const at = path.indexOf(home);
  return path.slice(1).map((_, k) => (row.hauls || []).reduce((sum, x) => {
    const [a, b] = [path.indexOf(site(x.from)), path.indexOf(site(x.to))];
    return a <= k && k < b && (k < at ? b === at : a === at) ? sum + x.kg : sum;
  }, 0));
}

/** Minutes for one ride, by the times the player filled in. */
export const rideTime = (s, a, b) => (risky(a, b) ? s.timeRisky : s.timeRide);
export const roadTime = (s, path) => path.slice(1).reduce((sum, x, k) => sum + rideTime(s, path[k], x), 0);

// Gathering takes as long as it takes, melding ends in many cities, and an island is a round of its own.
const UNTIMED = (row) => row.ground || row.load !== undefined || !(row.to >= 0);
/** Minutes for one result, or nothing when there is no telling. */
export const minutesOf = (s, row) => (UNTIMED(row) ? undefined : s.timeDeal + roadTime(s, pathOf(row)));

/**
 * The part of the trips that may end with losing everything before a result stops paying, or nothing when no full-loot
 * zone is crossed. What is paid stays paid, and what is sold only counts when it arrives, on each risky stretch again.
 */
export function canLose(row) {
  const path = pathOf(row);
  const home = path.indexOf(row.from >= 0 ? site(row.from) : row.where);
  const legs = [path.slice(0, home).some((x) => risky(x, path[home])), path.slice(home + 1).some((x) => risky(path[home], x))].filter(Boolean).length;
  if (!legs || !(row.cost > 0) || !(row.profit > 0)) return undefined;
  const whole = row.net / (row.plan?.sale.safe ?? 1);
  return Math.max(0, 1 - (row.cost / whole) ** (1 / legs));
}
