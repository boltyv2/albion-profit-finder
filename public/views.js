// What each page is called, explains, filters by and shows.
const SELL = (first = 'any') => ({
  key: 'sell', type: 'seg', label: 'Sell', value: first,
  options: [['any', 'Best'], ['now', 'To buy orders'], ['order', 'By sell order']],
});
const SELL_TWO = (first) => ({ ...SELL(first), options: SELL().options.slice(1) });
const BUY = { key: 'buy', type: 'seg', label: 'Buy', value: 'now', options: [['now', 'From listings'], ['order', 'By buy order']] };
// Selling to a friend or keeping it costs no taxes, so every page can leave them out.
const TAX = { key: 'tax', type: 'check', label: 'Count market taxes', value: true };
const TIERS = { key: 'tiers', type: 'tiers', label: 'Tier', options: [4, 5, 6, 7, 8] };
const ENCH = { key: 'ench', type: 'tiers', label: 'Enchantment', options: [0, 1, 2, 3, 4] };
const TEXT = { key: 'text', type: 'text', label: 'Name contains' };
// `say` puts a limit in words, for the line that stands in for all of them while they are folded away.
const ROI = { key: 'roi', type: 'number', label: 'Return at least, %', value: '', say: (v) => (Number(v) > 0 ? `return of at least ${v}%` : 'any return') };
const AGES = [['1', '1 hour'], ['3', '3 hours'], ['6', '6 hours'], ['12', '12 hours'], ['24', '1 day'], ['72', '3 days']];
const AGE = (hours) => ({ key: 'age', type: 'select', label: 'Prices no older than', value: String(hours), options: AGES, say: (v) => `prices up to ${AGES.find(([x]) => x === v)?.[1] || v} old` });
const VOL = (v) => ({ key: 'vol', type: 'number', label: 'Sold a day, at least', value: v, say: (x) => (Number(x) > 0 ? `at least ${x} sold a day` : 'any number sold a day') });
const CITY = (key, label, any = 'Any city') => ({ key, type: 'city', label, any });
// Cities and, below them, the player's islands and hideouts, and the Rests.
const SPOT = (label) => ({ key: 'city', type: 'place', label, any: 'Best place', fees: true });
// The player's islands that have farming plots or labourers, or one of either beside a city.
const GROUND = (what, label) => ({ key: 'city', type: 'ground', what, label });
const WHERE = { key: 'sellWhere', type: 'select', label: 'Sell in', value: 'any', options: [['any', 'Anywhere'], ['city', 'The same city'], ['nobm', 'City markets'], ['bm', 'Black Market']], say: (v) => ({ any: 'sell anywhere', city: 'sell in the same city', nobm: 'sell on city markets', bm: 'sell on the Black Market' }[v]) };
const SUPPLY = { key: 'buyWhere', type: 'select', label: 'Materials from', value: 'city', options: [['city', 'One city'], ['any', 'Wherever cheapest']], say: (v) => (v === 'any' ? 'materials wherever cheapest' : 'materials from one city') };
const JOURNALS_FROM = { key: 'buyWhere', type: 'select', label: 'Journals from', value: 'any', options: [['any', 'Any city'], ['city', 'The island\'s city']] };
const FOCUS = { key: 'focus', type: 'check', label: 'Use focus' };
const QUALITY = { key: 'quality', type: 'check', label: 'Count better quality', value: true };
const JOURNALS = { key: 'journals', type: 'check', label: 'Fill journals', value: true };
// A setting that sits on the pages it matters for, as the station fees do.
const RISK = { key: 'risk', type: 'setting', label: 'Trips you lose, %', help: 'Out of 100 trips through full-loot zones, how many end with you losing everything you carry. It counts for Caerleon, the Black Market, hideouts and the Rests.', say: (v) => (Number(v) > 0 ? `${v}% of trips lost` : 'no trips lost') };
const BUYERS = { key: 'bmHours', type: 'setting', usual: 3, label: 'Black Market buyers seen within, hours', help: 'Buy orders on the Black Market are gone within hours, so older ones are left out on every page.', say: (v) => `Black Market buyers up to ${v} hour${Number(v) === 1 ? '' : 's'} old` };
const SHOP = (options) => ({ key: 'shop', type: 'select', label: 'Type', value: '', options: [['', 'All'], ...options] });
const GEAR = [['weapons', 'Weapons'], ['offhands', 'Off-hands'], ['head', 'Head'], ['armors', 'Chest'], ['shoes', 'Shoes'], ['capes', 'Capes'], ['bags', 'Bags'], ['gathering', 'Gathering gear and tools']];

export const REPO = 'https://github.com/boltyv2/albion-profit-finder';
export const DOWNLOAD = `${REPO}/releases/latest`;
/** A new issue on the form for tips, which gives it the label "tips". Only the version number is filled in. */
export const tipLink = (version) => `${REPO}/issues/new?${new URLSearchParams({ template: 'tips.yml', labels: 'tips', version })}`;

export const RESTS = ["Arthur's Rest", "Merlyn's Rest", "Morgana's Rest"];

const RAW = new Set(['ore', 'wood', 'fiber', 'hide', 'rock']);
const EDIBLE = /^(food|potion|meat_)/;
const STANDARD = ['item', 'route', 'total', 'perHour', 'roi', 'units', 'profit', 'cost', 'net', 'vol', 'age'];
const RISKY = STANDARD.toSpliced(4, 0, 'lose');

export const VIEWS = {
  flips: {
    name: 'Black Market flips', group: 'Trade', icon: 'T8_CAPEITEM_FW_CAERLEON', columns: RISKY,
    intro: 'Buy equipment in a city and sell it on the Black Market in Caerleon. Trips from any other city cross full-loot zones; buying in Caerleon itself does not.',
    filters: [SELL_TWO('now'), TAX, CITY('from', 'Buy in'), RISK, BUYERS, SHOP(GEAR), TIERS, ENCH, { key: 'enchant', type: 'check', label: 'Include enchanting first', value: true }, ROI, AGE(3), TEXT],
    labels: { units: 'How many' },
  },
  trade: {
    name: 'City trades', group: 'Trade', icon: 'T5_MOUNT_OX', columns: STANDARD,
    intro: 'Buy in one city and sell for more in another, or relist in the same city.',
    filters: [BUY, SELL_TWO('order'), TAX, { key: 'route', type: 'seg', label: 'Route', value: 'any', options: [['any', 'Any'], ['travel', 'Between cities'], ['same', 'Same city']] },
      CITY('from', 'Buy in'), CITY('to', 'Sell in'), RISK, TIERS, ENCH, ROI, VOL('1'), AGE(12), TEXT],
    labels: { units: 'How many' },
  },
  enchant: {
    name: 'Enchanting', group: 'Trade', icon: 'T8_RELIC', columns: RISKY,
    intro: 'Buy equipment, raise it with runes, souls or relics, and sell it at the higher level. The quality stays the same.',
    filters: [SELL(), TAX, WHERE, CITY('from', 'Buy in'), RISK, BUYERS, SHOP(GEAR), TIERS, ENCH, ROI, VOL('1'), AGE(3), TEXT],
    labels: { units: 'How many' },
  },
  craft: {
    name: 'Crafting', group: 'Make', icon: 'T6_2H_TOOL_HAMMER', columns: RISKY, perFocus: true, bonus: (c) => !RAW.has(c) && !EDIBLE.test(c),
    intro: 'Weapons, armour, mounts and other crafts in the place that pays best. What better quality and filled journals bring on average is counted, with the quality your specs give.',
    filters: [FOCUS, QUALITY, JOURNALS, BUY, SELL(), TAX, SPOT('Craft in'), SUPPLY, WHERE, RISK, BUYERS, SHOP([...GEAR, ['mounts', 'Mounts'], ['other', 'Fish, extracts and tokens']]), TIERS, ENCH, ROI, VOL('1'), AGE(24), TEXT],
    labels: { units: 'Crafts' },
  },
  refine: {
    name: 'Refining', group: 'Make', icon: 'T7_METALBAR', columns: STANDARD, perFocus: true, bonus: (c) => RAW.has(c),
    intro: 'Turn raw resources into bars, planks, cloth, leather and blocks.',
    filters: [FOCUS, BUY, SELL(), TAX, SPOT('Refine in'), SUPPLY, SHOP([['ore', 'Metal bars'], ['wood', 'Planks'], ['fiber', 'Cloth'], ['hide', 'Leather'], ['rock', 'Stone blocks']]), TIERS, ENCH, ROI, VOL('1'), AGE(24)],
    labels: { units: 'Crafts' },
  },
  food: {
    name: 'Food and potions', group: 'Make', icon: 'T7_POTION_REVIVE', columns: STANDARD, perFocus: true, bonus: (c) => EDIBLE.test(c),
    intro: 'Meals, potions and their ingredients. One craft makes several, and the figures are for the whole batch.',
    filters: [FOCUS, BUY, SELL(), TAX, SPOT('Make in'), SUPPLY, SHOP([['food', 'Meals and ingredients'], ['potion', 'Potions']]), TIERS, ENCH, ROI, VOL('1'), AGE(24), TEXT],
    labels: { units: 'Batches' },
  },
  transmute: {
    name: 'Transmuting', group: 'Make', icon: 'T6_SOUL', columns: STANDARD,
    intro: 'Pay silver to raise a resource, rune, soul or relic. The cheapest chain of steps is worked out for you.',
    filters: [BUY, SELL(), TAX, { ...CITY('city', 'Transmute in'), fees: true }, TIERS, ENCH, ROI, VOL('1'), AGE(24), TEXT],
    labels: { units: 'How many' },
  },
  meld: {
    name: 'Artefact melding', group: 'Make', icon: 'T6_ARTEFACT_2H_DUALAXE_KEEPER', columns: STANDARD,
    intro: 'Every choice at the Artifact Foundry. Each meld gives one random artefact, so the profit is the average over many melds and a handful can still lose silver.',
    // Tier, fragment and class in the order the Artifact Foundry asks for them.
    filters: [TIERS, { key: 'fragment', type: 'seg', label: 'Fragment', value: '', options: [['', 'All'], ['Rune', 'Rune'], ['Soul', 'Soul'], ['Relic', 'Relic'], ['Avalonian', 'Avalonian']] },
      { key: 'shop', type: 'seg', label: 'Class', value: '', options: [['', 'All'], ['Warrior', 'Warrior'], ['Mage', 'Mage'], ['Hunter', 'Hunter'], ['Any', 'Any class']] },
      BUY, SELL('order'), TAX, CITY('city', 'Meld in'), AGE(24), { key: 'losing', type: 'check', label: 'Show those that lose silver', value: true }],
    labels: { units: 'Melds', net: 'Worth on average', profit: 'Average profit' },
  },
  gather: {
    name: 'Gathering', group: 'Make', icon: 'T8_ORE', columns: ['item', 'sellin', 'total', 'units', 'load', 'each', 'perKg', 'vol', 'age'],
    intro: 'What a full load of each resource is worth, with what you can carry. How long it takes to find that much is up to you: enchanted ones are rare, and tier 6 and up mostly means full-loot zones.',
    filters: [SHOP([['ore', 'Ore'], ['wood', 'Wood'], ['fiber', 'Fiber'], ['hide', 'Hide'], ['rock', 'Stone']]), SELL(), TAX, CITY('city', 'Sell in', 'Best city'), JOURNALS, { ...TIERS, options: [2, 3, 4, 5, 6, 7, 8] }, { ...ENCH, value: '0' }, VOL('1'), AGE(24)],
    labels: { units: 'You can sell', total: 'One load earns' },
  },
  farm: {
    name: 'Farming', group: 'Island', icon: 'T1_CARROT', columns: ['item', 'route', 'total', 'units', 'roi', 'days', 'profit', 'cost', 'net', 'vol', 'age'],
    intro: 'What a full plot earns, collected once a day. Kept animals assume you already own them.', what: 'farm',
    filters: [FOCUS, SHOP([['plant', 'Crops and herbs'], ['raise', 'Raise animals'], ['keep', 'Eggs and milk']]), SELL(), TAX, GROUND('farm', 'Island'), VOL('1'), AGE(24), TEXT],
    labels: { profit: 'Harvest of one plot', total: 'Profit a day', units: 'Plots', days: 'Days' }, alone: { total: 'Per plot a day' },
  },
  labour: {
    name: 'Labourers', group: 'Island', icon: 'T8_JOURNAL_MAGE_FULL', columns: ['item', 'route', 'total', 'units', 'profit', 'roi', 'cost', 'net', 'vol', 'age'],
    intro: 'Buy a full journal, hand it to a labourer and sell what they bring back. One job takes 22 hours.', what: 'labourers',
    filters: [BUY, SELL(), TAX, GROUND('labourers', 'Island'), JOURNALS_FROM, { ...TIERS, options: [2, 3, 4, 5, 6, 7, 8] }, AGE(24), TEXT],
    labels: { profit: 'Profit per job', net: 'Brings back', total: 'Profit a day', units: 'Labourers' }, sort: 'total',
  },
};

// The pages that are not a list of results.
export const PAGES = {
  overview: { name: 'Overview', group: 'Program', icon: 'QUESTITEM_TOKEN_ROYAL_T8' },
  day: {
    name: 'Today\'s plan', group: 'Program', icon: 'T8_OFF_BOOK',
    filters: [CITY('start', 'Start in'), { key: 'trips', type: 'number', label: 'Rides, at most', value: '3' }, SELL(), TAX, { key: 'focus', type: 'check', label: 'Use my focus', value: true }, { key: 'going', type: 'check', label: 'Count what I have going', value: true }, { key: 'avoid', type: 'check', label: 'Stay out of full-loot zones' }, RISK, BUYERS],
  },
  trip: {
    name: 'Trip planner', group: 'Trade', icon: 'T8_MOUNT_MAMMOTH_TRANSPORT',
    filters: [CITY('start', 'Start in', 'Any city'), { key: 'stops', type: 'seg', label: 'Cities to visit after that', value: '2', options: [['1', '1'], ['2', '2'], ['3', '3']] }, SELL(), TAX, { key: 'avoid', type: 'check', label: 'Stay out of full-loot zones' }, RISK, BUYERS,
      { key: 'gear', type: 'amount', label: 'Your gear and mount are worth', value: '', say: (v) => (Number(v) > 0 ? `gear and mount worth ${Number(v).toLocaleString('en-US')}` : 'gear and mount not counted') }, AGE(12)],
  },
  next: {
    name: 'Which spec next', group: 'Personal', icon: 'T4_SKILLBOOK_STANDARD',
    filters: [{ key: 'goal', type: 'seg', label: 'Level it', value: '100', options: [['10', '10 levels'], ['25', '25 levels'], ['100', 'To 100']] }, SELL(), TAX],
  },
  log: { name: 'Profit log', group: 'Personal', icon: 'T8_SILVERBAG_NONTRADABLE' },
  alerts: { name: 'Price alerts', group: 'Personal', icon: 'T8_OFF_HORN_KEEPER' },
  manual: { name: 'Manual crafting', group: 'Make', icon: 'T4_2H_TOOL_HAMMER' },
  specs: { name: 'Crafting specs', group: 'Personal', icon: 'T8_JOURNAL_TOOLMAKER_FULL' },
  places: { name: 'Islands and hideouts', group: 'Island', icon: 'UNIQUE_HIDEOUT' },
  prices: { name: 'Item prices', group: 'Trade', icon: 'T6_BAG' },
  settings: { name: 'Settings', group: 'Program', icon: 'T8_2H_TOOL_TRACKING' },
};

// `hide` names the columns that go first when there is less room, see the end of app.css.
export const COLUMNS = {
  item: { label: 'Item' },
  route: { label: 'Where', left: true },
  cost: { label: 'You pay', sort: true, hide: 'hide-2' },
  net: { label: 'You get', hide: 'hide-2' },
  profit: { label: 'Profit each', sort: true, hide: 'hide-5' },
  roi: { label: 'Return', sort: true, hide: 'hide-5' },
  units: { label: 'How many', hide: 'hide-5' },
  days: { label: 'Days', hide: 'hide-4' },
  sellin: { label: 'Sell in', left: true },
  load: { label: 'Full load', hide: 'hide-1' },
  each: { label: 'Each, on average', hide: 'hide-5' },
  perKg: { label: 'Per kg', sort: true, hide: 'hide-1' },
  total: { label: 'Total profit', sort: true },
  perHour: { label: 'Per hour', sort: true, hide: 'hide-3' },
  lose: { label: 'Can lose', sort: true, hide: 'hide-1' },
  perFocus: { label: 'Per focus point', sort: true, hide: 'hide-4' },
  vol: { label: 'Sold a day', sort: true, hide: 'hide-1' },
  age: { label: 'Oldest price', sort: true, hide: 'hide-3' },
};

const NAMES = {
  ore: 'Metal bars', wood: 'Planks', fiber: 'Cloth', hide: 'Leather', rock: 'Stone blocks', offhand: 'Off-hands', gatherergear: 'Gathering gear',
  shapeshifterstaff: 'Shapeshifter staffs', arcanestaff: 'Arcane staffs', cursestaff: 'Curse staffs', firestaff: 'Fire staffs', froststaff: 'Frost staffs',
  holystaff: 'Holy staffs', naturestaff: 'Nature staffs', quarterstaff: 'Quarterstaffs', knuckles: 'War gloves', food: 'Meals', potion: 'Potions', tools: 'Tools',
  cape: 'Capes', bag: 'Bags', farming: 'Farming',
  cloth_armor: 'Cloth robes', cloth_helmet: 'Cloth cowls', cloth_shoes: 'Cloth sandals', leather_armor: 'Leather jackets', leather_helmet: 'Leather hoods',
  leather_shoes: 'Leather shoes', plate_armor: 'Plate armour', plate_helmet: 'Plate helmets', plate_shoes: 'Plate boots', meat: 'Butchering',
};
export function category(cat) {
  if (NAMES[cat]) return NAMES[cat];
  const text = cat.replace(/^meat_/, 'butchered ').replace(/_/g, ' ');
  return text[0].toUpperCase() + text.slice(1) + (/^meat_/.test(cat) || /s$/.test(text) ? '' : 's');
}
