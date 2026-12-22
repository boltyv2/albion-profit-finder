// Looks for a newer version of this program on GitHub. It only reads the version number: downloading is up to the player.
import { USER_AGENT, VERSION } from './config.js';

const LATEST = process.env.UPDATE_URL || 'https://api.github.com/repos/boltyv2/albion-profit-finder/releases/latest';

/** "v1.2" as [1, 2, 0], or null when it is not a version. */
export function parts(text) {
  const m = /^v?(\d{1,4})\.(\d{1,4})(?:\.(\d{1,4}))?$/.exec(String(text));
  return m && [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
}

export function isNewer(a, b) {
  const [x, y] = [parts(a), parts(b)];
  if (!x || !y) return false;
  const k = x.findIndex((n, i) => n !== y[i]);
  return k >= 0 && x[k] > y[k];
}

/** "1.2.0" the way it is said: 1.2. */
export const short = (v) => parts(v).join('.').replace(/^(\d+\.\d+)\.0$/, '$1');

/** The newest version when it is newer than this one, otherwise null. Throws when GitHub cannot be reached. */
export async function findUpdate(have = VERSION) {
  const res = await fetch(LATEST, { headers: { 'user-agent': USER_AGENT, accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const { tag_name: tag } = await res.json();
  return isNewer(tag, have) ? short(tag) : null;
}
