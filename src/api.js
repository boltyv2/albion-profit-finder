// Everything that talks to the Albion Online Data Project goes through here, so the
// project's limits (100 requests a minute, 300 per five minutes) hold for the whole program.
import { API_HOSTS, USER_AGENT } from './config.js';

// What someone is waiting for may use nearly all of that. Filling the price tables in the background stops earlier,
// so a search finds room even while everything is being fetched.
export const SOON = { minute: 92, five: 285 };
export const LATER = { minute: 70, five: 235 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** How long to wait before the next request is allowed. */
export function waitTime(times, now, { minute: perMinute, five: perFive } = SOON) {
  const inWindow = (ms) => times.filter((t) => now - t < ms);
  const minute = inWindow(60_000);
  const five = inWindow(300_000);
  let wait = 0;
  if (minute.length >= perMinute) wait = Math.max(wait, minute[minute.length - perMinute] + 60_000 - now);
  if (five.length >= perFive) wait = Math.max(wait, five[five.length - perFive] + 300_000 - now);
  return wait;
}

/** Hands out the turns to ask the API. Each kind has a queue of its own, so nobody stands behind a long download. */
export class Turns {
  constructor({ now = Date.now, pause = sleep } = {}) {
    this.now = now;
    this.pause = pause;
    this.sent = [];
    this.blockedUntil = 0;
    this.queues = new Map();
  }

  /** Milliseconds until this kind may ask again. */
  left(kind) {
    return Math.max(0, waitTime(this.sent, this.now(), kind), this.blockedUntil - this.now());
  }

  take(kind) {
    const turn = (this.queues.get(kind) || Promise.resolve()).then(async () => {
      for (let wait = this.left(kind); wait > 0; wait = this.left(kind)) await this.pause(wait + 50);
      this.sent.push(this.now());
      if (this.sent.length > 600) this.sent = this.sent.slice(-300);
    });
    this.queues.set(kind, turn);
    return turn;
  }
}

const turns = new Turns();
/** Seconds the price service makes this kind of request wait right now. */
export const busyFor = (kind) => Math.ceil(turns.left(kind) / 1000);

export async function apiGet(server, path, { tries = 3, kind = LATER } = {}) {
  for (let attempt = 1; ; attempt++) {
    await turns.take(kind);
    let res;
    try {
      res = await fetch(`${API_HOSTS[server]}/api/v2/stats/${path}`, {
        headers: { 'user-agent': USER_AGENT, 'accept-encoding': 'gzip, deflate, br' },
        signal: AbortSignal.timeout(60_000),
      });
      if (res.ok) return await res.json();
    } catch (err) {
      if (attempt >= tries) throw new Error(`Could not reach the price API (${err.cause?.code || err.name})`);
      await sleep(1500 * attempt);
      continue;
    }
    if (res.status === 429) {
      const reset = Number(res.headers.get('ratelimit-reset')) * 1000;
      turns.blockedUntil = reset > Date.now() ? Math.min(reset, Date.now() + 300_000) : Date.now() + 60_000;
    } else if (res.status < 500 || attempt >= tries) {
      throw new Error(`The price API answered ${res.status}`);
    } else {
      await sleep(1500 * attempt);
    }
    if (attempt >= tries) throw new Error(`The price API answered ${res.status}`);
  }
}

/** Splits ids into comma-separated lists that keep the address under the API's 4,096 characters. */
export function chunkIds(ids, max = 3600) {
  const out = [];
  let cur = [];
  let len = 0;
  for (const id of ids) {
    if (cur.length && len + id.length + 1 > max) {
      out.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(id);
    len += id.length + 1;
  }
  if (cur.length) out.push(cur);
  return out;
}

export async function eachLimit(jobs, limit, run) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, async () => {
    while (next < jobs.length) await run(jobs[next++]);
  }));
}
