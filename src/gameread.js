// Everything that is taken from the messages of the game server: who is playing, their specs, the market they look at and their trade mails.
import { isOwn, marketAt, mailIn, mailListIn, ordersIn } from './marketread.js';
import { Connection } from './photon.js';
import { factorIn, levelsIn, whoIs } from './specread.js';

const SERVERS = { '5.188.125.': 'americas', '5.45.187.': 'asia', '193.169.238.': 'europe' };
const SOON = 10_000;
const BIG = 1500; // A page of the market is never smaller than this. Most other encrypted messages are.
const MAILS = 2000;

/**
 * onSpecs   { guid, name, server, levels } each time the game sends them
 * onOdd     the numbers that do not fit the game files
 * onFactor  { factor, server }
 * onOrders  { orders, city, place, server }; `city` is null when this is not the market of a city, and `place` when nobody knows where it is
 * onTrade   { id, kind, item, amount, of, silver, city, at, who, server } when a mail about a buy or sell order is opened
 * onLocked  { server } when the market comes encrypted, which the game does for some accounts
 */
export class GameReader {
  constructor({ order, onSpecs, onOdd = () => {}, onFactor = () => {}, onOrders = () => {}, onTrade = () => {}, onLocked = () => {}, now = Date.now }) {
    Object.assign(this, { order, onSpecs, onOdd, onFactor, onOrders, onTrade, onLocked, now });
    this.links = new Map();
    this.latest = null; // The last character that was greeted, on any connection.
    this.mails = new Map(); // The list of mails says what each is about, and only the mail itself says how much.
  }

  packet(address, port, content) {
    const key = `${address}:${port}`;
    let link = this.links.get(key);
    if (!link) {
      if (this.links.size >= 20) this.links.delete(this.links.keys().next().value);
      const server = Object.entries(SERVERS).find(([start]) => address.startsWith(start))?.[1] || '';
      this.links.set(key, link = { who: null, specs: null, place: null, server });
      link.line = new Connection({
        onResponse: (v) => this.response(link, v), onEvent: (v) => this.event(link, v),
        onLocked: (size) => { if (size > BIG && marketAt(link.place)) this.onLocked({ server }); },
      });
    }
    link.line.feed(content);
  }

  response(link, v) {
    const orders = ordersIn(v);
    if (orders) {
      if (isOwn(orders, (link.who || this.latest?.who)?.name)) return;
      const place = orders[0].place || link.place;
      this.onOrders({ orders: orders.map(({ by, place: _, ...o }) => o), city: marketAt(place), place, server: link.server });
      return;
    }
    const list = mailListIn(v);
    if (list) {
      for (const [id, about] of list) this.mails.set(id, about);
      while (this.mails.size > MAILS) this.mails.delete(this.mails.keys().next().value);
      return;
    }
    const trade = mailIn(v, this.mails);
    if (trade) { this.onTrade({ ...trade, who: (link.who || this.latest?.who)?.name || '', server: link.server }); return; }
    const who = whoIs(v);
    if (!who) return;
    const factor = factorIn(v);
    if (factor && link.server) this.onFactor({ factor, server: link.server });
    link.who = { ...who, server: link.server };
    link.place = v[8];
    this.latest = { who: link.who, at: this.now() };
    if (link.specs && this.now() - link.specs.at < SOON) this.found(link.who, link.specs.levels);
    link.specs = null;
  }

  event(link, v) {
    const got = levelsIn(v, this.order());
    if (!got) return;
    if (got.odd) { this.onOdd(got.odd); return; }
    const who = link.who || (this.latest && this.now() - this.latest.at < SOON ? this.latest.who : null);
    if (who) this.found(who, got.levels);
    else link.specs = { levels: got.levels, at: this.now() }; // The name may still come.
  }

  found(who, levels) { this.onSpecs({ ...who, levels }); }
}
