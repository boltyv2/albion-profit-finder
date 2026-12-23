// Turns Albion's own data files into one compact file the finders can use.
// Source: the community dump of the game client's data files (ao-data/ao-bin-dumps).
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CLUSTER_CITY, CLUSTER_REST, DATA_DIR, USER_AGENT } from './config.js';
import { compileSpecs } from './specs.js';

const RAW = 'https://raw.githubusercontent.com/ao-data/ao-bin-dumps/master/';
const COMMITS = 'https://api.github.com/repos/ao-data/ao-bin-dumps/commits?per_page=1';
const FILES = {
  items: 'items.json',
  names: 'formatted/items.json',
  crafting: 'craftingmodifiers.json',
  farming: 'farmingmodifiers.json',
  settings: 'gamedata.json',
  loot: 'loot.json',
  buildings: 'buildings.json',
  festivities: 'festivities.json',
  hideouts: 'hideouts.json',
  world: 'cluster/world.json',
  specs: 'achievements.json',
  // The same once more, because only this one keeps the order. The game numbers the specs by it.
  specOrder: 'achievements.xml',
};

// Bump when the compiled shape changes, so an old game.json is rebuilt.
export const FORMAT = 5;
export const GAME_FILE = path.join(DATA_DIR, 'game.json');

const list = (x) => (x === undefined || x === null ? [] : Array.isArray(x) ? x : [x]);
const num = (x, fallback = 0) => (x === undefined || x === '' ? fallback : Number(x));
const round = (x, d = 4) => Number(x.toFixed(d));
const share = (weights) => { const sum = weights.reduce((s, w) => s + w, 0); return weights.map((w) => round(w / sum, 6)); };

const KINDS = new Set(['weapon', 'equipmentitem', 'transformationweapon', 'simpleitem',
  'consumableitem', 'farmableitem', 'mount', 'journalitem']);
const NOT_TRADED = /^(UNIQUE_|TREASURE_|SKIN)|^QUESTITEM_(?!TOKEN_ROYAL)|NONTRADABLE|TUTORIAL|VANITY|_TEST/;
const GEAR_KINDS = new Set(['weapon', 'equipmentitem', 'transformationweapon']);
// How the file name of a zone spells its biome.
const BIOMES = { SW: 'Swamp', FR: 'Forest', ST: 'Steppe', HL: 'Highland', MN: 'Mountain' };
const FRAGMENT = /^T\d_(RUNE|SOUL|RELIC|SHARD_AVALONIAN)$/;

/** Average of a loot amount such as "3-6". */
export function averageAmount(text) {
  const parts = String(text ?? '1').split('-').map(Number);
  return parts.length === 2 ? (parts[0] + parts[1]) / 2 : parts[0];
}

export function compile(raw) {
  const source = raw.items.items;
  const base = new Map();
  for (const kind of Object.keys(source)) {
    for (const it of list(source[kind])) {
      if (it && typeof it === 'object' && it['@uniquename']) base.set(it['@uniquename'], { ...it, kind });
    }
  }
  const names = new Map();
  for (const n of raw.names) names.set(n.UniqueName, n.LocalizedNames?.['EN-US'] || null);

  // The files say "T4_METALBAR_LEVEL1" with enchantment 1; the market calls it "T4_METALBAR_LEVEL1@1".
  const marketId = (name, ench = 0) => {
    const level = Number(ench) || Number(/_LEVEL(\d)$/.exec(name)?.[1]) || 0;
    if (level && names.has(`${name}@${level}`)) return `${name}@${level}`;
    return name;
  };
  const split = (id) => {
    const m = /^(.*)@(\d)$/.exec(id);
    return m ? [m[1], Number(m[2])] : [id, Number(/_LEVEL(\d)$/.exec(id)?.[1]) || 0];
  };

  const refining = new Set(list(raw.crafting.craftingmodifiers.refiningcategory.item).map((x) => x['@category']));

  // Every recipe of an item, at the enchantment level the market id stands for.
  const rawRecipes = (id) => {
    const [name, ench] = split(id);
    const it = base.get(name);
    if (!it) return [];
    if (ench && !/_LEVEL\d$/.test(name)) {
      const e = list(it.enchantments?.enchantment).find((x) => Number(x['@enchantmentlevel']) === ench);
      return list(e?.craftingrequirements);
    }
    return list(it.craftingrequirements);
  };

  // What the crafting stations really offer. Some items carry a "recipe" that only exists to give them a value.
  // Neither do the shops of traders out in the open world, and stations only the makers of the game have.
  const craftable = new Set();
  for (const kind of ['craftbuilding', 'meldbuilding', 'factionbuilding']) {
    for (const b of list(raw.buildings.buildings[kind])) {
      if (/TESTFORGE|NPC_SHOP|MOB_SETS|ARENA_AGENCY/.test(b['@uniquename'])) continue;
      for (const c of list(b.craftingitemlist?.craftitem)) craftable.add(c['@uniquename']);
    }
  }

  const values = new Map();
  const itemValue = (id, depth = 0) => {
    if (values.has(id)) return values.get(id);
    if (depth > 12) return 0;
    const [name, ench] = split(id);
    const it = base.get(name);
    let v = 0;
    const direct = it?.['@itemvalue'];
    if (direct !== undefined && !(ench && !/_LEVEL\d$/.test(name))) {
      v = Number(direct);
    } else {
      const r = rawRecipes(id).find((x) => x.craftresource);
      if (r) {
        for (const c of list(r.craftresource)) {
          v += itemValue(marketId(c['@uniquename'], c['@enchantmentlevel']), depth + 1) * num(c['@count']);
        }
        v /= num(r['@amountcrafted'], 1);
      } else if (direct !== undefined) v = Number(direct);
    }
    values.set(id, v);
    return v;
  };

  // The fame an item carries: its own, or that of everything in it. Crafting gives that, and a craft with an artefact somewhat more.
  const fames = new Map();
  const fameOf = (id, depth = 0) => {
    if (fames.has(id)) return fames.get(id);
    if (depth > 12) return 0;
    const [name, ench] = split(id);
    const it = base.get(name);
    let f = 0;
    if (it?.['@famevalue'] !== undefined && !(ench && !/_LEVEL\d$/.test(name))) f = Number(it['@famevalue']);
    else {
      const r = rawRecipes(id).find((x) => x.craftresource && x['@swaptransaction'] !== 'true');
      if (r) f = list(r.craftresource).reduce((s, c) => s + fameOf(marketId(c['@uniquename'], c['@enchantmentlevel']), depth + 1) * num(c['@count']), 0) / num(r['@amountcrafted'], 1);
    }
    fames.set(id, f);
    return f;
  };

  const items = [];
  const recipes = [];
  const upgrades = {};
  const npc = {};

  const addItem = (id, it, ench, extra = {}) => {
    const cat = it['@craftingcategory'] || null;
    items.push({
      id,
      name: names.get(id) || id,
      tier: num(it['@tier']),
      ench,
      w: num(it['@weight']),
      cat,
      kind: it.kind,
      shop: it['@shopcategory'] || 'other',
      q: num(it['@maxqualitylevel'], 1),
      ...extra,
    });
  };

  for (const id of names.keys()) {
    if (NOT_TRADED.test(id)) continue;
    const journal = /^(T\d_JOURNAL_.+)_(EMPTY|FULL)$/.exec(id);
    if (journal) {
      const it = base.get(journal[1]);
      if (!it) continue;
      addItem(id, it, 0);
      if (journal[2] === 'EMPTY') {
        const silver = num(list(it.craftingrequirements)[0]?.['@silver']);
        if (silver) npc[id] = silver;
      }
      continue;
    }
    const [name, ench] = split(id);
    const it = base.get(name);
    if (!it || !KINDS.has(it.kind) || it.kind === 'journalitem') continue;
    if (it['@showinmarketplace'] === 'false') continue;
    addItem(id, it, ench);

    // What this item costs to raise one enchantment level.
    if (!/_LEVEL\d$/.test(name)) {
      const next = list(it.enchantments?.enchantment).find((x) => Number(x['@enchantmentlevel']) === ench + 1);
      const up = list(next?.upgraderequirements?.upgraderesource);
      if (up.length && names.has(`${name}@${ench + 1}`)) {
        upgrades[id] = {
          to: `${name}@${ench + 1}`,
          res: up.map((u) => [marketId(u['@uniquename'], u['@enchantmentlevel']), num(u['@count'])]),
        };
      }
    }

    for (const r of rawRecipes(id)) {
      if (r['@swaptransaction'] === 'true') {
        if (num(r['@silver'])) npc[id] = num(r['@silver']);
        continue;
      }
      if (r.currency || r.playerfactionstanding || !r.craftresource || !craftable.has(name)) continue;
      // "Recipes" for a named artefact are the melding pools. The result is random, so they live in melds.
      if (/_ARTEFACT_/.test(id) && it['@shopcategory'] === 'artefacts') continue;
      const cat = it['@craftingcategory'] || null;
      const transmute = /TRANSMUTE/.test(r['@craftbuttonlocaoverride'] || '') || FRAGMENT.test(id);
      let group = 'other';
      if (transmute) group = 'transmute';
      else if (refining.has(cat)) group = 'refining';
      else if (GEAR_KINDS.has(it.kind)) group = 'gear';
      else if (it.kind === 'mount') group = 'mounts';
      else if (cat === 'potion' || cat === 'food' || /^meat_/.test(cat || '')) group = 'food';
      recipes.push({
        out: id,
        n: num(r['@amountcrafted'], 1),
        group,
        cat,
        silver: num(r['@silver']),
        focus: num(r['@craftingfocus']),
        iv: round(itemValue(id)),
        tier: num(it['@tier']),
        // What one craft gives, before premium. Changing one resource into another gives none.
        fame: transmute ? 0 : round(fameOf(id) * num(r['@amountcrafted'], 1) * num(it['@destinyandjournalcraftfamefactor'], 1), 2),
        product: r['@returnproductnotresource'] === 'true',
        // Fragments are changed at the Artifact Foundry, which charges no usage fee.
        noFee: FRAGMENT.test(id),
        // [market id, amount, returned by the resource return rate?]
        res: list(r.craftresource).map((c) => [
          marketId(c['@uniquename'], c['@enchantmentlevel']), num(c['@count']), c['@maxreturnamount'] !== '0' ? 1 : 0,
        ]),
      });
    }
  }

  const known = new Set(items.map((i) => i.id));

  // Production bonuses of the cities, the Rests, and every zone a hideout can stand in.
  const cities = {};
  const rests = {};
  const zoneBonus = new Map(); // By biome and quality in the black zone, by cluster id on the Avalon roads.
  for (const l of list(raw.crafting.craftingmodifiers.craftinglocation)) {
    const id = l['@clusterid'];
    const bonus = {
      refining: num(l.refiningbonus?.['@value']),
      crafting: num(l.craftingbonus?.['@value']),
      cats: Object.fromEntries(list(l.craftingmodifier).map((m) => [m['@name'], num(m['@value'])])),
    };
    if (CLUSTER_CITY[id]) cities[CLUSTER_CITY[id]] = { ...bonus, farm: {} };
    else if (CLUSTER_REST[id]) rests[CLUSTER_REST[id]] = bonus;
    else zoneBonus.set(id || `${l['@biome']} ${l['@clusterquality']}`, bonus);
  }
  const hideouts = {};
  for (const z of list(raw.world.world.clusters.cluster)) {
    const [, biome, quality] = /_([A-Z]{2})_[^.]*_OUT_Q(\d)\./.exec(z['@file']) || [];
    const black = /^OPENPVP_BLACK_\d$/.test(z['@type']) && BIOMES[biome];
    const bonus = zoneBonus.get(black ? `${BIOMES[biome].toUpperCase()} Q${quality}` : z['@id']);
    if (bonus) hideouts[z['@displayname']] = { what: black ? `${BIOMES[biome]}, quality ${quality}` : 'Avalon road', ...bonus };
  }
  const power = list(raw.hideouts.hideouts.hideout.powerlevels.powerlevel)
    .map((l) => ({ all: num(l['@generalistcraftingbonus']), special: num(l['@specialistcraftingbonus']) }));
  for (const l of list(raw.farming.farmingmodifiers.location)) {
    const city = CLUSTER_CITY[l['@clusterid']];
    if (!city || !cities[city]) continue;
    for (const m of list(l.farmingyieldmodifier)) {
      cities[city].farm[m['@farmable']] = num(m['@islandvalue'], num(m['@value']));
    }
  }

  // Loot tables, needed for harvests and melding.
  const lootRoot = raw.loot[Object.keys(raw.loot).find((k) => k !== '?xml')];
  const loot = new Map(list(lootRoot.Lootlist).map((l) => [l['@name'], l]));
  const lootItems = (name) => list(loot.get(name)?.Item ?? loot.get(name)?.OR?.Item)
    .map((x) => ({ id: marketId(x['@type']), chance: num(x['@chance'], 1), weight: num(x['@weight'], 1), n: averageAmount(x['@amount']) }));

  // Farming. Growth times and yields are the values without premium.
  const farm = [];
  for (const it of base.values()) {
    if (it.kind !== 'farmableitem') continue;
    const id = it['@uniquename'];
    const focus = num(it['@activefarmfocuscost']);
    const bonus = num(it['@activefarmbonus']);
    const food = it.consumption?.food;
    const feed = food ? {
      perSecond: round(1 / num(food['@secondspernutrition'], 1), 8),
      type: list(food.acceptedfood)[0]?.['@foodcategory'],
      favorite: list(food.acceptedfood)[0]?.['@favorite'] || null,
      favoriteBonus: num(list(food.acceptedfood)[0]?.['@favoritebonus']),
    } : null;
    if (it.harvest) {
      const main = lootItems(it.harvest['@lootlist']).find((x) => x.chance >= 1);
      if (main) {
        farm.push({
          mode: 'plant', id, gives: main.id, amount: main.n, seconds: num(it.harvest['@growtime']),
          back: num(it.harvest.seed?.['@chance']), focus, bonus, plots: 9,
          herb: it['@shopsubcategory1'] === 'herbgarden',
        });
      }
    } else if (it.grownitem && feed) {
      farm.push({
        mode: 'raise', id, gives: it.grownitem['@uniquename'], amount: 1, seconds: num(it.grownitem['@growtime']),
        back: num(it.grownitem.offspring?.['@chance']), focus, bonus, feed,
        plots: it['@shopsubcategory1'] === 'kennel' ? 4 : 9,
      });
    } else if (it.products && feed) {
      const p = list(it.products.product)[0];
      const main = lootItems(p['@lootlist']).find((x) => x.chance >= 1);
      if (main) {
        farm.push({
          mode: 'keep', id, gives: main.id, amount: main.n, seconds: num(p['@productiontime']), back: 1,
          focus: 0, bonus: 0, feed, plots: 9,
        });
      }
    }
  }
  const feed = {};
  for (const it of base.values()) {
    const type = it['@foodcategory'];
    if (type && num(it['@nutrition']) && known.has(it['@uniquename'])) (feed[type] ??= []).push([it['@uniquename'], num(it['@nutrition'])]);
  }

  // Labourers. What fills a journal: resources of three tiers, or crafts of its own tier.
  const journals = [];
  const fills = new Map();
  for (const it of base.values()) {
    if (it.kind !== 'journalitem' || /TROPHY/.test(it['@uniquename'])) continue;
    const id = it['@uniquename'];
    if (!known.has(`${id}_FULL`) || !known.has(`${id}_EMPTY`)) continue;
    const entries = list(it.lootlist?.loot);
    const total = entries.reduce((s, l) => s + num(l['@weight'], 1), 0);
    const amount = num(it['@baselootamount']);
    const type = /_JOURNAL_(.+)$/.exec(id)[1];
    const mission = it.famefillingmissions?.gatherfame || it.famefillingmissions?.craftitemfame;
    for (const x of list(mission?.validitem)) fills.set(x['@id'], [...(fills.get(x['@id']) || []), journals.length]);
    journals.push({
      id, type, tier: num(it['@tier']), fame: num(it['@maxfame']),
      crafting: ['WARRIOR', 'HUNTER', 'MAGE', 'TOOLMAKER'].includes(type),
      silver: round(entries.reduce((s, l) => s + num(l['@silveramount']) * num(l['@weight'], 1), 0) / total * amount, 2),
      // Expected amount of each item at 100 % yield.
      loot: entries.filter((l) => l['@itemname']).map((l) => [
        marketId(l['@itemname'], l['@itemenchantmentlevel']),
        round(amount * num(l['@weight'], 1) / total * num(l['@itemamount'], 1), 6),
      ]),
    });
  }

  for (const r of recipes) {
    const [k] = fills.get(split(r.out)[0]) || [];
    if (r.fame && k !== undefined && journals[k].tier === r.tier) r.journal = k;
  }

  // Raw resources, with the fame for gathering one and the journals that fills.
  const gather = items.filter((x) => /^T\d_(WOOD|ROCK|ORE|HIDE|FIBER)(_LEVEL\d@\d)?$/.test(x.id) && x.tier > 1)
    .map((x) => ({ id: x.id, what: /^T\d_([A-Z]+)/.exec(x.id)[1].toLowerCase(), fame: fameOf(x.id), journals: fills.get(split(x.id)[0]) || [] }));

  // Melding: which artefacts a pile of runes, souls, relics or shards can turn into.
  const aspects = { red: 'Warrior', blue: 'Mage', green: 'Hunter', all: 'Any' };
  const melds = [];
  for (const c of list(raw.buildings.buildings.meldbuilding?.meldingcombinations?.combination)) {
    const needed = list(c.neededitem)[0];
    const pool = lootItems(c['@lootlist']);
    if (!needed || !pool.length) continue;
    const total = pool.reduce((s, p) => s + p.weight * p.chance, 0);
    melds.push({
      tier: num(c['@tier']), aspect: aspects[c['@aspect']] || c['@aspect'],
      material: needed['@uniquename'], count: num(needed['@quantity']),
      pool: pool.map((p) => [p.id, round(p.weight * p.chance / total, 8)]),
    });
  }

  // Daily production bonuses, by the name the festivities endpoint uses.
  const daily = {};
  (function walk(node) {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return undefined;
    if (/^(COMMON|RARE)_/.test(node['@uniquename'] || '') && node['@category']) {
      daily[node['@uniquename']] = { cat: node['@category'], value: num(node['@value']) };
    }
    return Object.values(node).forEach(walk);
  })(raw.festivities);

  const g = raw.settings[Object.keys(raw.settings).find((k) => k !== '?xml')];
  const tax = Object.fromEntries(list(g.MarketPlace.TaxValues.TaxFactor).map((t) => [t['@name'], num(t['@value'])]));
  const constants = {
    setupFee: tax.setupfee,
    salesTax: tax.transactiontax,
    nutrition: num(g.ItemValueToNutrition['@factor']),
    freeTier: num(g.FreeCrafting['@maxTier']),
    focusBonus: num(g.ActionFocus.CraftingEfficiency['@bonus']),
    focusBase: num(g.ActionFocus['@costreductionconstant']),
    maxYield: num(g.LabourerSettings['@maxyield']),
    // The chance of each quality in one roll, and the quality points focus adds.
    quality: share(list(g.CraftingQualityChances.QualityLevel).map((q) => num(q['@weight']))),
    focusQuality: num(g.ActionFocus.CraftingQuality['@bonus']),
    studyFame: num(g.StudyFame['@factor']),
  };

  const specs = compileSpecs(raw.specs, recipes, farm, raw.specOrder);

  return {
    format: FORMAT, constants, specs, items, recipes, upgrades, npc, cities, rests, hideouts, power, farm, feed, journals, melds, gather, daily, refining: [...refining],
  };
}

async function download(url) {
  const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return url.endsWith('.xml') ? res.text() : res.json();
}

export async function latestVersion() {
  const [c] = await download(COMMITS);
  return { sha: c.sha, date: c.commit.committer.date };
}

export async function build(onProgress = () => {}) {
  const version = await latestVersion().catch(() => ({ sha: 'unknown', date: null }));
  const raw = {};
  const keys = Object.keys(FILES);
  for (const [i, k] of keys.entries()) {
    onProgress(i, keys.length);
    raw[k] = await download(RAW + FILES[k]);
  }
  const game = compile(raw);
  if (game.items.length < 5000 || game.recipes.length < 2000) {
    throw new Error('The game files have changed shape: too few items or recipes were found.');
  }
  game.version = { ...version, builtAt: new Date().toISOString() };
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(`${GAME_FILE}.tmp`, JSON.stringify(game));
  await fs.rename(`${GAME_FILE}.tmp`, GAME_FILE);
  return game;
}

/** The compiled game data from disk, or null when it is missing or in an old format. */
export async function load() {
  try {
    const game = JSON.parse(await fs.readFile(GAME_FILE, 'utf8'));
    return game.format === FORMAT ? game : null;
  } catch {
    return null;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const g = await build((i, n) => console.log(`Downloading game file ${i + 1} of ${n}`));
  console.log(`Saved ${g.items.length} items and ${g.recipes.length} recipes, game files from ${g.version.date}`);
}
