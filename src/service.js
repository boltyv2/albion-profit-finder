// Holds the running state: game data, prices, settings, and the clock that keeps them fresh.
import { Alerts, cleanAlert } from './alerts.js';
import * as gamedata from './gamedata.js';
import { apiGet, busyFor, LATER, SOON } from './api.js';
import { API_HOSTS, CITIES, FRESH_HOURS, LABOURERS, VERSION } from './config.js';
import { Backup, readBackup } from './backup.js';
import { Books } from './depth.js';
import { GameLink } from './gamelink.js';
import * as day from './finders/day.js';
import { inTime, run, shape, VIEWS } from './finders/index.js';
import * as nextspec from './finders/nextspec.js';
import * as trip from './finders/trip.js';
import { LivePrices } from './live.js';
import { Log } from './log.js';
import { ALWAYS, Market } from './market.js';
import { makeable, manual } from './manual.js';
import { OwnPrices, withOwn } from './own.js';
import { hideouts, hideoutSummary, islands, islandSummary } from './places.js';
import { indexGame, Pricing, salesTax } from './pricing.js';
import { site } from './road.js';
import * as store from './settings.js';
import { board } from './specs.js';
import { findUpdate, short } from './updates.js';

const HOUR = 3_600_000;
const HISTORY_EVERY = 6 * HOUR;
const GAME_CHECK_EVERY = 7 * 24 * HOUR;
const UPDATE_CHECK_EVERY = 6 * HOUR;
// How long a page waits for the order books before it shows what it has.
const PATIENCE = 6000;
const PATIENCE_OVERVIEW = 12_000;
// Market pages come in one after another while the player looks around. The lists follow at this pace, and the file more slowly.
const LIVE_PACE = 1500;
const LIVE_LISTS = 20_000;
const LIVE_SAVE = 60_000;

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
    this.live = new LivePrices();
    this.books.live = this.live;
    this.alerts = new Alerts();
    this.log = new Log();
    this.own = new OwnPrices();
    this.backup = new Backup(() => ({
      settings: this.settings, log: { entries: this.log.entries, trades: this.log.trades }, alerts: this.alerts.list,
      prices: Object.fromEntries(Object.keys(API_HOSTS).map((s) => [s, this.own.list(s)])),
    }));
    this.step = { what: 'Starting', done: 0, total: 0 };
    this.error = null;
    this.cache = new Map();
    this.busy = null;
    this.update = null; // A newer version of the program, when there is one.
    this.link = new GameLink({
      order: () => this.game?.specs.order || [], onSpecs: (x) => this.takeSpecs(x), onFactor: (x) => this.takeFactor(x),
      onOrders: (x) => this.takeOrders(x), onTrade: (x) => this.takeTrade(x),
      onLocked: ({ server }) => { if (server === this.settings.server && this.settings.readMarket) this.seen = { ...this.seen, locked: Date.now() }; },
      onOdd: (what) => { this.read = { ...this.read, odd: what.length }; console.warn(`Specs that do not fit the game files: ${what.slice(0, 20).join(', ')}`); this.checkGameSoon(); },
    });
    this.seen = null; // What came from the market in the game last: { at, city, count, changed }, and when it was `locked`, of an `other` server, `elsewhere` than in a city, or nobody knew `where`.
    this.read = null; // Whose specs came from the game last: { name, at, count, odd }, and when any of them last `changed`.
  }

  async start() {
    this.checkUpdate();
    setInterval(() => this.checkUpdate(), UPDATE_CHECK_EVERY).unref();
    await this.backup.start();
    this.settings = await store.load();
    await this.own.load();
    try {
      let game = await gamedata.load();
      if (!game) game = await this.buildGame();
      this.game = indexGame(game);
      const known = (id) => this.game.byId.has(id);
      await Promise.all([this.alerts.load(known), this.log.load()]);
      if (this.settings.readGame) this.link.start();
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

  /** The specs of the character that is being played, straight from the game. They come again in every zone. */
  async takeSpecs({ levels: all, ...who }) {
    const known = new Set(this.game.specs.nodes.map((n) => n.id));
    const levels = Object.fromEntries(Object.entries(all).filter(([id]) => known.has(id)));
    const at = Date.now();
    const before = this.settings.characters.find((x) => x.guid === who.guid);
    this.read = { ...this.read, id: before?.id, name: before?.name || who.name, at, count: Object.keys(levels).length, odd: 0 };
    const key = (x) => JSON.stringify(Object.entries(x).sort());
    if (before && key(before.levels) === key(levels)) { before.readAt = at; await store.save(this.settings); return; }
    this.read.changed = at;
    await this.setSettings(store.takeSpecs(this.settings, { ...who, levels }, at));
    this.read.id = this.settings.characters.find((x) => x.guid === who.guid)?.id;
  }

  /** The global discount factor of the server that is being played on. One of another server than the prices is not used. */
  async takeFactor({ factor, server }) {
    if (server !== this.settings.server) return;
    const at = Date.now();
    const { silverFactor, factorRead: last } = this.settings;
    // It comes in every zone. Once a day is enough to note that it is still the same.
    if (factor === silverFactor && last?.server === server && at - last.at < 86_400_000) return;
    if (factor !== silverFactor) this.read = { ...this.read, changed: at };
    await this.setSettings({ silverFactor: factor, factorRead: { server, at } });
  }

  /** A page of the market the player has open in the game. */
  takeOrders({ orders, city, place, server }) {
    if (!this.settings.readMarket || !this.market) return;
    const now = Date.now();
    if (server && server !== this.settings.server) { this.seen = { ...this.seen, other: now }; return; }
    if (!city) { this.seen = { ...this.seen, [place ? 'elsewhere' : 'where']: now }; return; }
    const count = this.live.take(this.market, city, orders, now);
    if (!count) return;
    const same = this.seen?.city === city && now - this.seen.at < 600_000;
    this.seen = { at: now, city, count: (same ? this.seen.count : 0) + count, changed: this.seen?.changed || 0 };
    this.settle ||= setTimeout(() => { this.settle = null; this.pricesChanged(); }, LIVE_PACE).unref();
  }

  pricesChanged() {
    const now = Date.now();
    this.cache.clear();
    this.alerts.checkPrices(this.game, this.market, this.settings);
    if (now - this.seen.changed > LIVE_LISTS) this.seen.changed = now;
    if (now - (this.savedAt || 0) > LIVE_SAVE && !this.busy) { this.savedAt = now; this.market.save().catch(() => {}); }
  }

  /** A mail about a buy or sell order, opened in the game. */
  async takeTrade(trade) {
    if (!this.settings.readTrades || !this.game.byId.has(trade.item)) return;
    const c = this.game.constants;
    if (await this.log.take({ ...trade, server: trade.server || this.settings.server }, { tax: salesTax(c, this.settings), setup: c.setupFee })) { this.logged = Date.now(); this.logChanged(); }
  }

  /** What is going and what was learned count in the plans and the order of the overview. */
  logChanged() {
    this.cache.clear();
    this.backup.soon();
  }

  /** The game sent something these files have no place for, so there was probably a patch. Looked for once an hour at most. */
  checkGameSoon() {
    if (Date.now() - (this.lookedAt || 0) < 3_600_000) return;
    this.lookedAt = Date.now();
    this.checkGame();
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
    this.live.clear();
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
          this.watch(market);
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

  /** Looks at every alert, after new prices came in. */
  async watch(market) {
    if (this.market !== market) return;
    try {
      this.alerts.checkPrices(this.game, market, this.settings);
      await this.alerts.checkPages((view, query) => run(view, query, this.context(Infinity)), this.settings.server);
    } catch (err) {
      console.warn(`Alerts: ${err.message}`); // The next round tries again.
    }
  }

  async setSettings(input) {
    const before = this.settings;
    this.settings = store.clean(input, before);
    await store.save(this.settings);
    this.backup.soon();
    this.cache.clear();
    if (this.settings.readGame !== before.readGame && this.game) this.link[this.settings.readGame ? 'start' : 'stop']();
    if (this.settings.server !== before.server && this.game) {
      await this.openMarket();
      this.tick();
    }
    return this.settings;
  }

  /** Everything a search needs, with the player's own prices on top of the market's. */
  context(until) {
    return { until, game: this.game, market: withOwn(this.market, this.own.list(this.settings.server)), settings: this.settings, books: this.books, learned: this.learned(), going: this.log.going(this.settings.server) };
  }

  /** How close the program was on each page, when the player wants that to count. */
  learned() {
    return this.settings.learn ? this.log.learned(this.settings.server) : {};
  }

  async setPrices(prices) {
    const known = (Array.isArray(prices) ? prices : []).filter((x) => this.game.byId.has(x?.id));
    const done = await this.own.set(this.settings.server, known);
    this.backup.soon();
    this.cache.clear();
    return done;
  }

  async clearPrices() {
    await this.own.clear(this.settings.server);
    this.backup.soon();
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
      places: game ? { islands: islands(this.settings), hideouts: hideouts(game, this.settings) } : { islands: [], hideouts: [] },
      waiting: busyFor(LATER),
      version: short(VERSION),
      update: this.update,
      reader: { status: this.link.doing, read: this.read, market: this.seen, logged: this.logged || 0 },
      news: this.alerts.news,
      learned: game ? this.learned() : {},
      hidden: game ? this.settings.hidden.map((id) => this.named(id)).filter(Boolean) : [],
      found: this.backup.found && { at: this.backup.found.at, deals: this.backup.found.log.entries.length, alerts: this.backup.found.alerts.length },
    };
  }

  named(id) {
    const it = this.game.items[this.game.byId.get(id)];
    return it && { id: it.id, name: it.name, tier: it.tier, ench: it.ench };
  }

  /**
   * How old some prices are now, and what they say. Each key is a side, an item, a quality and a city, as in "ask|T4_BAG|1|Martlock".
   * The list of prices to look at asks for this, to tick off what has been seen.
   */
  ages(keys) {
    const { market: m } = this.context();
    const p = new Pricing(this.game, m, this.settings, { maxAgeHours: 1e6 });
    return keys.slice(0, 40).map((key) => {
      const [side, id, q, city] = key.split('|');
      const [i, c] = [this.game.byId.get(id), CITIES.indexOf(city)];
      if (i === undefined || c < 0 || ![1, 2, 3, 4, 5].includes(Number(q)) || !['ask', 'list', 'bid', 'place'].includes(side)) return null;
      const s = m.slot(i, c, Number(q));
      const [price, at] = {
        ask: () => [m.ask[s], m.askAt[s]], bid: () => [m.bid[s], m.bidAt[s]],
        // Orders of the player's own go by what is there and by what it usually sells for.
        list: () => [p.sellOrder(i, c, Number(q))?.price || m.ask[s], p.mine('list', s) ? ALWAYS : m.askAt[s]], place: () => [p.orderPrice(s) || m.bid[s], p.mine('place', s) ? ALWAYS : m.bidAt[s]],
      }[side]();
      return at ? { key, price, age: p.age(at), fresh: p.age(at) <= FRESH_HOURS * 60 } : null;
    }).filter(Boolean);
  }

  /** Puts a backup in place of what is here. `input` is a file the player picked, or nothing for the copy that was found. */
  async restore(input) {
    const b = input ? readBackup(input) : this.backup.found;
    if (!b) return false;
    const known = (id) => this.game.byId.has(id);
    await this.log.replace(b.log);
    await this.alerts.set(b.alerts.map((x) => cleanAlert(x, known)).filter(Boolean), known);
    await this.own.replace(b.prices);
    await this.setSettings(store.migrate(b.settings)); // Last, because this is what makes the folder one that is in use.
    await this.backup.decided();
    this.cache.clear();
    return true;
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

  /** One of the plans that do several things at once. `make` gets the context and a way to fetch the order books. */
  plan(key, make, { wait, ...query }) {
    const until = this.deadline(wait, PATIENCE_OVERVIEW);
    return this.cached(`${key}?${JSON.stringify(query)}`, async () => {
      let error;
      const ready = async (ids) => {
        try {
          return await inTime(this.books.load(this.settings.server, ids), until - Date.now());
        } catch (err) {
          error = err.message;
          return true;
        }
      };
      return { ...await make(this.context(until), query, ready), error, wait: busyFor(SOON) };
    });
  }

  trips(query) {
    return this.plan('trip', async (context, q, ready) => {
      const { p, trips, ...rest } = await trip.find(context, trip.readTrip(q), ready);
      const city = (c) => CITIES[c];
      return {
        ...rest,
        trips: trips.map((t) => ({
          unsure: Math.round(t.unsure), minutes: t.minutes, route: t.route.map(city), total: Math.round(t.total), spent: Math.round(t.spent), toll: Math.round(t.toll), loads: t.loads.map((x) => Math.round(x)),
          goods: t.goods.map((g) => ({ ...shape(this.game, p, g), view: g.to === 0 ? 'flips' : 'trade', stop: city(g.stop) })),
        })),
      };
    }, query);
  }

  day(query) {
    return this.plan('day', async (context, q, ready) => {
      const { p, steps, route, looks, ...rest } = await day.find(context, day.readDay(q), ready);
      const deal = (r) => ({ ...shape(this.game, p, r), view: r.view, query: r.query, fixed: r.fixed });
      // A hideout or a Rest wears the pennant of its kind.
      const stops = route.map((c) => (typeof c === 'number' ? { name: CITIES[c] } : { name: c, flag: steps.find((r) => r.where === c)?.flag }));
      return {
        ...rest, ...Object.fromEntries(['total', 'sure', 'expected', 'silver', 'focus'].map((k) => [k, Math.round(rest[k])])), kg: rest.kg.map(Math.round),
        going: rest.going && { count: rest.going.count, silver: rest.going.silver, sales: rest.going.sales.length },
        stops, steps: steps.map((r) => {
          // Where on the route each part of it is done. Runes from Caerleon are bought on the way, so that is where the enchanting happens.
          const at = (c) => r.stops[r.path.indexOf(site(c))];
          const home = r.stops[r.path.indexOf(r.from >= 0 ? site(r.from) : r.where)];
          const buys = (r.buys || []).map((b) => at(b.city) ?? home);
          return { ...deal(r), on: { buys, make: Math.max(home, ...buys), sell: r.stops.at(-1) } };
        }),
        looks: looks.map(({ ref, row, used }) => {
          const it = this.game.items[ref.i];
          const city = CITIES[ref.city];
          return { key: `${ref.side}|${it.id}|${ref.q}|${city}`, ...this.named(it.id), side: ref.side, q: ref.q, graded: it.q > 1, city, price: Math.round(ref.price), age: p.age(ref.at), own: ref.own, used, for: deal(row) };
        }),
      };
    }, query);
  }

  nextSpec(query) {
    return this.plan('next', async (context, q, ready) => {
      const { p, specs, ...rest } = await nextspec.find(context, nextspec.readNext(q), ready);
      const item = (i) => { const it = this.game.items[i]; return { id: it.id, name: it.name, tier: it.tier, ench: it.ench }; };
      return {
        ...rest, today: Math.round(rest.today),
        specs: specs.map((x) => ({
          id: x.node.id, name: x.node.name, icon: x.node.icon, main: x.node.main, from: x.from, goal: x.goal, gain: Math.round(x.gain), fame: Math.round(x.fame), back: x.back,
          cost: Math.round(x.cost.cost), days: x.cost.days, worth: Math.round(x.worth), best: { ...item(x.item.i), perFocus: Math.round(x.item.perFocus * 10) / 10 },
          parts: x.cost.parts.slice(0, 3).map((y) => ({ ...item(y.w.i), how: y.w.how, n: Math.ceil(y.n), each: Math.round(y.w.cost) })),
        })),
      };
    }, query);
  }

  /** The alerts, with what the page needs to show each. */
  alertList() {
    return this.alerts.list.map((a) => {
      const it = this.game.items[this.game.byId.get(a.item)];
      return it ? { ...a, name: it.name, tier: it.tier, ench: it.ench, graded: it.q > 1 } : a;
    });
  }

  async setAlerts(list) {
    const ok = await this.alerts.set(list, (id) => this.game.byId.has(id));
    this.alerts.checkPrices(this.game, this.market, this.settings);
    if (ok) this.backup.soon();
    return ok;
  }

  async setLog(input) {
    const ok = await this.log.set({ server: this.settings.server, ...input });
    if (ok) this.logChanged();
    return ok;
  }

  /** What was done and what came of it, with the names of what was traded. */
  logView() {
    const v = this.log.view(this.settings.server);
    const named = (x) => { const it = this.game.items[this.game.byId.get(x.item)]; return it ? { ...x, title: it.name, tier: it.tier, ench: it.ench } : x; };
    return { ...v, entries: v.entries.map(named), trades: v.trades.map(named) };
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

  /** `made`: only what can be crafted or refined. */
  search(text, { made } = {}) {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
    if (!words.length) return [];
    // "8.1" finds tier 8 enchantment 1, so every word can be a name part or a level.
    const hits = [];
    const only = made ? makeable(this.game) : null;
    for (const it of this.game.items) {
      if (only && !only.has(it.id)) continue;
      const hay = `${it.name} ${it.tier}.${it.ench} t${it.tier}`.toLowerCase();
      if (words.every((w) => hay.includes(w))) hits.push(it);
      if (hits.length >= 400) break;
    }
    return hits.sort((a, b) => a.name.length - b.name.length || a.tier - b.tier || a.ench - b.ench).slice(0, 40)
      .map((it) => ({ id: it.id, name: it.name, tier: it.tier, ench: it.ench }));
  }

  manual(id) {
    return manual(this.context(), id);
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
          game: ['ask', 'bid'].filter((k) => m.fromGame.has(`${k}${s}`)), avg: Math.round(m.avg[s]), trend: Math.round(m.trend[s] * 100) / 100, vol: Math.round(m.vol[s] * 10) / 10, own: ['ask', 'bid', 'avg'].filter((k) => p.mine(k, s) !== undefined),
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
      const rows = this.game.items.filter((it, i) => !p.hides(i)).map((it) => {
        const i = this.game.byId.get(it.id);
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

  /** Every zone a hideout can stand in, what the player's own ones give, and what islands are good for in each city. */
  places() {
    const { game } = this;
    return {
      zones: Object.entries(game.hideouts).map(([name, z]) => [name, z.what]).sort((a, b) => a[0].localeCompare(b[0])),
      gives: Object.fromEntries(hideouts(game, this.settings).filter((x) => x.here).map((x) => [x.id, hideoutSummary(game, x)])),
      cities: Object.fromEntries(Object.keys(game.cities).map((c) => [c, islandSummary(game, c)])),
      guildCities: store.islandCities(true), labourers: LABOURERS,
    };
  }

  /** Every spec that lowers a focus cost, for the page to type the levels in. */
  specs() {
    return board(this.game);
  }
}

function siblingId(id, e) {
  const base = id.replace(/(_LEVEL\d)?@\d$/, '');
  if (/_LEVEL\d@\d$/.test(id)) return e ? `${base}_LEVEL${e}@${e}` : base;
  return e ? `${base}@${e}` : base;
}

export { VIEWS };
