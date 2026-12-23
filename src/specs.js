// The Destiny Board: which specs lower the focus cost of an item, and by how much for every level.
import { readFileSync } from 'node:fs';

// What the game calls each spec. Its own text file is far too big to download for this, so the names are kept here.
const NAMES = JSON.parse(readFileSync(new URL('./specnames.json', import.meta.url), 'utf8'));

const list = (x) => (x === undefined || x === null ? [] : Array.isArray(x) ? x : [x]);
const REDUCES = { craftingfocuscostreduction: 'craft', farmingfocuscostreduction: 'farm' };
const QUALITY = 'itemcraftquality';
const BRANCHES = {
  CRAFT_WARRIOR: "Warrior's Forge", CRAFT_HUNTER: "Hunter's Lodge", CRAFT_MAGE: "Mage's Tower", CRAFT_TOOL: 'Toolmaker',
  REFINE: 'Refining', FARM_CRAFTER: 'Cooking and brewing', FARM_FARMER: 'Farming',
};
/** The item without its enchantment, which specs do not look at. */
const plain = (id) => id.replace(/(_LEVEL\d)?(@\d)?$/, '');
/** The files write "T?_MAIN_SWORD*": one unknown character, and anything at the end. */
const pattern = (text) => new RegExp(`^${text.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);

/**
 * Finds every spec that lowers a focus cost, and marks each recipe and each thing to grow with the ones that count for it.
 * nodes  { id, name, group, branch, icon, main, helps, set }; `set` is that of the item the spec is named after, if it is about one
 * sets   lists of [spec, focus efficiency points per level]; `spec` on a recipe or on something to grow is a place in here
 * better the same as sets, for the points that give better quality; `better` on a recipe is a place in here
 * curves what each level takes: { fame, from, to, opens }, with the tiers that count for it and the tier it opens
 * order  everything on the board as the game numbers it: [id, has levels, the numbers of its neighbours]
 * A node also has its `curve`, how many `times` its fame that takes, and `feeds` on a recipe lists the nodes its fame goes to.
 */
export function compileSpecs(raw, recipes, farm, xml = '') {
  const nodes = [];
  const rules = [];
  const curves = [];
  const curveOf = new Map();
  const curve = (name) => {
    if (!curveOf.has(name)) curveOf.set(name, curves.push(readCurve(list(raw.achievements.template).find((t) => t['@name'] === name))) - 1);
    return curveOf.get(name);
  };
  const eats = new Map(); // What gives fame to each node.
  for (const a of [...list(raw.achievements.achievement), ...list(raw.achievements.templateachievement)]) {
    const bonuses = list(a.baserewards?.bonus).filter((b) => REDUCES[b['@type']]);
    if (!bonuses.length) continue;
    const id = a['@id'];
    nodes.push({
      id, name: NAMES[id] || id.replace(/^(CRAFT|FARM)_/, '').replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()),
      main: !/_SPEC$|^REFINE_/.test(a['@usetemplate']), branch: String(a['@subcategorylocatag']).replace('@ACHIEVEMENT_SUBCATEGORY_', ''), icon: a['@itemforsprite'],
      helps: Math.min(...bonuses.map((b) => Number(b['@bonus']) * 100)), // What a level gives the rest of its group.
      curve: curve(a['@usetemplate']), times: Number(a['@famemultiplier']) || 1,
    });
    if (a['@missiontype'] === 'craftitemfame') eats.set(id, list(a.itemlist?.itempattern).map((p) => pattern(p['@pattern'])));
    for (const b of list(a.baserewards.bonus).filter((x) => x['@type'] === QUALITY)) {
      rules.push({ id, kind: 'better', points: Number(b['@bonus']), from: Number(b['@mintier']), to: Number(b['@maxtier']), fits: list(b.itempattern).map((p) => pattern(p['@pattern'])) });
    }
    for (const b of bonuses) {
      rules.push({
        id, kind: REDUCES[b['@type']], points: Number(b['@bonus']) * 100, from: Number(b['@mintier']), to: Number(b['@maxtier']),
        fits: list(b.itempattern).map((p) => pattern(p['@pattern'])),
      });
    }
  }
  const mains = nodes.filter((n) => n.main).map((n) => n.id);
  for (const n of nodes) n.group = n.main ? n.id : mains.find((m) => n.id.startsWith(`${m}_`)) || n.id.replace(/_T\d$/, '');

  const sets = [];
  const known = new Map();
  const best = new Map(); // For each spec the item it gives most for, the highest tier of it.
  const tierOf = (item) => Number(/^T(\d)/.exec(item)?.[1]) || 0;
  const pointsFor = (item, kind) => {
    const tier = tierOf(item);
    const sum = new Map();
    for (const r of rules) {
      if (r.kind !== kind || tier < r.from || tier > r.to || !r.fits.some((f) => f.test(item))) continue;
      sum.set(r.id, (sum.get(r.id) || 0) + r.points);
    }
    return [...sum].map(([node, points]) => [node, Number(points.toFixed(4))]);
  };
  const mark = (x, id, kind) => {
    const item = plain(id);
    const tier = tierOf(item);
    const set = pointsFor(item, kind);
    if (!set.length) return;
    const key = JSON.stringify(set);
    if (!known.has(key)) known.set(key, sets.push(set) - 1);
    x.spec = known.get(key);
    for (const [node, points] of set) {
      const b = best.get(node);
      if (!b || points > b.points || (points === b.points && tier > b.tier)) best.set(node, { points, tier, set: x.spec });
    }
  };
  for (const r of recipes) if (r.focus) mark(r, r.out, 'craft');
  const better = [];
  const knownBetter = new Map();
  const fed = new Map();
  for (const r of recipes) {
    if (!r.fame) continue;
    const item = plain(r.out);
    if (!fed.has(item)) {
      const set = pointsFor(item, 'better');
      const key = JSON.stringify(set);
      if (set.length && !knownBetter.has(key)) knownBetter.set(key, better.push(set) - 1);
      fed.set(item, { better: knownBetter.get(key), feeds: [...eats].filter(([, fits]) => fits.some((f) => f.test(item))).map(([node]) => node) });
    }
    Object.assign(r, fed.get(item));
  }
  for (const f of farm) if (f.focus) mark(f, f.id, 'farm');
  for (const n of nodes) {
    const b = best.get(n.id);
    // The first spec of a branch often gives the same to everything in it, so there is no one item to show.
    if (b && b.points >= 200) n.set = b.set;
  }
  return { nodes: nodes.filter((n) => best.has(n.id)), sets, better, curves, order: orderOf(raw.achievements, xml) };
}

/** Every level of a kind of spec, from its text: "Fame;LP;…" on top and one line for each level. */
function readCurve(template) {
  if (!template) return { fame: [], from: [], to: [], opens: [] }; // Nothing is known about what it takes.
  const names = template.baselevels['@structure'].split(';');
  const rows = template.baselevels['#text'].trim().split('\n').map((l) => l.trim().split(';'));
  const column = (name) => { const k = names.indexOf(name); return rows.map((r) => Number(r[k]) || 0); };
  return { fame: column('Fame'), from: column('MissionItemMinTier'), to: column('MissionItemMaxTier'), opens: column('UnlockTier') };
}

function orderOf({ achievement, templateachievement }, xml) {
  const ids = [];
  let depth = 0;
  for (const [, end, tag, attributes, whole] of xml.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)([\w:.-]+)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g)) {
    if (end) { depth--; continue; }
    if (depth === 1 && /^(template)?achievement$/.test(tag)) ids.push(/\sid\s*=\s*"([^"]+)"/.exec(attributes)?.[1]);
    if (!whole) depth++;
  }
  const at = new Map(ids.map((id, i) => [id, i]));
  const near = ids.map(() => new Set());
  const levels = new Set(list(templateachievement).map((a) => a['@id']));
  for (const a of [...list(achievement), ...list(templateachievement)]) {
    for (const p of list(a.parentachievements?.achievement)) {
      const [x, y] = [at.get(a['@id']), at.get(p['@id'])];
      if (x === undefined || y === undefined) continue;
      near[x].add(y);
      near[y].add(x);
    }
  }
  return ids.map((id, i) => [id, levels.has(id) ? 1 : 0, [...near[i]]]);
}

/** The specs as the Destiny Board shows them: branches, in them the crafts, in them each spec. */
export function board({ specs, constants }) {
  const branches = Object.entries(BRANCHES).map(([key, name]) => {
    const groups = new Map();
    for (const n of specs.nodes.filter((x) => x.branch === key)) {
      if (!groups.has(n.group)) groups.set(n.group, []);
      groups.get(n.group).push(n);
    }
    return {
      name, groups: [...groups].map(([id, nodes]) => {
        const main = nodes.find((n) => n.main);
        // Refining has one spec for every tier and none above them: "Adept Ore Smelter" and so on.
        const about = main || { name: nodes[0].name.replace(/^\S+ /, ''), icon: nodes[0].icon };
        return {
          id, name: about.name, icon: about.icon,
          // The common items first, then the artefacts, which give the others less.
          nodes: [...(main ? [main] : []), ...nodes.filter((n) => n !== main).sort((a, b) => b.helps - a.helps)].map((n) => ({ id: n.id, name: n.name, icon: n.icon, main: n.main, set: specs.sets[n.set] || null })),
        };
      }).sort((a, b) => a.name.localeCompare(b.name)),
    };
  });
  return { perPoint: constants.focusBase, branches: branches.filter((b) => b.groups.length) };
}
