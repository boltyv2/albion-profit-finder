// A small file of the player's own, written in one piece so that it is never half there.
import fs from 'node:fs/promises';
import path from 'node:path';

export class JsonFile {
  constructor(file) {
    this.file = file;
    this.saving = Promise.resolve();
  }

  /** What was saved, or null when there is nothing or it cannot be read. */
  async load() {
    try {
      return JSON.parse(await fs.readFile(this.file, 'utf8'));
    } catch {
      return null;
    }
  }

  save(data) {
    const text = JSON.stringify(data, null, 1);
    this.saving = this.saving.catch(() => {}).then(async () => {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      await fs.writeFile(`${this.file}.tmp`, text);
      await fs.rename(`${this.file}.tmp`, this.file);
    });
    return this.saving;
  }
}
