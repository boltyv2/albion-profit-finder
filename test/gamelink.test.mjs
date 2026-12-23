// Reading a character's name and specs from what the game server sends, with messages written the same way.
import assert from 'node:assert/strict';
import test from 'node:test';
import { GameLink, messages } from '../src/gamelink.js';
import { Connection } from '../src/photon.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { clean, save, takeSpecs } from '../src/settings.js';
import { Service } from '../src/service.js';
import { GameReader } from '../src/gameread.js';
import { levelsIn } from '../src/specread.js';
import { game } from './helpers.mjs';
import * as w from './photon-write.mjs';

const { order } = game.specs;
const at = (id) => order.findIndex(([x]) => x === id);
const GUID = '00112233445566778899aabbccddeeff';
const EU = '193.169.238.17';
const read = (feed, options = {}) => {
  const got = [];
  let odd = 0;
  const r = new GameReader({ order: () => order, onSpecs: (x) => got.push(x), onOdd: () => { odd++; }, ...options });
  feed((content, port = 50000, address = EU) => r.packet(address, port, content));
  return { got, odd };
};
const expected = ({ done, open, levels }) => Object.fromEntries([...done.map((i) => [i, 100]), ...open.map((i, k) => [i, levels[k]])].filter(([i, n]) => n && order[i][1]).map(([i, n]) => [order[i][0], n]).sort());
const sorted = (x) => Object.fromEntries(Object.entries(x).sort());

test('the board: numbers follow the order of the game file, and neighbours go both ways', () => {
  assert.equal(order.length, 704);
  assert.deepEqual([order[at('CRAFT_SWORDS')][1], order[at('CRAFT_WARRIOR')][1]], [1, 0]);
  assert.ok(order[at('CRAFT_SWORDS_SWORD')][2].includes(at('CRAFT_SWORDS')) && order[at('CRAFT_SWORDS')][2].includes(at('CRAFT_SWORDS_SWORD')));
  for (const n of game.specs.nodes) assert.ok(at(n.id) >= 0, n.id);
});

test('a login: the name and every level, for a new, a middling and a full character', () => {
  for (const [size, seed] of [[12, 3], [150, 5], [600, 9]]) {
    const me = w.character(order, size, seed);
    const { got } = read((send) => { send(w.packet(w.reliable(w.join('Rowan', GUID)))); for (const p of w.pieces(w.board(me), 1100)) send(p); });
    assert.equal(got.length, 1);
    assert.deepEqual([got[0].name, got[0].guid, got[0].server], ['Rowan', GUID, 'europe']);
    assert.deepEqual(sorted(got[0].levels), expected(me));
  }
});

test('pieces may come in any order, twice, or joined into one packet by Windows', () => {
  const me = w.character(order, 300, 2);
  const hello = w.packet(w.reliable(w.join('Rowan', GUID)));
  const parts = w.pieces(w.board(me), 120);
  assert.ok(parts.length > 5);
  for (const list of [[...parts].reverse(), parts.flatMap((p) => [p, p]), [Buffer.concat(parts)], [Buffer.concat([parts[1], parts[0]]), ...parts.slice(2)]]) {
    const { got } = read((send) => { send(hello); list.forEach((p) => send(p)); });
    assert.equal(got.length, 1);
    assert.deepEqual(sorted(got[0].levels), expected(me));
  }
  // With a piece missing there is nothing to go by.
  assert.equal(read((send) => { send(hello); parts.slice(1).forEach((p) => send(p)); }).got.length, 0);
});

test('two characters: each gets its own, also when the specs come before the name', () => {
  const [a, b] = [w.character(order, 80, 4), w.character(order, 80, 8)];
  const other = 'ffeeddccbbaa99887766554433221100';
  let now = 0;
  const { got } = read((send) => {
    send(w.packet(w.reliable(w.join('Rowan', GUID)), w.reliable(w.board(a))), 50001);
    now = 60_000;
    send(w.packet(w.reliable(w.board(b))), 50002);
  }, { now: () => now });
  assert.deepEqual(got.map((x) => x.name), ['Rowan']); // Nobody knows whose the second one is, so nobody gets it.
  const late = read((send) => { send(w.packet(w.reliable(w.board(b))), 50002, '5.45.187.4'); send(w.packet(w.reliable(w.join('Alt', other))), 50002, '5.45.187.4'); });
  assert.deepEqual(late.got.map((x) => [x.name, x.guid, x.server]), [['Alt', other, 'asia']]);
  assert.deepEqual(sorted(late.got[0].levels), expected(b));
});

test('after a patch the numbers have moved: that is noticed, and nothing is changed', () => {
  // New specs somewhere on the board move everything after them, which is sometimes only the last part.
  for (const by of [1, 2, 9]) for (const from of [0, at('CRAFT_BOWS'), at('CRAFT_SWORDS'), at('FARM_COOK')]) for (const [size, seed] of [[150, 5], [450, 6]]) {
    const me = w.character(order, size, seed);
    const move = (list) => list.map((i) => (i >= from ? i + by : i));
    const v = { 1: move(me.done), 2: move(me.open), 3: Buffer.from(me.levels) };
    assert.ok(levelsIn(v, order).odd?.length, `moved by ${by} from ${order[from][0]}, ${size} specs`);
  }
  const me = w.character(order, 100, 5);
  const { got, odd } = read((send) => send(w.packet(w.reliable(w.join('Rowan', GUID)), w.reliable(w.board({ ...me, done: me.done.map((i) => i + 1), open: me.open.map((i) => i + 1) })))));
  assert.deepEqual([got.length, odd], [0, 1]);
});

test('messages that only look like the board are not taken for one of another patch', () => {
  // What the game really sent: things around the player with the kind of item each is, and a list of buildings.
  for (const [a, b, c] of [[[107503, 121812, 121718], [3558, 3039, 3940], [4, 5, 6]], [[122259, 121269, 124078], [3705, 340, 3566], [1, 1, 1]], [[25692747, 25692776, 25692887, 25692896], [-28, -2, -72, -16], [1, 2, 3, 4]],
    [[1, 9, 30, 77], [200, 340, 480, 610], [4, 5, 6, 7]], [Array.from({ length: 40 }, (_, k) => 2700 + k * 7), [2600, 2601], [1, 2]]]) {
    assert.equal(levelsIn({ 1: a, 2: b, 3: c }, order), null, a.join(' '));
  }
});

test('everything else the server sends is passed over', () => {
  const me = w.character(order, 60, 5);
  const noise = [
    w.event(3, { 0: w.int(5), 1: w.bytes([1, 2, 3]) }), w.event(29, { 0: w.int(5), 1: w.text('Someone'), 2: w.shorts([1, 2, 3]), 3: w.bytes([4, 5, 6]) }),
    w.event(90, { 1: w.shorts([5, 9, 700, 12, 13]), 2: w.shorts([1, 2]), 3: w.bytes([1]) }), w.event(151, { 2: w.shorts([9000, 9001, 9002, 9003, 9004]), 3: w.bytes([1, 2, 3, 4, 200]) }),
    w.response(2, { 1: w.bytes([1, 2]), 2: w.text('No one') }), w.response(2, { 1: w.bytes(Array(16).fill(1)), 2: w.text('Refused'), 8: w.text('x') }, 1), Buffer.from([0xf3, 4, 1, 200, 1, 99]), Buffer.from([0xf3, 131, 1, 1]), Buffer.alloc(2),
  ];
  const { got, odd } = read((send) => {
    send(Buffer.alloc(3)); send(Buffer.from([0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 9, 9]));
    for (const m of noise) send(w.packet(w.reliable(m)));
    send(w.packet(w.reliable(w.join('Rowan', GUID)), ...noise.map(w.reliable), w.reliable(w.board(me))));
  });
  assert.deepEqual([got.length, got[0]?.name, odd], [1, 'Rowan', 0]);
  // And a mess of random bytes never stops it.
  let r = 7;
  const line = new Connection({ onEvent() {}, onResponse() {} });
  for (let k = 0; k < 3000; k++) line.feed(w.packet(w.reliable(Buffer.from(Array.from({ length: 5 + k % 90 }, (_, i) => (i === 1 ? 4 - k % 2 : (r = (r * 16807) % 2147483647) & 255))))));
});

test('the global discount factor comes with every greeting, and only a sensible one counts', () => {
  const seen = (factor, address) => { const got = []; read((send) => send(w.packet(w.reliable(w.join('Rowan', GUID, factor))), 50000, address), { onFactor: (x) => got.push(x) }); return got; };
  assert.deepEqual(seen(11_560, EU), [{ factor: 1.156, server: 'europe' }]);
  assert.deepEqual(seen(9_870, '5.188.125.9'), [{ factor: 0.987, server: 'americas' }]);
  for (const odd of [0, 12, 5_000_000, -11_560]) assert.deepEqual(seen(odd, EU), []);
  assert.deepEqual(seen(11_560, '10.0.0.1'), []); // Through a VPN nobody can tell which server it is.
});

test('the factor goes into the settings, but not when prices come from another server', async () => {
  const service = new Service();
  service.settings = clean({ server: 'europe' });
  const saved = [];
  service.setSettings = async (x) => { saved.push(x); service.settings = clean(x, service.settings); };
  await service.takeFactor({ factor: 1.2, server: 'asia' });
  assert.equal(saved.length, 0);
  await service.takeFactor({ factor: 1.2, server: 'europe' });
  assert.deepEqual([service.settings.silverFactor, service.settings.factorRead.server, service.read.changed > 0], [1.2, 'europe', true]);
  // The same again in the next zone is no news. After a day the date is brought up to date.
  await service.takeFactor({ factor: 1.2, server: 'europe' });
  assert.equal(saved.length, 1);
  service.settings.factorRead.at -= 90_000_000;
  await service.takeFactor({ factor: 1.2, server: 'europe' });
  assert.equal(saved.length, 2);
  assert.deepEqual(clean({ factorRead: { server: 'moon', at: 5 } }).factorRead, null);
});

test('the specs go to the character they belong to', () => {
  const from = (name, guid, extra = {}) => ({ name, guid, server: 'europe', levels: { CRAFT_SWORDS: 50 }, ...extra });
  const other = 'ffeeddccbbaa99887766554433221100';
  // Nobody yet: a new one, and its specs count from now on.
  let s = clean(takeSpecs(clean({}), from('Rowan', GUID), 1000));
  assert.deepEqual(s.characters, [{ id: '001122334455', name: 'Rowan', levels: { CRAFT_SWORDS: 50 }, points: {}, guid: GUID, server: 'europe', readAt: 1000 }]);
  assert.equal(s.character, '001122334455');
  // Another one is added, and does not take over as the one that counts.
  s = clean(takeSpecs(s, from('Alt', other), 2000), s);
  assert.deepEqual([s.characters.map((x) => x.name), s.character], [['Rowan', 'Alt'], '001122334455']);
  // The same again, under a name of the player's own.
  s = clean({ characters: s.characters.map((x) => (x.guid === GUID ? { ...x, name: 'Crafter' } : x)) }, s);
  s = clean(takeSpecs(s, from('Rowan', GUID, { levels: { CRAFT_AXES: 7 } }), 3000), s);
  assert.deepEqual(s.characters.map((x) => [x.name, x.levels, x.readAt]), [['Crafter', { CRAFT_AXES: 7 }, 3000], ['Alt', { CRAFT_SWORDS: 50 }, 2000]]);
  // Typed in by hand before: found by its name. One without a name or levels is simply filled in.
  const typed = clean({ characters: [{ id: 'a', name: 'rowan', levels: { CRAFT_BOWS: 3 }, points: { sword: 5 } }, { id: 'b', name: '' }] });
  assert.deepEqual(clean(takeSpecs(typed, from('Rowan', GUID), 1), typed).characters.map((x) => [x.id, x.name, x.levels, x.points]), [['a', 'rowan', { CRAFT_SWORDS: 50 }, {}], ['b', '', {}, {}]]);
  assert.deepEqual(clean(takeSpecs(clean({ characters: [{ id: 'first', name: '' }] }), from('Rowan', GUID), 1)).characters.map((x) => [x.id, x.name]), [['first', 'Rowan']]);
});

test('settings that are saved many times at once end up whole, with the last on top', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'apf-'));
  const file = path.join(dir, 'settings.json');
  await Promise.all(Array.from({ length: 40 }, (_, k) => save({ k, filling: 'x'.repeat(k % 2 ? 200_000 : 10) }, file)));
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).k, 39);
  assert.deepEqual(await fs.readdir(dir), ['settings.json']);
  await fs.rm(dir, { recursive: true });
});

test('what the helper writes is cut up right, however it arrives', () => {
  const message = (kind, body) => { const b = Buffer.alloc(5); b.writeUInt32LE(body.length + 1); b[4] = kind; return Buffer.concat([b, body]); };
  const all = Buffer.concat([message(2, Buffer.from('listening 1')), message(1, Buffer.alloc(300, 7)), message(1, Buffer.from([1]))]);
  for (const size of [1, 3, 64, 1000]) {
    const got = [];
    const take = messages((kind, body) => got.push([kind, body.length]));
    for (let k = 0; k < all.length; k += size) take(all.subarray(k, k + size));
    assert.deepEqual(got, [[2, 11], [1, 300], [1, 1]]);
  }
});

test('the helper: listening, no driver, not there, and stopped with the program', async () => {
  const until = async (ok) => { for (let k = 0; k < 100 && !ok(); k++) await new Promise((r) => setTimeout(r, 50)); };
  const link = (script, helper = process.execPath) => new GameLink({ order: () => order, onSpecs() {}, onOdd() {}, helper, args: ['-e', script] });
  const says = "const b=Buffer.from('listening 2');const h=Buffer.alloc(5);h.writeUInt32LE(b.length+1);h[4]=2;process.stdout.write(Buffer.concat([h,b]));process.stdin.resume();";
  const a = link(says);
  a.start();
  await until(() => a.status === 'listening');
  assert.equal(a.status, 'listening');
  // It says `playing` only as long as the game really sends something.
  Object.assign(a, { status: 'playing', heard: Date.now() });
  assert.equal(a.doing, 'playing');
  a.heard -= 61_000;
  assert.equal(a.doing, 'listening');
  const { child } = a;
  a.stop();
  await until(() => child.exitCode !== null || child.signalCode !== null);
  assert.ok(child.exitCode !== null || child.signalCode !== null);
  assert.equal(a.status, 'off');
  // A login through a stand-in for the helper: the factor and the specs both arrive.
  const me = w.character(order, 200, 5);
  const frames = [w.packet(w.reliable(w.join('Rowan', GUID))), ...w.pieces(w.board(me), 1000)].map((p) => {
    const head = Buffer.alloc(11);
    head.writeUInt32LE(p.length + 7);
    head[4] = 1;
    Buffer.from([193, 169, 238, 17, 0xc3, 0x50]).copy(head, 5);
    return Buffer.concat([head, p]);
  });
  const got = [];
  const play = new GameLink({ order: () => order, onSpecs: (x) => got.push(x.name), onFactor: (x) => got.push(x.factor), onOdd() {}, helper: process.execPath, args: ['-e', `process.stdout.write(Buffer.from('${Buffer.concat(frames).toString('base64')}','base64'));process.stdin.resume()`] });
  play.start();
  await until(() => got.length === 2);
  play.stop();
  assert.deepEqual(got, [1.156, 'Rowan']);
  const b = link('process.exit(3)');
  b.start();
  await until(() => b.status === 'nodriver');
  assert.equal(b.status, 'nodriver');
  const c = link('', 'C:/not/there.exe');
  c.start();
  assert.equal(c.status, 'missing');
});
