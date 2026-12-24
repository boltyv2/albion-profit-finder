// What the player wants to hear about: an item that gets cheap or dear enough, or a page that finds something good enough.
import path from 'node:path';
import { API_HOSTS, CITIES, DATA_DIR } from './config.js';
import { VIEWS } from './finders/index.js';
import { JsonFile } from './jsonfile.js';
import { Pricing } from './pricing.js';

const MOST = 50;
const PAGES = 8; // Pages to watch. Each is a whole search with the order books.
const QUIET = 6 * 3_600_000; // The same thing is not told again within this time.
const FRESH = 3; // Hours a price may be old. An alert about yesterday's price is no use.
const NEWS = 30;

/** An alert in a known shape, or null when something about it is off. */
export function cleanAlert(x, known = () => true) {
  if (!x || typeof x !== 'object' || !/^[a-z0-9]{1,12}$/.test(x.id)) return null;
  const amount = Math.round(Number(x.amount));
  if (!(amount >= 1 && amount <= 1e12)) return null;
  const base = { id: x.id, server: Object.hasOwn(API_HOSTS, x.server) ? x.server : 'europe', on: x.on !== false, amount };
  if (x.kind === 'price') {
    const q = Number(x.q) || 1;
    if (typeof x.item !== 'string' || !known(x.item) || ![1, 2, 3, 4, 5].includes(q) || !['below', 'above'].includes(x.when)) return null;
    return { ...base, kind: 'price', item: x.item, q, when: x.when, city: CITIES.includes(x.city) ? x.city : '' };
  }
  if (x.kind !== 'page' || !Object.hasOwn(VIEWS, x.view) || typeof x.query !== 'string' || x.query.length > 600) return null;
  return { ...base, kind: 'page', view: x.view, query: x.query };
}

export class Alerts {
  constructor(file = path.join(DATA_DIR, 'alerts.json')) {
    this.file = new JsonFile(file);
    this.list = [];
    this.told = new Map(); // What was told, and when: by alert and by what it was about.
    this.news = []; // The latest messages, newest first.
    this.count = 0;
  }

  async load(known) {
    const data = await this.file.load();
    this.list = (Array.isArray(data?.alerts) ? data.alerts : []).map((x) => cleanAlert(x, known)).filter(Boolean).slice(0, MOST);
  }

  /** Puts the whole list in place of the old one. When something in it is not understood, everything stays as it was. */
  async set(list, known) {
    if (!Array.isArray(list)) return false;
    const good = list.map((x) => cleanAlert(x, known)).filter(Boolean);
    if (good.length !== list.length) return false;
    const seen = new Set();
    this.list = good.filter((x) => !seen.has(x.id) && seen.add(x.id)).slice(0, MOST);
    for (const key of this.told.keys()) if (!seen.has(key.split(' ')[0])) this.told.delete(key);
    await this.file.save({ alerts: this.list });
    return true;
  }

  tell(alert, about, message, now) {
    const key = `${alert.id} ${about}`;
    if (now - (this.told.get(key) || -Infinity) < QUIET) return;
    this.told.set(key, now);
    this.news.unshift({ n: ++this.count, at: now, alert: alert.id, ...message });
    this.news.length = Math.min(this.news.length, NEWS);
  }

  /** Looks at the prices. Quick, so it runs whenever any of them changed. */
  checkPrices(game, market, settings, now = Date.now()) {
    const mine = this.list.filter((x) => x.on && x.kind === 'price' && x.server === settings.server);
    if (!mine.length) return;
    const p = new Pricing(game, market, settings, { maxAgeHours: FRESH, now });
    for (const a of mine) {
      const i = game.byId.get(a.item);
      if (i === undefined) continue;
      const it = game.items[i];
      const cities = a.city ? [CITIES.indexOf(a.city)] : a.when === 'above' && game.gear[i] ? [0, ...p.cities] : p.cities;
      // Cheap enough to buy, or dear enough to sell to someone who is asking for it.
      const hits = cities.map((c) => (a.when === 'below' ? p.buy(i, c, 'now', a.q) : p.sellNow(i, c, a.q)))
        .filter((x) => x && x.side !== 'npc' && (a.when === 'below' ? x.price <= a.amount : x.price >= a.amount));
      const best = hits.sort((x, y) => (a.when === 'below' ? x.price - y.price : y.price - x.price))[0];
      if (!best) { for (const key of this.told.keys()) if (key.startsWith(`${a.id} `)) this.told.delete(key); continue; } // Over again: the next time is news.
      const silver = Math.round(best.price).toLocaleString('en-US');
      const age = p.age(best.at);
      const seen = age < 15 ? '' : age < 90 ? ` Seen ${age} minutes ago.` : ` Seen ${Math.round(age / 60)} hours ago.`;
      this.tell(a, best.city, {
        title: `${it.name} ${it.tier}.${it.ench}`, icon: it.id, q: a.q, link: `prices/${encodeURIComponent(it.id)}`,
        text: (a.when === 'below' ? `For sale in ${CITIES[best.city]} for ${silver}.` : `Someone in ${CITIES[best.city]} pays ${silver}.`) + seen,
      }, now);
    }
  }

  /** Looks at the pages. `find(view, query)` gives checked results, so this only runs after new prices were fetched. */
  async checkPages(find, server, now = Date.now()) {
    for (const a of this.list.filter((x) => x.on && x.kind === 'page' && x.server === server).slice(0, PAGES)) {
      const { rows } = await find(a.view, { ...Object.fromEntries(new URLSearchParams(a.query)), sort: 'total', limit: '5' });
      for (const r of rows.filter((x) => x.checked !== false && x.fresh !== false && !x.unchecked && x.total >= a.amount).slice(0, 2)) {
        this.tell(a, r.key, {
          title: `${r.name} ${r.tier}.${r.ench}: ${r.total.toLocaleString('en-US')} silver`, icon: r.id, q: r.q, link: a.view,
          text: `${r.from || ''}${r.to && r.to !== r.from ? `${r.from ? ' to ' : 'Sell in '}${r.to}` : ''}${r.units > 1 ? `, ${r.units.toLocaleString('en-US')} at ${Math.round(r.profit).toLocaleString('en-US')} each` : ''}.`,
        }, now);
      }
    }
  }
}
