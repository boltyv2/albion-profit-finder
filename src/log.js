// What the player really did: things they set out to do from a page, with what the program said, and trades read from their mails.
import path from 'node:path';
import { API_HOSTS, CITIES, DATA_DIR } from './config.js';
import { JsonFile } from './jsonfile.js';

const MOST = 2000;
const text = (x, most) => (typeof x === 'string' ? x.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, most) : '');
const silver = (x, fallback = null) => (x !== null && x !== '' && x !== undefined && Number.isFinite(Number(x)) && Math.abs(Number(x)) <= 1e13 ? Math.round(Number(x)) : fallback);
const whole = (x, fallback = 1) => (Number.isFinite(Number(x)) && Number(x) >= 1 ? Math.min(1e9, Math.round(Number(x))) : fallback);

/**
 * One thing that was done, in a known shape: { id, at, server, view, item, q, name, from, to, units, said: { spent, earned }, spent, earned, done, buys, sale }
 * `said` is what the program promised, and empty when the player wrote it down on their own. `spent` and `earned` are null until they are known.
 */
export function cleanEntry(x) {
  if (!x || typeof x !== 'object' || !/^[a-z0-9]{1,14}$/.test(x.id)) return null;
  const name = text(x.name, 80);
  if (!name) return null;
  const said = x.said && silver(x.said.spent) !== null && silver(x.said.earned) !== null ? { spent: silver(x.said.spent), earned: silver(x.said.earned) } : null;
  return {
    id: x.id, at: silver(x.at, 0), server: Object.hasOwn(API_HOSTS, x.server) ? x.server : 'europe', view: text(x.view, 20), item: /^[A-Z0-9_]{2,80}(@\d)?$/.test(x.item) ? x.item : '', q: whole(x.q),
    name, from: text(x.from, 60), to: CITIES.includes(x.to) ? x.to : '', units: whole(x.units), said, spent: silver(x.spent), earned: silver(x.earned), done: x.done === true, note: text(x.note, 200),
  };
}

export class Log {
  constructor(file = path.join(DATA_DIR, 'log.json')) {
    this.file = new JsonFile(file);
    this.entries = []; // Newest first.
    this.trades = []; // From the mails, newest first: { id, kind, item, amount, of, silver, city, at, who, server, entry }.
  }

  async load() {
    const data = await this.file.load();
    this.entries = (Array.isArray(data?.entries) ? data.entries : []).map(cleanEntry).filter(Boolean).slice(0, MOST);
    this.trades = (Array.isArray(data?.trades) ? data.trades : []).filter((t) => t && Number.isInteger(t.id) && ['sold', 'bought'].includes(t.kind)).slice(0, MOST);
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
    if (old) this.entries[this.entries.indexOf(old)] = entry;
    else this.entries.unshift(entry);
    this.entries.length = Math.min(this.entries.length, MOST);
    await this.save();
    return true;
  }

  /**
   * A trade from a mail. Opening a mail twice changes nothing. When it is about something that was set out to do and is not finished,
   * it goes in there: what was sold is what was earned, after the taxes that are taken off.
   */
  async take(trade, { tax, setup }) {
    if (this.trades.some((t) => t.id === trade.id && t.server === trade.server)) return false;
    const t = { ...trade, entry: null };
    const net = t.kind === 'sold' ? Math.round(t.silver * (1 - tax - setup)) : Math.round(t.silver * (1 + setup));
    const open = this.entries.find((e) => !e.done && e.server === t.server && e.item === t.item && t.amount > 0 && t.at >= e.at - 60_000 && t.kind === 'sold' && (!e.to || !t.city || e.to === t.city));
    if (open) {
      t.entry = open.id;
      open.earned = (open.earned ?? 0) + net;
    }
    this.trades.push({ ...t, net });
    this.trades.sort((a, b) => b.at - a.at);
    this.trades.length = Math.min(this.trades.length, MOST);
    await this.save();
    return true;
  }

  /** Everything for the page, with what it comes to. Only what is finished counts, and only that can be compared with what was said. */
  view(server) {
    const entries = this.entries.filter((e) => e.server === server);
    const done = entries.filter((e) => e.done && e.earned !== null);
    const profit = (e) => e.earned - (e.spent ?? 0);
    const compared = done.filter((e) => e.said);
    const sum = (list, of) => list.reduce((s, x) => s + of(x), 0);
    return {
      entries, trades: this.trades.filter((t) => t.server === server).slice(0, 200),
      total: { count: done.length, profit: sum(done, profit), said: sum(compared, (e) => e.said.earned - e.said.spent), real: sum(compared, profit), compared: compared.length, open: entries.length - done.length },
    };
  }
}
