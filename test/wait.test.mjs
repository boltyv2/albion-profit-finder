import assert from 'node:assert/strict';
import test from 'node:test';
import { LATER, SOON, Turns, waitTime } from '../src/api.js';
import { Books } from '../src/depth.js';
import { run } from '../src/finders/index.js';
import { game, market, NOW, settings } from './helpers.mjs';

test('the request limiter stays under both of the API limits', () => {
  const now = 1_000_000_000;
  assert.ok(SOON.minute < 100 && SOON.five < 300 && LATER.minute < SOON.minute && LATER.five < SOON.five);
  assert.equal(waitTime([], now), 0);
  assert.equal(waitTime(Array(SOON.minute - 1).fill(now - 1000), now, SOON), 0);
  assert.equal(waitTime(Array(SOON.minute).fill(now - 1000), now, SOON), 59_000);
  assert.equal(waitTime(Array(SOON.five).fill(now - 100_000), now, SOON), 200_000);
  assert.equal(waitTime(Array(LATER.minute).fill(now - 1000), now, LATER), 59_000);
});

/** A clock that only moves when everybody is waiting. */
function clock() {
  let now = 1_000_000;
  const sleepers = [];
  return {
    now: () => now,
    pause: (ms) => new Promise((r) => { sleepers.push({ at: now + ms, r }); }),
    async forward(ms) { now += ms; for (const s of sleepers.splice(0)) (s.at <= now ? s.r() : sleepers.push(s)); await new Promise(setImmediate); },
  };
}

test('a search does not stand behind a long download', async () => {
  const c = clock();
  const turns = new Turns(c);
  let downloads = 0;
  for (let k = 0; k < 120; k++) turns.take(LATER).then(() => { downloads++; });
  await new Promise(setImmediate);
  assert.equal(downloads, LATER.minute, 'the download stops with room to spare');
  assert.ok(turns.left(LATER) > 0);
  assert.equal(turns.left(SOON), 0);
  let searches = 0;
  for (let k = 0; k < 40; k++) turns.take(SOON).then(() => { searches++; });
  await new Promise(setImmediate);
  assert.equal(searches, SOON.minute - LATER.minute, 'a search gets the rest of the minute');
  await c.forward(61_000);
  assert.equal(searches, 40);
  assert.ok(downloads > LATER.minute);
  assert.ok(turns.sent.filter((t) => c.now() - t < 60_000).length <= SOON.minute, 'never more than allowed in a minute');
});

test('when the API says stop, everybody stops until it says so', async () => {
  const c = clock();
  const turns = new Turns(c);
  turns.blockedUntil = c.now() + 30_000;
  let done = false;
  turns.take(SOON).then(() => { done = true; });
  await new Promise(setImmediate);
  assert.equal(done, false);
  assert.equal(turns.left(SOON), 30_000);
  await c.forward(31_000);
  assert.equal(done, true);
});

/** Order books that come in when the test says so. */
function slowBooks() {
  const asked = [];
  const books = new Books((server, path) => new Promise((resolve, reject) => { asked.push({ server, path, resolve, reject }); }));
  return { books, asked };
}

test('order books on their way are not asked for twice', async () => {
  const { books, asked } = slowBooks();
  const a = books.load('europe', ['T4_BAG', 'T5_BAG']);
  const b = books.load('europe', ['T5_BAG', 'T4_BAG']);
  assert.equal(asked.length, 1);
  assert.equal(books.has(['T4_BAG']), false);
  asked[0].resolve([{ item_id: 'T4_BAG', city: 'Martlock', quality: 1, sell: [], buy: [] }]);
  await Promise.all([a, b]);
  assert.ok(books.has(['T4_BAG', 'T5_BAG']));
  await books.load('europe', ['T4_BAG']);
  assert.equal(asked.length, 1, 'and not again while they are fresh');
});

test('order books of the server from before are thrown away', async () => {
  const { books, asked } = slowBooks();
  const old = books.load('europe', ['T4_BAG']);
  const now = books.load('asia', ['T4_BAG']);
  assert.equal(asked.length, 2);
  asked[0].resolve([{ item_id: 'T4_BAG', city: 'Martlock', quality: 1, sell: ['europe'], buy: [] }]);
  await old;
  assert.equal(books.has(['T4_BAG']), false);
  asked[1].resolve([{ item_id: 'T4_BAG', city: 'Martlock', quality: 1, sell: ['asia'], buy: [] }]);
  await now;
  assert.deepEqual(books.byId.get('T4_BAG').rows[0].sell, ['asia']);
});

test('a failed order book can be asked for again', async () => {
  const { books, asked } = slowBooks();
  const first = books.load('europe', ['T4_BAG']);
  asked[0].reject(new Error('busy'));
  await assert.rejects(first, /busy/);
  books.load('europe', ['T4_BAG']).catch(() => {});
  assert.equal(asked.length, 2);
});

test('a search shows what it has when the order books take too long, and the checked result later', async () => {
  const m = market();
  m.set('T4_MAIN_SWORD', 'Martlock', { ask: 5000, now: NOW });
  m.set('T4_MAIN_SWORD', 'Black Market', { bid: 9000, vol: 500, now: NOW });
  m.set('T4_2H_BOW', 'Martlock', { ask: 5000, now: NOW });
  m.set('T4_2H_BOW', 'Black Market', { bid: 8000, vol: 500, now: NOW });
  const { books, asked } = slowBooks();
  const context = (wait) => ({ game, market: m, settings: settings(), books, now: NOW, until: Date.now() + wait });
  const began = Date.now();
  const early = await run('flips', { enchant: '0' }, context(80));
  assert.ok(Date.now() - began < 1000, 'it does not wait for the books');
  assert.deepEqual([early.pending, early.rows.length, early.rows[0].unchecked], [2, 2, true]);
  const quick = await run('flips', { enchant: '0' }, context(0));
  assert.equal(quick.pending, 2);
  assert.equal(asked.length, 1, 'looking again asks the API nothing new');
  // Only one sword is really for sale, and no bow.
  const updated_at = new Date(NOW).toISOString().slice(0, 19);
  const side = (item_id, city, sell, buy) => ({ item_id, city, quality: 1, sell: sell.map((amount) => ({ price: 5000, amount, updated_at })), buy: buy.map((amount) => ({ price: 9000, amount, updated_at })) });
  asked[0].resolve([side('T4_MAIN_SWORD', 'Martlock', [1], []), side('T4_MAIN_SWORD', 'Black Market', [], [50]), side('T4_2H_BOW', 'Martlock', [9], []), side('T4_2H_BOW', 'Black Market', [], [9])]);
  await new Promise(setImmediate);
  const late = await run('flips', { enchant: '0' }, context(0));
  assert.equal(late.pending, 0);
  const sword = late.rows.find((r) => r.id === 'T4_MAIN_SWORD');
  assert.deepEqual([sword.units, sword.checked, sword.unchecked], [1, true, undefined]);
});

test('a price service that fails leaves the results, marked as not checked', async () => {
  const m = market();
  m.set('T4_MAIN_SWORD', 'Martlock', { ask: 5000, now: NOW });
  m.set('T4_MAIN_SWORD', 'Black Market', { bid: 9000, vol: 500, now: NOW });
  const books = new Books(async () => { throw new Error('The price API answered 500'); });
  const r = await run('flips', { enchant: '0' }, { game, market: m, settings: settings(), books, now: NOW });
  assert.match(r.error, /500/);
  assert.deepEqual([r.pending, r.rows[0].unchecked], [0, true]);
});
