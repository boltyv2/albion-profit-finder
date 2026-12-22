// Everything that talks to the Albion Online Data Project goes through here, so the
// project's limits (100 requests a minute, 300 per five minutes) hold for the whole program.
import { API_HOSTS, USER_AGENT } from './config.js';

const PER_MINUTE = 85;
const PER_FIVE_MINUTES = 280;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let sent = [];
let blockedUntil = 0;
let gate = Promise.resolve();

/** How long to wait before the next request is allowed. Exported for the tests. */
export function waitTime(times, now) {
  const inWindow = (ms) => times.filter((t) => now - t < ms);
  const minute = inWindow(60_000);
  const five = inWindow(300_000);
  let wait = 0;
  if (minute.length >= PER_MINUTE) wait = Math.max(wait, minute[minute.length - PER_MINUTE] + 60_000 - now);
  if (five.length >= PER_FIVE_MINUTES) wait = Math.max(wait, five[five.length - PER_FIVE_MINUTES] + 300_000 - now);
  return wait;
}

function takeTurn() {
  gate = gate.then(async () => {
    for (;;) {
      const now = Date.now();
      const wait = Math.max(waitTime(sent, now), blockedUntil - now);
      if (wait <= 0) break;
      await sleep(wait + 50);
    }
    sent.push(Date.now());
    if (sent.length > 600) sent = sent.slice(-300);
  });
  return gate;
}

export async function apiGet(server, path, tries = 3) {
  for (let attempt = 1; ; attempt++) {
    await takeTurn();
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
      blockedUntil = reset > Date.now() ? Math.min(reset, Date.now() + 300_000) : Date.now() + 60_000;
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
