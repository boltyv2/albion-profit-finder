// The copy of everything that is the player's own, and what a new folder does with it.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'apf-'));
process.env.DATA_DIR = path.join(dir, 'data');
delete process.env.BACKUP_DIR;
const { Backup, readBackup } = await import('../src/backup.js');
const home = path.join(dir, 'home');
const mine = { settings: { budget: 7 }, log: { entries: [{ id: 'a' }], trades: [] }, alerts: [], prices: { europe: [{ id: 'x' }], mars: [1] } };
const read = async (name) => JSON.parse(await fs.readFile(path.join(home, name), 'utf8'));
test.after(() => fs.rm(dir, { recursive: true, force: true }));

test('a backup is known by its shape, and everything else is refused', () => {
  const made = new Backup(() => mine, home).make(5);
  const b = readBackup(JSON.parse(JSON.stringify(made)));
  assert.deepEqual([b.settings, b.log.entries.length, b.at, b.prices], [{ budget: 7 }, 1, 5, { europe: [{ id: 'x' }] }]);
  for (const bad of [null, 'text', [], {}, { app: 'other', settings: {} }, { app: 'albion-profit-finder' }, { app: 'albion-profit-finder', settings: [] }]) assert.equal(readBackup(bad), null);
  assert.deepEqual(readBackup({ app: 'albion-profit-finder', settings: {}, log: 'x', alerts: 4, prices: null }).log, { entries: [], trades: [] });
});

test('a new folder finds the copy, leaves it alone until it is told what to do, and never throws it away', async () => {
  await new Backup(() => mine, home).save();
  const fresh = new Backup(() => ({ ...mine, settings: { budget: 1 } }), home);
  await fresh.start();
  assert.equal(fresh.found.settings.budget, 7);
  fresh.soon();
  assert.equal(fresh.timer, undefined, 'nothing is written while it may still be wanted');
  await fresh.decided();
  clearTimeout(fresh.timer);
  await fresh.save();
  assert.deepEqual([(await read('backup.json')).settings.budget, (await read('backup-before.json')).settings.budget, fresh.found], [1, 7, null]);
});

test('a folder that is in use asks nothing, and keeps what another folder had', async () => {
  await fs.mkdir(process.env.DATA_DIR, { recursive: true });
  await fs.writeFile(path.join(process.env.DATA_DIR, 'settings.json'), '{}');
  await fs.writeFile(path.join(home, 'backup.json'), JSON.stringify({ app: 'albion-profit-finder', folder: 'C:\\Elsewhere', at: 1, settings: { budget: 99 } }));
  const b = new Backup(() => mine, home);
  await b.start();
  clearTimeout(b.timer);
  assert.equal(b.found, null);
  await b.save();
  assert.deepEqual([(await read('backup.json')).settings.budget, (await read('backup-before.json')).settings.budget], [7, 99]);
});

test('a program that was told where its data goes keeps no copy elsewhere', async () => {
  const b = new Backup(() => mine);
  assert.equal(b.home, null);
  await b.start();
  b.soon();
  assert.deepEqual([b.found, b.timer], [null, undefined]);
});
