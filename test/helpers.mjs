import * as gamedata from '../src/gamedata.js';
import { Market } from '../src/market.js';
import { indexGame, Pricing } from '../src/pricing.js';
import { DEFAULTS } from '../src/settings.js';

export const game = indexGame((await gamedata.load()) || (await gamedata.build()));
export const NOW = Date.UTC(2026, 11, 22, 18, 0);
export const market = () => new Market(game.items.map((i) => i.id));
export const settings = (extra = {}) => ({ ...structuredClone(DEFAULTS), ...extra });
export const pricing = (m, extra, opts) => new Pricing(game, m, settings(extra), { now: NOW, ...opts });
export const near = (assert, a, b, tolerance = 0.01) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not within ${tolerance} of ${b}`);
export const item = (id) => game.byId.get(id);
