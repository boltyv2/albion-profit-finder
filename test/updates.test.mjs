import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';

let answer = { status: 200, body: '{}' };
const github = http.createServer((req, res) => { res.statusCode = answer.status; res.end(answer.body); });
await new Promise((r) => github.listen(0, '127.0.0.1', r));
process.env.UPDATE_URL = `http://127.0.0.1:${github.address().port}`;
const { findUpdate, isNewer, parts, short } = await import('../src/updates.js');
const { VERSION } = await import('../src/config.js');
test.after(() => github.close());

test('versions are compared as numbers, not as text', () => {
  assert.ok(isNewer('v1.2', '1.1.0'));
  assert.ok(isNewer('v1.10', '1.9.0'));
  assert.ok(isNewer('v2.0', '1.99.9'));
  assert.ok(isNewer('v1.2.1', '1.2.0'));
  for (const [a, b] of [['v1.2', '1.2.0'], ['v1.1', '1.2.0'], ['v1.9', '1.10.0'], ['v0.9', '1.0.0']]) assert.ok(!isNewer(a, b), `${a} is not newer than ${b}`);
  assert.equal(short('v1.2'), '1.2');
  assert.equal(short('1.2.0'), '1.2');
  assert.equal(short('1.2.3'), '1.2.3');
  assert.equal(short('1.10.0'), '1.10');
});

test('anything that is not a version is ignored', async () => {
  for (const bad of ['', 'nightly', 'v1', 'v1.2-beta', '<b>9.9</b>', '1.2.3.4', null, undefined, 'v99999.1']) {
    assert.equal(parts(bad), null, String(bad));
    assert.ok(!isNewer(bad, '1.0.0'));
  }
  answer = { status: 200, body: JSON.stringify({ tag_name: '<img src=x>' }) };
  assert.equal(await findUpdate('1.0.0'), null);
  answer = { status: 200, body: '{}' };
  assert.equal(await findUpdate('1.0.0'), null);
});

test('finds a newer release, and stays quiet otherwise', async () => {
  answer = { status: 200, body: JSON.stringify({ tag_name: 'v1.3' }) };
  assert.equal(await findUpdate('1.2.0'), '1.3');
  assert.equal(await findUpdate('1.3.0'), null);
  assert.equal(await findUpdate('1.4.0'), null, 'a version that is not published yet');
  answer = { status: 403, body: 'rate limited' };
  await assert.rejects(findUpdate('1.0.0'), /403/);
});

test('the program knows its own version', async () => {
  assert.equal(VERSION, JSON.parse(await fs.readFile(path.resolve(import.meta.dirname, '../package.json'), 'utf8')).version);
  assert.ok(parts(VERSION));
});
