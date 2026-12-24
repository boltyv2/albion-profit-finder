// One file with everything that is the player's own: settings, log, alerts and own prices. A copy is kept outside the folder of the
// program, so that a new version that is unpacked somewhere else can bring it all back.
import fs from 'node:fs/promises';
import path from 'node:path';
import { API_HOSTS, DATA_DIR, ROOT, VERSION } from './config.js';

const APP = 'albion-profit-finder';
const SOON = 5000; // Several changes shortly after each other are written down once.
// A program that is told where its data goes, as the tests do, keeps no copy elsewhere unless it is told where as well.
const HOME = process.env.BACKUP_DIR || (process.env.DATA_DIR || !process.env.APPDATA ? null : path.join(process.env.APPDATA, 'Albion Profit Finder'));

const list = (x) => (Array.isArray(x) ? x : []);

/** A backup in a known shape, or null when the file is something else. What is inside is checked by whoever takes it in. */
export function readBackup(x) {
  if (!x || typeof x !== 'object' || x.app !== APP || !x.settings || typeof x.settings !== 'object' || Array.isArray(x.settings)) return null;
  const prices = Object.fromEntries(Object.keys(API_HOSTS).map((s) => [s, list(x.prices?.[s])]).filter(([, some]) => some.length));
  return { settings: x.settings, log: { entries: list(x.log?.entries), trades: list(x.log?.trades) }, alerts: list(x.alerts), prices, at: Number(x.at) || 0, folder: typeof x.folder === 'string' ? x.folder : '' };
}

export class Backup {
  /** `collect` gives { settings, log, alerts, prices } as they are now. */
  constructor(collect, home = HOME) {
    this.collect = collect;
    this.home = home;
    this.found = null; // The copy of another folder, while the player has not said what to do with it.
    this.saving = Promise.resolve();
  }

  make(now = Date.now()) {
    return { app: APP, version: VERSION, at: now, folder: ROOT, ...this.collect() };
  }

  file(name = 'backup') { return path.join(this.home, `${name}.json`); }

  /** Called when the program starts. A folder without settings is new, and then there may be a copy from the one before. */
  async start() {
    if (!this.home) return;
    const known = await fs.access(path.join(DATA_DIR, 'settings.json')).then(() => true, () => false);
    if (known) { this.soon(); return; }
    this.found = readBackup(await fs.readFile(this.file(), 'utf8').then(JSON.parse).catch(() => null));
  }

  /** The player has said what to do with the copy that was found. Either way it stays on the disk, under another name. */
  async decided() {
    if (!this.found) return;
    this.found = null;
    await fs.copyFile(this.file(), this.file('backup-before')).catch(() => {});
    this.soon();
  }

  /** Something changed, so the copy is made again in a moment. Not while it may still be wanted. */
  soon() {
    if (!this.home || this.found) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save().catch((err) => console.warn(`Backup: ${err.message}`)), SOON);
    this.timer.unref();
  }

  save() {
    this.saving = this.saving.catch(() => {}).then(async () => {
      await fs.mkdir(this.home, { recursive: true });
      const old = readBackup(await fs.readFile(this.file(), 'utf8').then(JSON.parse).catch(() => null));
      // Two copies of the program in use: what the other one had is not lost.
      if (old?.folder && old.folder !== ROOT) await fs.copyFile(this.file(), this.file('backup-before'));
      await fs.writeFile(this.file('backup.tmp'), JSON.stringify(this.make()));
      await fs.rename(this.file('backup.tmp'), this.file());
    });
    return this.saving;
  }
}
