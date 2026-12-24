// What the player really did: things they set out to do from a page, with what the program said, and trades read from their mails.
import path from 'node:path';
import { API_HOSTS, CITIES, DATA_DIR } from './config.js';
import { JsonFile } from './jsonfile.js';

const MOST = 2000;
const text = (x, most) => (typeof x === 'string' ? x.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, most) : '');
const silver = (x, fallback = null) => (x !== null && x !== '' && x !== undefined && Number.isFinite(Number(x)) && Math.abs(Number(x)) <= 1e13 ? Math.round(Number(x)) : fallback);
const ITEM = /^[A-Z0-9_]{2,80}(@\d)?$/;
// Before the log says how close the program was on a page, this many deals have to be finished there. The latest ones count.
const ENOUGH = 3;
const LATEST = 30;
const whole = (x, fallback = 1) => (Number.isFinite(Number(x)) && Number(x) >= 1 ? Math.min(1e9, Math.round(Number(x))) : fallback);

/**
 * One thing that was done, in a known shape: { id, at, server, view, item, q, name, from, to, how, units, said: { spent, earned }, spent, earned, done, typed, made, sold, buys }
 * `said` is what the program promised, and empty when the player wrote it down on their own. `spent` and `earned` are null until they are known.
 * `spent` starts as what was promised, and `typed` says that the player has filled it in. `made` is how many there are to sell, `sold` how many the
 * mails say are gone, and `buys` what has to be bought: { item, city, amount, each, got }, with what one was to cost and how many the mails brought.
 */
export function cleanEntry(x) {
  if (!x || typeof x !== 'object' || !/^[a-z0-9]{1,14}$/.test(x.id)) return null;
  const name = text(x.name, 80);
  if (!name) return null;
  const said = x.said && silver(x.said.spent) !== null && silver(x.said.earned) !== null ? { spent: silver(x.said.spent), earned: silver(x.said.earned) } : null;
  const [item, from, units, spent] = [ITEM.test(x.item) ? x.item : '', text(x.from, 60), whole(x.units), silver(x.spent)];
  // Up to version 2.0 what was bought was not noted. A trade is the one case where it follows from the rest.
  const buys = Array.isArray(x.buys) ? x.buys.slice(0, 40).map(cleanBuy).filter(Boolean) : x.view === 'trade' && said && item ? [{ item, city: from, amount: units, each: said.spent / units, got: 0 }] : [];
  return {
    id: x.id, at: silver(x.at, 0), server: Object.hasOwn(API_HOSTS, x.server) ? x.server : 'europe', view: text(x.view, 20), item, q: whole(x.q),
    name, from, to: CITIES.includes(x.to) ? x.to : '', how: ['now', 'order'].includes(x.how) ? x.how : '', units, said, spent, earned: silver(x.earned), done: x.done === true, typed: x.typed === true,
    made: whole(x.made, units), sold: silver(x.sold, 0), buys, note: text(x.note, 200),
  };
}

function cleanBuy(x) {
  const each = Number(x?.each);
  if (!x || !ITEM.test(x.item) || !(each >= 0 && each <= 1e12)) return null;
  return { item: x.item, city: CITIES.includes(x.city) ? x.city : '', amount: whole(x.amount), each, got: silver(x.got, 0) };
}

export class Log {
  constructor(file = path.join(DATA_DIR, 'log.json')) {
    this.file = new JsonFile(file);
    this.entries = []; // Newest first.
    this.trades = []; // From the mails, newest first: { id, kind, item, amount, of, silver, city, at, who, server, entry }.
  }

  async load() {
    this.takeIn(await this.file.load());
  }

  /** Takes in what was saved, now or in a backup. Anything that is not understood is left out. */
  takeIn(data) {
    this.entries = (Array.isArray(data?.entries) ? data.entries : []).map(cleanEntry).filter(Boolean).slice(0, MOST);
    this.trades = (Array.isArray(data?.trades) ? data.trades : []).filter((t) => t && Number.isInteger(t.id) && ['sold', 'bought'].includes(t.kind)).slice(0, MOST);
  }

  async replace(data) {
    this.takeIn(data);
    await this.save();
  }

  save() { return this.file.save({ entries: this.entries, trades: this.trades }); }

  /** Adds an entry, changes one or takes one away (with `gone`). Returns whether it was understood. */
  async set(input) {
    if (input?.gone && typeof input.id === 'string') {
      this.entries = this.entries.filter((x) => x.id !== input.id);
      for (const t of this.trades) if (t.entry === input.id) t.entry = null;
      await this.save();
      return true;
    }
    const old = this.entries.find((x) => x.id === input?.id);
    const entry = cleanEntry({ ...old, ...input });
    if (!entry) return false;
    if (old && Object.hasOwn(input, 'spent')) {
      entry.typed = entry.spent !== null; // What the player says goes before the mails.
      if (!entry.typed && entry.said) entry.spent = entry.said.spent;
    }
    if (old) this.entries[this.entries.indexOf(old)] = entry;
    else this.entries.unshift(entry);
    this.entries.length = Math.min(this.entries.length, MOST);
    await this.save();
    return true;
  }

  /**
   * A trade from a mail. Opening a mail twice changes nothing. When it is about something that was set out to do and is not finished,
   * it goes in there: what was sold is what was earned, after the taxes that are taken off, and what was bought takes the place of what the program said it would cost.
   */
  async take(trade, { tax, setup }) {
    if (this.trades.some((t) => t.id === trade.id && t.server === trade.server)) return false;
    const t = { ...trade, entry: null };
    const net = t.kind === 'sold' ? Math.round(t.silver * (1 - tax - setup)) : Math.round(t.silver * (1 + setup));
    const open = this.entries.filter((e) => !e.done && e.server === t.server && t.amount > 0 && t.at >= e.at - 60_000);
    const there = (city) => !city || !t.city || city === t.city;
    if (t.kind === 'sold') {
      // One that still has some to sell goes first.
      const mine = open.filter((e) => e.item === t.item && there(e.to));
      const e = mine.find((x) => x.sold < x.made) || mine[0];
      if (e) {
        t.entry = e.id;
        e.earned = (e.earned ?? 0) + net;
        e.sold += t.amount;
      }
    } else {
      const [e, b] = open.flatMap((x) => x.buys.map((y) => [x, y])).find(([, y]) => y.item === t.item && y.got < y.amount && there(y.city)) || [];
      if (e) {
        t.entry = e.id;
        // More than was needed is not part of this deal.
        const n = Math.min(t.amount, b.amount - b.got);
        b.got += n;
        if (!e.typed) e.spent = Math.max(0, Math.round((e.spent ?? 0) + net * n / t.amount - b.each * n));
      }
    }
    this.trades.push({ ...t, net });
    this.trades.sort((a, b) => b.at - a.at);
    this.trades.length = Math.min(this.trades.length, MOST);
    await this.save();
    return true;
  }

  /**
   * How close the program was on each page: { count, said, real, ratio, factor }. `ratio` is the part of the promised profit that came in, and
   * `factor` what to count the next deal for. The fewer deals there are, the closer that stays to 1.
   */
  learned(server) {
    const out = {};
    for (const e of this.entries) { // The newest are first.
      const said = e.said && e.said.earned - e.said.spent;
      if (e.server !== server || !e.done || e.earned === null || !e.view || !(said > 0)) continue;
      const x = out[e.view] ||= { count: 0, said: 0, real: 0 };
      if (x.count >= LATEST) continue;
      x.count++;
      x.said += said;
      // One deal that went very well or very badly does not decide about all the others.
      x.real += Math.min(2 * said, Math.max(-said, e.earned - (e.spent ?? 0)));
    }
    for (const [view, x] of Object.entries(out)) {
      if (x.count < ENOUGH) { delete out[view]; continue; }
      x.ratio = x.real / x.said;
      x.factor = Math.min(1.5, Math.max(0.1, 1 + (x.ratio - 1) * x.count / (x.count + ENOUGH)));
    }
    return out;
  }

  /** What is still going: the silver that is in it, and what has yet to be sold. */
  going(server) {
    const open = this.entries.filter((e) => e.server === server && !e.done);
    return {
      count: open.length, silver: open.reduce((s, e) => s + Math.max(0, (e.spent ?? 0) - (e.earned ?? 0)), 0),
      sales: open.filter((e) => e.item && e.to && e.sold < e.made).map((e) => ({ item: e.item, q: e.q, city: e.to, how: e.how || 'order', amount: e.made - e.sold })),
    };
  }

  /** Everything for the page, with what it comes to. Only what is finished counts, and only that can be compared with what was said. */
  view(server) {
    const entries = this.entries.filter((e) => e.server === server);
    const done = entries.filter((e) => e.done && e.earned !== null);
    const profit = (e) => e.earned - (e.spent ?? 0);
    const compared = done.filter((e) => e.said);
    const sum = (list, of) => list.reduce((s, x) => s + of(x), 0);
    return {
      entries, pages: this.learned(server), trades: this.trades.filter((t) => t.server === server).slice(0, 200),
      total: { count: done.length, profit: sum(done, profit), said: sum(compared, (e) => e.said.earned - e.said.spent), real: sum(compared, profit), compared: compared.length, open: entries.length - done.length },
    };
  }
}
