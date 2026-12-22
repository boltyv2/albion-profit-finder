// Holds the running state: game data, prices, settings, and the clock that keeps them fresh.
import * as gamedata from './gamedata.js';
import { apiGet, busyFor, LATER, SOON } from './api.js';
import { CITIES, VERSION } from './config.js';
import { Books } from './depth.js';
import { run, VIEWS } from './finders/index.js';
import { Market } from './market.js';
import { OwnPrices, withOwn } from './own.js';
import { hideoutSummary } from './places.js';
import { indexGame, Pricing, salesTax } from './pricing.js';
import * as store from './settings.js';
import { findUpdate, short } from './updates.js';

const HOUR = 3_600_000;
const HISTORY_EVERY = 6 * HOUR;
const GAME_CHECK_EVERY = 7 * 24 * HOUR;
const UPDATE_CHECK_EVERY = 6 * HOUR;
// How long a page waits for the order books before it shows what it has.
const PATIENCE = 6000;
const PATIENCE_OVERVIEW = 12_000;

// What the overview shows, in reading order.
const OVERVIEW = [
  ['flips', {}], ['trade', { route: 'travel' }], ['enchant', { sellWhere: 'nobm' }], ['craft', {}], ['refine', {}], ['food', {}],
  ['transmute', {}], ['meld', {}], ['farm', {}], ['labour', {}],
];

export class Service {
  constructor() {
    this.game = null;
    this.market = null;
    this.settings = store.DEFAULTS;
    this.books = new Books();
    this.own = new OwnPrices();
    this.step = { what: 'Starting', done: 0, total: 0 };
    this.error = null;
    this.cache = new Map();
    this.busy = null;
    this.update = null; // A newer version of the program, when there is one.
  }

  async start() {
    this.checkUpdate();
    setInterval(() => this.checkUpdate(), UPDATE_CHECK_EVERY).unref();
    this.settings = await store.load();
    await this.own.load();
    try {
      let game = await gamedata.load();
      if (!game) game = await this.buildGame();
      this.game = indexGame(game);
    } catch (err) {
      this.step = null;
      this.error = `Could not get the game files: ${err.message}`;
      return;
    }
    await this.openMarket();
    setInterval(() => this.tick(), 20_000).unref();
    this.tick();
    if (Date.now() - Date.parse(this.game.version.builtAt) > GAME_CHECK_EVERY) this.checkGame();
  }

  buildGame() {
    return gamedata.build((done, total) => { this.step = { what: 'Downloading game files', done, total }; });
  }

  async checkUpdate() {
    try {
      this.update = await findUpdate();
    } catch { /* No connection, or GitHub is busy: the next round tries again. */ }
  }

  /** A new game patch changes recipes and items, so rebuild when the dump has moved on. */
  async checkGame() {
    try {
      const v = await gamedata.latestVersion();
      if (v.sha === this.game.version.sha) return;
      const game = indexGame(await gamedata.build());
      this.game = game;
      await this.openMarket();
      this.tick();
    } catch { /* The files already here still work. */ }
  }

  async openMarket() {
    const market = new Market(this.game.items.map((i) => i.id), this.settings.server);
    await market.restore();
    if (market.server !== this.settings.server) return; // Another server was picked meanwhile.
    this.market = market;
    this.cache.clear();
    this.step = null;
  }

  tick() {
    const every = this.settings.autoRefresh * 60_000;
    if (this.market.pricesAt === 0 || (every && Date.now() - this.market.pricesAt > every)) this.refresh();
    else if (Date.now() - this.market.historyAt > HISTORY_EVERY) this.refresh({ prices: false });
  }

  /** Loads prices first, so the page has something to show, then sales history when it is due. */
  refresh({ prices = true } = {}) {
    const { market } = this;
    if (!market || this.busy === market) return;
    this.busy = market;
    (async () => {
      try {
        if (prices) {
          await market.loadExtras();
          await market.loadPrices();
          this.cache.clear();
          await market.save();
        }
        if (Date.now() - market.historyAt > HISTORY_EVERY) {
          await market.loadHistory();
          this.cache.clear();
          await market.save();
        }
        this.error = market.error;
      } catch (err) {
        this.error = err.message;
        market.pricesAt ||= 1; // Wait for the next round instead of asking again at once.
      } finally {
        market.progress = null;
        if (this.busy === market) this.busy = null;
      }
    })();
  }

  async setSettings(input) {
    const before = this.settings;
    this.settings = store.clean(input, before);
    await store.save(this.settings);
    this.cache.clear();
    if (this.settings.server !== before.server && this.game) {
      await this.openMarket();
      this.tick();
    }
    return this.settings;
  }

  /** Everything a search needs, with the player's own prices on top of the market's. */
  context(until) {
    return { until, game: this.game, market: withOwn(this.market, this.own.list(this.settings.server)), settings: this.settings, books: this.books };
  }

  async setPrices(prices) {
    const known = (Array.isArray(prices) ? prices : []).filter((x) => this.game.byId.has(x?.id));
    const done = await this.own.set(this.settings.server, known);
    this.cache.clear();
    return done;
  }

  async clearPrices() {
    await this.own.clear(this.settings.server);
    this.cache.clear();
  }

  /** The player's own prices, newest first, next to what the market says. */
  ownPrices() {
    const p = new Pricing(this.game, this.market, this.settings, { maxAgeHours: 1e6 });
    return this.own.list(this.settings.server).filter((x) => this.game.byId.has(x.id)).sort((a, b) => b.at - a.at).map((x) => {
      const i = this.game.byId.get(x.id);
      const it = this.game.items[i];
      const c = CITIES.indexOf(x.city);
      const s = this.market.slot(i, Math.max(0, c), x.q);
      const order = x.side === 'place' ? p.buy(i, c, 'order', x.q) : null;
      const market = {
        ask: () => this.market.ask[s], bid: () => this.market.bid[s], avg: () => this.market.avg[s], list: () => p.sellOrder(i, c, x.q)?.price,
        place: () => (order?.how === 'order' ? order.price : 0), npc: () => Math.round((this.game.npc[x.id] || 0) * this.settings.silverFactor),
      }[x.side]();
      return { ...x, name: it.name, tier: it.tier, ench: it.ench, graded: it.q > 1, own: [x.side], market: Math.round(market || 0) };
    });
  }

  state() {
    const { market: m, game } = this;
    const now = Date.now();
    return {
      ready: !!(game && m && m.pricesAt > 1),
      progress: this.step || m?.progress || null,
      error: this.error,
      now,
      pricesAt: m?.pricesAt > 1 ? m.pricesAt : 0,
      historyAt: m?.historyAt || 0,
      gold: m?.gold || null,
      bonuses: (m?.festivities || []).filter((f) => f.start <= now && now < f.end && game.daily[f.name])
        .map((f) => ({ ...game.daily[f.name], end: f.end })),
      game: game ? { date: game.version.date, items: game.items.length, recipes: game.recipes.length } : null,
      settings: this.settings,
      own: game ? this.own.list(this.settings.server).length : 0,
      taxes: game ? { sale: salesTax(game.constants, this.settings), setup: game.constants.setupFee } : null,
      cities: CITIES,
      waiting: busyFor(LATER),
      version: short(VERSION),
      update: this.update,
    };
  }

  async cached(key, make) {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < 60_000) return hit.value;
    const value = await make();
    if (value.pending) return value; // Not finished, so worth asking again.
    if (this.cache.size > 60) this.cache.clear();
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  /** When to stop waiting for the order books. There is no point in waiting when the price service will not answer in time. */
  deadline(wait, patience) {
    return Date.now() + (wait === '0' || busyFor(SOON) * 1000 > patience ? 0 : patience);
  }

  /** `wait=0` is the page looking whether the order books have come in: it gets an answer at once. */
  find(view, { wait, ...query }) {
    const until = this.deadline(wait, PATIENCE);
    return this.cached(`${view}?${JSON.stringify(query)}`, async () => ({ ...await run(view, query, this.context(until)), wait: busyFor(SOON) }));
  }

  async overview({ wait } = {}) {
    const until = this.deadline(wait, PATIENCE_OVERVIEW);
    return this.cached('overview', async () => {
      const out = [];
      const context = this.context(until);
      for (const [view, query] of OVERVIEW) {
        const r = await run(view, { ...query, limit: '3' }, context);
        out.push({ view, query, found: r.found, pending: r.pending, rows: r.rows });
        await new Promise(setImmediate); // Let other requests in between the searches.
      }
      return { sections: out, pending: out.reduce((n, s) => n + s.pending, 0), wait: busyFor(SOON) };
    });
  }

  search(text) {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
    if (!words.length) return [];
    // "8.1" finds tier 8 enchantment 1, so every word can be a name part or a level.
    const hits = [];
    for (const it of this.game.items) {
      const hay = `${it.name} ${it.tier}.${it.ench} t${it.tier}`.toLowerCase();
      if (words.every((w) => hay.includes(w))) hits.push(it);
      if (hits.length >= 400) break;
    }
    return hits.sort((a, b) => a.name.length - b.name.length || a.tier - b.tier || a.ench - b.ench).slice(0, 40)
      .map((it) => ({ id: it.id, name: it.name, tier: it.tier, ench: it.ench }));
  }

  item(id) {
    const i = this.game.byId.get(id);
    if (i === undefined) return null;
    const it = this.game.items[i];
    const { market: m } = this.context();
    const p = new Pricing(this.game, m, this.settings, { maxAgeHours: 1e6 });
    const cells = [];
    CITIES.forEach((city, c) => {
      if (!c && !this.game.gear[i]) return; // The Black Market only takes equipment.
      for (let q = 1; q <= Math.max(1, it.q); q++) {
        const s = m.slot(i, c, q);
        cells.push({
          city, q, ask: m.ask[s], askAge: m.ask[s] ? p.age(m.askAt[s]) : null, bid: m.bid[s], bidAge: m.bid[s] ? p.age(m.bidAt[s]) : null,
          avg: Math.round(m.avg[s]), vol: Math.round(m.vol[s] * 10) / 10, own: ['ask', 'bid', 'avg'].filter((k) => p.mine(k, s) !== undefined),
        });
      }
    });
    return {
      id, name: it.name, tier: it.tier, ench: it.ench, weight: it.w, maxQ: Math.max(1, it.q), cells, gear: this.game.gear[i],
      npc: this.game.npc[id] ? p.mine('npc', m.slot(i, 0, 1)) || Math.round(this.game.npc[id] * this.settings.silverFactor) : null,
      npcOwn: p.mine('npc', m.slot(i, 0, 1)) !== undefined,
      siblings: [0, 1, 2, 3, 4].map((e) => siblingId(id, e)).filter((x) => this.game.byId.has(x)),
    };
  }

  history(id, q) {
    return this.cached(`history ${id} ${q}`, async () => {
      const from = new Date(Date.now() - 30 * 24 * HOUR).toISOString().slice(0, 10);
      const rows = await apiGet(this.settings.server, `history/${encodeURI(id)}?time-scale=24&date=${from}&qualities=${q}`, { tries: 2, kind: SOON });
      return rows.filter((r) => CITIES.includes(r.location)).map((r) => ({
        city: r.location, days: r.data.map((d) => ({ day: d.timestamp.slice(0, 10), price: d.avg_price, sold: d.item_count })),
      }));
    });
  }

  /** The items with the most silver changing hands, across every city the player uses. */
  traded() {
    return this.cached('traded', async () => {
      const p = new Pricing(this.game, this.market, this.settings);
      const { market: m } = this;
      const rows = this.game.items.map((it, i) => {
        let sold = 0;
        let silver = 0;
        for (const c of [0, ...p.cities]) {
          for (let q = 1; q <= it.q; q++) {
            const s = m.slot(i, c, q);
            sold += m.vol[s];
            silver += m.vol[s] * m.avg[s];
          }
        }
        return { id: it.id, name: it.name, tier: it.tier, ench: it.ench, sold: Math.round(sold), silver: Math.round(silver), price: sold ? Math.round(silver / sold) : 0 };
      });
      return rows.sort((a, b) => b.silver - a.silver).slice(0, 100);
    });
  }

  /** Every zone a hideout can stand in, and what the player's own one gives. */
  hideouts() {
    return {
      zones: Object.entries(this.game.hideouts).map(([name, z]) => [name, z.what]).sort((a, b) => a[0].localeCompare(b[0])),
      mine: hideoutSummary({ game: this.game, s: this.settings }),
    };
  }

  specs() {
    return [...new Set(this.game.recipes.filter((r) => r.focus && r.cat).map((r) => r.cat)), 'farming'].sort();
  }
}

function siblingId(id, e) {
  const base = id.replace(/(_LEVEL\d)?@\d$/, '');
  if (/_LEVEL\d@\d$/.test(id)) return e ? `${base}_LEVEL${e}@${e}` : base;
  return e ? `${base}@${e}` : base;
}

export { VIEWS };
