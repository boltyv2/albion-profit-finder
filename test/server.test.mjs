import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { game } from './helpers.mjs';
import { GAME_FILE } from '../src/gamedata.js';
import { Market } from '../src/market.js';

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
  const head = Buffer.from(JSON.stringify({ key: m.key, pricesAt: m.pricesAt, historyAt: m.historyAt, gold: null, festivities: [] }));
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
