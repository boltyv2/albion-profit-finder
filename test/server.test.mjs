import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { game } from './helpers.mjs';
import { GAME_FILE } from '../src/gamedata.js';
import { HISTORY_FORMAT, Market } from '../src/market.js';

const PORT = 8319;
const BASE = `http://127.0.0.1:${PORT}`;
const root = path.resolve(import.meta.dirname, '..');
let dir;
let child;
let github; // Stands in for GitHub, so the tests ask nothing of the real one.

/** A plain request, so the Host header can be anything. */
const raw = (options, body) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port: PORT, ...options }, (res) => {
    let text = '';
    res.on('data', (d) => { text += d; });
    res.on('end', () => resolve({ status: res.statusCode, text, headers: res.headers }));
  });
  req.on('error', reject);
  req.end(body);
});

before(async () => {
  github = http.createServer((req, res) => res.end(JSON.stringify({ tag_name: 'v99.1', html_url: 'http://evil.example' })));
  await new Promise((r) => github.listen(0, '127.0.0.1', r));
  // Its own data folder with ready-made prices, so nothing is fetched and the real settings are left alone.
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'albion-profit-'));
  await fs.writeFile(path.join(dir, 'game.json'), await fs.readFile(GAME_FILE));
  await fs.writeFile(path.join(dir, 'settings.json'), JSON.stringify({ autoRefresh: 0 }));
  const m = new Market(game.items.map((i) => i.id));
  await fs.mkdir(path.join(dir, 'cache'));
  m.set('T4_FARM_BURDOCK_SEED', 'Lymhurst', { ask: 3000, bid: 2000 });
  m.set('T4_BURDOCK', 'Lymhurst', { ask: 500, avg: 480, vol: 9000 });
  m.pricesAt = Date.now();
  m.historyAt = Date.now();
  const target = path.join(dir, 'cache', 'europe.bin');
  const head = Buffer.from(JSON.stringify({ key: m.key, history: HISTORY_FORMAT, pricesAt: m.pricesAt, historyAt: m.historyAt, gold: null, festivities: [] }));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  await fs.writeFile(target, Buffer.concat([size, head, ...Market.ARRAYS.map((k) => Buffer.from(m[k].buffer))]));
  child = spawn(process.execPath, ['src/server.js', `--parent=${process.pid}`], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dir, UPDATE_URL: `http://127.0.0.1:${github.address().port}` }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    const ok = await fetch(`${BASE}/api/state`).then((r) => r.json()).then((s) => s.ready).catch(() => false);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('The server did not start');
});
after(async () => {
  child?.kill();
  github?.close();
  await new Promise((r) => setTimeout(r, 200));
  await fs.rm(dir, { recursive: true, force: true });
});

test('answers the page and the ping', async () => {
  assert.equal((await fetch(`${BASE}/`)).status, 200);
  assert.deepEqual(await (await fetch(`${BASE}/api/ping`)).json(), { app: 'albion-profit-finder' });
});

test('sends the font the page brings along, and pictures in two sizes only', async () => {
  const font = await fetch(`${BASE}/fonts/alegreya.woff2`);
  assert.deepEqual([font.status, font.headers.get('content-type')], [200, 'font/woff2']);
  // From disk, so the render service of the game is not asked for anything.
  await fs.mkdir(path.join(dir, 'icons'), { recursive: true });
  await fs.writeFile(path.join(dir, 'icons', 'T4_BAG.1.png'), 'small');
  await fs.writeFile(path.join(dir, 'icons', 'T4_BAG.1.large.png'), 'large');
  const text = async (q) => { const res = await fetch(`${BASE}/icon/T4_BAG.png?${q}`); return res.ok ? res.text() : res.status; };
  assert.deepEqual([await text('q=1'), await text('q=1&size=large'), await text('q=1&size=huge'), await text('q=1&size=constructor')], ['small', 'large', 404, 404]);
});

test('says when a newer version is out, and only that', async () => {
  let state;
  for (let i = 0; i < 30 && !state?.update; i++) {
    state = await (await fetch(`${BASE}/api/state`)).json();
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(state.update, '99.1');
  assert.match(state.version, /^\d+\.\d+(\.\d+)?$/);
  assert.ok(!JSON.stringify(state).includes('evil.example'), 'no address from outside reaches the page');
});

test('finds the crop the prices were set up for', async () => {
  const r = await (await fetch(`${BASE}/api/find/farm?vol=1`)).json();
  assert.equal(r.rows[0].id, 'T4_BURDOCK');
  assert.ok(Math.abs(r.rows[0].profit - r.rows[0].lines.reduce((s, l) => s + l.silver, 0)) < 1);
});

test('search and item lookup', async () => {
  const hits = await (await fetch(`${BASE}/api/search?text=broadsword%206.1`)).json();
  assert.equal(hits[0].id, 'T6_MAIN_SWORD@1');
  const it = await (await fetch(`${BASE}/api/item/T4_BURDOCK`)).json();
  assert.deepEqual(it.cells.map((c) => c.city), ['Brecilien', 'Bridgewatch', 'Caerleon', 'Fort Sterling', 'Lymhurst', 'Martlock', 'Thetford']);
  assert.equal(it.cells.find((c) => c.city === 'Lymhurst').ask, 500);
  assert.equal((await fetch(`${BASE}/api/item/NOPE`)).status, 404);
});

test('refuses other hosts, foreign pages and files outside the page folder', async () => {
  assert.equal((await raw({ path: '/api/state', headers: { host: 'evil.example' } })).status, 403);
  const json = { 'content-type': 'application/json' };
  const post = (headers) => raw({ path: '/api/settings', method: 'POST', headers }, '{"budget":1}');
  assert.equal((await post({ ...json, origin: 'http://evil.example' })).status, 403);
  assert.equal((await post(json)).status, 403);
  assert.equal((await post({ origin: BASE, 'content-type': 'text/plain' })).status, 403);
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/..%5cpackage.json', '/../src/server.js', '/../data/settings.json']) {
    assert.equal((await raw({ path: p })).status, 404, p);
  }
  assert.equal((await raw({ path: '/icon/..%2f..%2fpackage.png' })).status, 404);
  assert.equal((await fetch(`${BASE}/api/find/constructor`)).status, 404);
});

test('own prices: typed in, used, listed and removed', async () => {
  const json = { origin: BASE, 'content-type': 'application/json' };
  const post = async (path, body, headers = json) => { const r = await raw({ path, method: 'POST', headers }, JSON.stringify(body)); return { status: r.status, body: JSON.parse(r.text) }; };
  const mine = { side: 'ask', id: 'T4_BURDOCK', q: 1, city: 'Lymhurst', price: 400 };
  assert.equal((await post('/api/prices', { prices: [mine] }, { ...json, origin: 'http://evil.example' })).status, 403);
  assert.equal((await post('/api/prices', { prices: [{ ...mine, price: 'x' }] })).status, 400);
  assert.equal((await post('/api/prices', null)).status, 400);
  const saved = await post('/api/prices', { prices: [mine] });
  assert.deepEqual([saved.status, saved.body.own], [200, 1]);
  const row = (await (await fetch(`${BASE}/api/find/farm?vol=1&sell=order`)).json()).rows[0];
  assert.equal(row.lines.find((l) => l.ref?.side === 'list').ref.price, 399);
  const cell = (await (await fetch(`${BASE}/api/item/T4_BURDOCK`)).json()).cells.find((c) => c.city === 'Lymhurst');
  assert.deepEqual([cell.ask, cell.own], [400, ['ask']]);
  const [listed] = await (await fetch(`${BASE}/api/own`)).json();
  assert.deepEqual([listed.name, listed.price, listed.market], ['Crenellated Burdock', 400, 500]);
  assert.equal((await post('/api/prices/clear', {})).body.own, 0);
  assert.equal((await (await fetch(`${BASE}/api/item/T4_BURDOCK`)).json()).cells.find((c) => c.city === 'Lymhurst').ask, 500);
});

test('saves settings from its own page', async () => {
  const r = await raw({ path: '/api/settings', method: 'POST', headers: { origin: BASE, 'content-type': 'application/json' } }, '{"budget":1234567,"premium":false}');
  assert.equal(JSON.parse(r.text).settings.budget, 1_234_567);
  const saved = JSON.parse(await fs.readFile(path.join(dir, 'settings.json'), 'utf8'));
  assert.equal(saved.premium, false);
});

test('the plans, the alerts and the log answer, and a mistake changes nothing', async () => {
  const get = (p) => fetch(BASE + p).then((r) => r.json());
  const say = (p, body) => fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify(body) });
  const day = await get('/api/day?trips=1&wait=0');
  assert.ok(Array.isArray(day.steps) && Array.isArray(day.stops) && Array.isArray(day.looks));
  assert.ok(Array.isArray((await get('/api/trip?stops=1&wait=0')).trips));
  assert.ok(Array.isArray((await get('/api/next?goal=10&wait=0')).specs));
  assert.deepEqual(await get('/api/alerts'), []);
  const alert = { id: 'a1', kind: 'price', server: 'europe', item: 'T4_BURDOCK', when: 'below', amount: 600 };
  const list = await (await say('/api/alerts', { alerts: [alert] })).json();
  assert.deepEqual([list.length, list[0].name], [1, 'Crenellated Burdock']);
  assert.match((await get('/api/state')).news[0].text, /^For sale in Lymhurst for 500/);
  assert.equal((await say('/api/alerts', { alerts: [{ ...alert, amount: -1 }] })).status, 400);
  assert.equal((await get('/api/alerts')).length, 1);
  assert.equal((await say('/api/log', { id: 'x' })).status, 400);
  const log = await (await say('/api/log', { id: 'x', at: 5, name: 'Chests', spent: 0, earned: 100, done: true })).json();
  assert.deepEqual([log.total.count, log.total.profit], [1, 100]);
  assert.equal((await fetch(`${BASE}/api/log`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://evil.example' }, body: '{}' })).status, 403);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir, 'log.json'), 'utf8')).entries.map((e) => e.name), ['Chests']);
});

test('a backup goes out and comes back, and nothing else is taken for one', async () => {
  const get = (p) => fetch(BASE + p).then((r) => r.json());
  const say = (p, body, origin = BASE) => fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify(body) });
  await say('/api/settings', { budget: 777, hidden: ['T4_BAG'] });
  await say('/api/log', { id: 'keep', at: 5, name: 'Kept', spent: 0, earned: 1, done: true });
  const res = await fetch(`${BASE}/api/backup`);
  assert.match(res.headers.get('content-disposition'), /^attachment; filename="albion-profit-finder-\d{4}-\d\d-\d\d\.json"$/);
  const backup = await res.json();
  assert.equal(backup.folder, undefined, 'it does not say where the program stands');
  await say('/api/settings', { budget: 1, hidden: [] });
  await say('/api/log', { id: 'keep', gone: true });
  assert.equal((await say('/api/backup', { backup: { settings: {} } })).status, 400);
  assert.equal((await say('/api/backup', {})).status, 400, 'there is no copy from another folder here');
  assert.equal((await say('/api/backup', { backup }, 'http://evil.example')).status, 403);
  const state = await (await say('/api/backup', { backup })).json();
  assert.deepEqual([state.settings.budget, state.hidden.map((x) => x.name), state.found], [777, ["Adept's Bag"], null]);
  assert.ok((await get('/api/log')).entries.some((e) => e.name === 'Kept'));
});

test('how old a price is now, for the list of what to look at first', async () => {
  const get = (p) => fetch(BASE + p).then((r) => r.json());
  const [x, ...rest] = await get(`/api/ages?${new URLSearchParams([['of', 'ask|T4_BURDOCK|1|Lymhurst'], ['of', 'ask|T4_BURDOCK|9|Lymhurst'], ['of', 'constructor|T4_BURDOCK|1|Lymhurst'], ['of', 'bid|T4_BURDOCK|1|Lymhurst'], ['of', 'x']])}`);
  assert.deepEqual([x.key, x.price, x.fresh, rest], ['ask|T4_BURDOCK|1|Lymhurst', 500, true, []]);
});
