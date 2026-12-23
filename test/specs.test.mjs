// Destiny Board levels: what they are worth for each item, and that they reach every page that uses focus.
import assert from 'node:assert/strict';
import test from 'node:test';
import { focusEach, pointsFrom } from '../public/calc.js';
import { find as farm } from '../src/finders/farm.js';
import { manual } from '../src/manual.js';
import { characterOf, clean, migrate } from '../src/settings.js';
import { board, compileSpecs } from '../src/specs.js';
import { game, market, near, pricing, settings } from './helpers.mjs';

const recipe = (id) => game.recipes.find((r) => r.out === id && r.focus);
const setOf = (id) => Object.fromEntries(game.specs.sets[recipe(id).spec]);
const as = (levels, points = {}) => ({ characters: [{ id: 'a', name: '', levels, points }], character: 'a' });
const points = (id, levels) => pricing(market(), as(levels)).focusPoints(recipe(id).spec, recipe(id).cat);

test('refining: 30 for every tier\'s spec, and 250 more for the tier itself', () => {
  assert.deepEqual(setOf('T5_METALBAR'), { CRAFT_REFINE_ORE_T4: 30, CRAFT_REFINE_ORE_T5: 280, CRAFT_REFINE_ORE_T6: 30, CRAFT_REFINE_ORE_T7: 30, CRAFT_REFINE_ORE_T8: 30 });
  // The enchanted bar is the same work, and another resource is not.
  assert.equal(recipe('T5_METALBAR_LEVEL1@1').spec, recipe('T5_METALBAR').spec);
  assert.equal(points('T5_PLANKS', { CRAFT_REFINE_ORE_T5: 100 }), 0);
  // Everything at 100 is 40,000 points, a sixteenth of the focus.
  const all = Object.fromEntries([4, 5, 6, 7, 8].map((t) => [`CRAFT_REFINE_ORE_T${t}`, 100]));
  assert.equal(points('T8_METALBAR', all), 40_000);
  near(assert, focusEach(1, 40_000, game.constants.focusBase), 1 / 16, 0.0001);
});

test('gear: the craft counts for all of it, a spec mostly for its own item, and artefacts give the others half', () => {
  assert.equal(points('T4_MAIN_SWORD', { CRAFT_SWORDS: 100 }), 3000);
  assert.equal(points('T8_2H_CLAYMORE@3', { CRAFT_SWORDS: 100 }), 3000);
  assert.equal(points('T4_MAIN_SWORD', { CRAFT_SWORDS_SWORD: 100 }), 28_000);
  assert.equal(points('T4_MAIN_SWORD', { CRAFT_SWORDS_CLAYMORE: 100 }), 3000);
  assert.equal(points('T4_MAIN_SWORD', { CRAFT_SWORDS_HELL: 100 }), 1500);
  assert.equal(points('T6_2H_CLEAVER_HELL', { CRAFT_SWORDS_HELL: 100 }), 26_500);
  // A crystal weapon helps every weapon of its forge a little, but not those of another.
  near(assert, points('T4_MAIN_SWORD', { CRAFT_AXES_CRYSTAL: 100 }), 215, 0.01);
  assert.equal(points('T4_2H_BOW', { CRAFT_AXES_CRYSTAL: 100 }), 0);
  assert.equal(points('T4_BAG', { CRAFT_BAG: 100, CRAFT_BAG_BAG: 100, CRAFT_BAG_INSIGHT: 100 }), 40_000);
});

test('everything from tier 4 that takes focus has its specs, except mounts, which have none in the game', () => {
  const without = game.recipes.filter((r) => r.focus && r.spec === undefined && r.group !== 'mounts' && !/^T[1-3]_|_PROTOTYPE/.test(r.out)).map((r) => r.out);
  assert.deepEqual(without, []);
  assert.deepEqual(game.farm.filter((f) => f.focus && f.spec === undefined).map((f) => f.id), []);
});

test('levels lower the focus of a craft, on the crafting pages and in manual crafting', () => {
  const s = as({ CRAFT_REFINE_ORE_T4: 100 });
  const r = recipe('T4_METALBAR');
  const p = pricing(market(), s);
  near(assert, p.focusCost(r.focus, r.spec, r.cat), r.focus / 2 ** 2.8, 0.05);
  assert.equal(pricing(market()).focusCost(r.focus, r.spec, r.cat), r.focus);
  assert.equal(manual({ game, market: market(), settings: settings(s) }, 'T4_METALBAR').specs, 28_000);
});

test('farming: 100 a level for all crops and 200 more for the crop itself', () => {
  const f = game.farm.find((x) => x.id === 'T1_FARM_CARROT_SEED');
  const set = game.specs.sets[f.spec];
  assert.equal(pointsFrom(set, { FARM_CROPS: 50, FARM_CROPS_CARROT: 50, FARM_CROPS_BEAN: 100, FARM_HERBS: 100 }), 15_000);
  assert.equal(typeof farm, 'function');
});

test('the board holds every spec once, and each one of an item shows what that item saves', () => {
  const { branches, perPoint } = board(game);
  assert.equal(perPoint, game.constants.focusBase);
  assert.deepEqual(branches.map((b) => b.name), ["Warrior's Forge", "Hunter's Lodge", "Mage's Tower", 'Toolmaker', 'Refining', 'Cooking and brewing', 'Farming']);
  const nodes = branches.flatMap((b) => b.groups.flatMap((g) => g.nodes));
  assert.equal(nodes.length, game.specs.nodes.length);
  assert.equal(new Set(nodes.map((n) => n.id)).size, nodes.length);
  const swords = branches[0].groups.find((g) => g.id === 'CRAFT_SWORDS');
  assert.deepEqual([swords.name, swords.nodes[0].id, swords.nodes[0].main, swords.nodes[0].set], ['Sword Crafter', 'CRAFT_SWORDS', true, null]);
  // Siege banners take no focus themselves, so that spec only helps with siege hammers.
  assert.deepEqual(nodes.filter((x) => !x.main && !x.set?.some(([id, each]) => id === x.id && each >= 200)).map((x) => x.id), ['CRAFT_TOOL_SIEGEHAMMER_SIEGEBANNER']);
  assert.deepEqual(branches[4].groups.map((g) => [g.name, g.nodes.length]), [['Fiber Weaver', 5], ['Hide Tanner', 5], ['Ore Smelter', 5], ['Stone Cutter', 5], ['Wood Planer', 5]]);
});

test('a spec the game adds later gets a readable name', () => {
  const raw = { achievements: { achievement: [], templateachievement: { '@id': 'CRAFT_NEW_THING', '@usetemplate': 'CRAFT_BASE', '@subcategorylocatag': '@ACHIEVEMENT_SUBCATEGORY_CRAFT_TOOL', '@itemforsprite': 'T8_BAG', baserewards: { bonus: { '@type': 'craftingfocuscostreduction', '@bonus': '0.3', '@mintier': '4', '@maxtier': '8', itempattern: { '@pattern': 'T?_THING*' } } } } } };
  const recipes = [{ out: 'T4_THING@2', focus: 10 }, { out: 'T3_THING', focus: 10 }];
  const { nodes, sets } = compileSpecs(raw, recipes, []);
  assert.equal(nodes[0].name, 'New thing');
  assert.deepEqual([sets, recipes[0].spec, recipes[1].spec], [[[['CRAFT_NEW_THING', 30]]], 0, undefined]);
});

test('settings keep sane levels, and always point at a character that exists', () => {
  const s = clean({ character: 'gone', characters: [{ id: 'a', name: ' Main\n one ', levels: { CRAFT_SWORDS: '40', CRAFT_AXES: 900, CRAFT_BOWS: 0, 'x y': 5, __proto__: 3 }, points: { sword: 1200, 'a b': 1 } }, { id: 'b' }, { id: 'b' }, { id: 'Not ok' }] });
  assert.deepEqual(s.characters, [{ id: 'a', name: 'Main one', levels: { CRAFT_SWORDS: 40, CRAFT_AXES: 100 }, points: { sword: 1200 } }, { id: 'b', name: '', levels: {}, points: {} }]);
  assert.equal(s.character, 'a');
  assert.equal(characterOf(clean({ character: 'b' }, s)).id, 'b');
  assert.equal(clean({ characters: [] }, s).character, '');
});

test('points typed in with version 1.3 still count, until there are levels for that item', () => {
  const s = clean(migrate({ server: 'asia', specs: { sword: 10_000, ore: 5000 } }));
  assert.deepEqual(s.characters.map((x) => x.points), [{ sword: 10_000, ore: 5000 }]);
  const cost = (x, id) => pricing(market(), x).focusCost(100, recipe(id).spec, recipe(id).cat);
  near(assert, cost(s, 'T4_MAIN_SWORD'), 50, 0.1);
  s.characters[0].levels = { CRAFT_SWORDS: 10 };
  near(assert, cost(s, 'T4_MAIN_SWORD'), 100 / 2 ** 0.03, 0.01);
  near(assert, cost(s, 'T4_METALBAR'), 100 / 2 ** 0.5, 0.05);
  assert.deepEqual(clean(migrate({ specs: {} })).characters, []);
});
