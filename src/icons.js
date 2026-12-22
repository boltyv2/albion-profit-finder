// Item pictures from the game's own render service, kept on disk after the first time.
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, USER_AGENT } from './config.js';

const DIR = path.join(DATA_DIR, 'icons');
const waiting = [];
const inFlight = new Map();
let active = 0;

async function slot() {
  if (active >= 8) await new Promise((r) => waiting.push(r));
  active++;
}
function done() {
  active--;
  waiting.shift()?.();
}

export async function icon(id, quality) {
  if (!/^[A-Z0-9_]{2,80}(@\d)?$/i.test(id) || !/^[1-5]$/.test(quality)) return null;
  const file = path.join(DIR, `${id}.${quality}.png`);
  try {
    return await fs.readFile(file);
  } catch { /* Not here yet. */ }
  if (!inFlight.has(file)) {
    inFlight.set(file, (async () => {
      await slot();
      try {
        const res = await fetch(`https://render.albiononline.com/v1/item/${encodeURIComponent(id)}.png?quality=${quality}&size=64`, {
          headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok || !/^image\//.test(res.headers.get('content-type') || '')) return null;
        const data = Buffer.from(await res.arrayBuffer());
        await fs.mkdir(DIR, { recursive: true });
        await fs.writeFile(file, data);
        return data;
      } catch {
        return null;
      } finally {
        done();
        inFlight.delete(file);
      }
    })());
  }
  return inFlight.get(file);
}
