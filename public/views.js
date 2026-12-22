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
const ROI = { key: 'roi', type: 'number', label: 'Return at least, %', value: '' };
const AGE = (hours) => ({ key: 'age', type: 'select', label: 'Prices no older than', value: String(hours), options: [['1', '1 hour'], ['3', '3 hours'], ['6', '6 hours'], ['12', '12 hours'], ['24', '1 day'], ['72', '3 days']] });
const VOL = (v) => ({ key: 'vol', type: 'number', label: 'Sold a day, at least', value: v });
const CITY = (key, label, any = 'Any city') => ({ key, type: 'city', label, any });
// Cities and, below them, the places outside: hideout, island and Rests.
const SPOT = (label) => ({ key: 'city', type: 'place', label, any: 'Best place', fees: ['stationFee', 'hideoutFee', 'islandFee'] });
const WHERE = { key: 'sellWhere', type: 'select', label: 'Sell in', value: 'any', options: [['any', 'Anywhere'], ['city', 'The same city'], ['nobm', 'City markets'], ['bm', 'Black Market']] };
const SUPPLY = { key: 'buyWhere', type: 'select', label: 'Materials from', value: 'city', options: [['city', 'One city'], ['any', 'Wherever cheapest']] };
const FOCUS = { key: 'focus', type: 'check', label: 'Use focus' };
const SHOP = (options) => ({ key: 'shop', type: 'select', label: 'Type', value: '', options: [['', 'All'], ...options] });
const GEAR = [['weapons', 'Weapons'], ['offhands', 'Off-hands'], ['head', 'Head'], ['armors', 'Chest'], ['shoes', 'Shoes'], ['capes', 'Capes'], ['bags', 'Bags'], ['gathering', 'Gathering gear and tools']];

export const DOWNLOAD = 'https://github.com/boltyv2/albion-profit-finder/releases/latest';

// Station fees, set next to the place they are paid in. They are settings, so every page shares them.
export const FEES = { stationFee: 'Station fee per 100 nutrition', hideoutFee: 'Fee in your hideout', islandFee: 'Fee on your island' };

export const RESTS = ["Arthur's Rest", "Merlyn's Rest", "Morgana's Rest"];

const RAW = new Set(['ore', 'wood', 'fiber', 'hide', 'rock']);
const EDIBLE = /^(food|potion|meat_)/;
const STANDARD = ['item', 'route', 'total', 'roi', 'units', 'profit', 'cost', 'net', 'vol', 'age'];

export const VIEWS = {
  flips: {
    name: 'Black Market flips', group: 'Trade', icon: 'T8_CAPEITEM_FW_CAERLEON', columns: STANDARD,
    intro: 'Buy equipment in a city and sell it on the Black Market in Caerleon. Trips from any other city cross full-loot zones; buying in Caerleon itself does not.',
    filters: [SELL_TWO('now'), TAX, CITY('from', 'Buy in'), SHOP(GEAR), TIERS, ENCH, { key: 'enchant', type: 'check', label: 'Include enchanting first', value: true }, ROI, AGE(3), TEXT],
    labels: { units: 'How many' },
  },
  trade: {
    name: 'City trades', group: 'Trade', icon: 'T5_MOUNT_OX', columns: STANDARD,
    intro: 'Buy in one city and sell for more in another, or relist in the same city.',
    filters: [BUY, SELL_TWO('order'), TAX, { key: 'route', type: 'seg', label: 'Route', value: 'any', options: [['any', 'Any'], ['travel', 'Between cities'], ['same', 'Same city']] },
      CITY('from', 'Buy in'), CITY('to', 'Sell in'), TIERS, ENCH, ROI, VOL('1'), AGE(12), TEXT],
    labels: { units: 'How many' },
  },
  enchant: {
    name: 'Enchanting', group: 'Trade', icon: 'T8_RELIC', columns: STANDARD,
    intro: 'Buy equipment, raise it with runes, souls or relics, and sell it at the higher level. The quality stays the same.',
    filters: [SELL(), TAX, WHERE, CITY('from', 'Buy in'), SHOP(GEAR), TIERS, ENCH, ROI, VOL('1'), AGE(3), TEXT],
    labels: { units: 'How many' },
  },
  craft: {
    name: 'Crafting', group: 'Make', icon: 'T6_2H_TOOL_HAMMER', columns: STANDARD, perFocus: true, bonus: (c) => !RAW.has(c) && !EDIBLE.test(c),
    intro: 'Weapons, armour, mounts and other crafts in the place that pays best. Finished items are counted as Normal quality, so better rolls are extra.',
    filters: [FOCUS, BUY, SELL(), TAX, SPOT('Craft in'), SUPPLY, WHERE, SHOP([...GEAR, ['mounts', 'Mounts'], ['other', 'Fish, extracts and tokens']]), TIERS, ENCH, ROI, VOL('1'), AGE(24), TEXT],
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
    filters: [BUY, SELL(), TAX, { ...CITY('city', 'Transmute in'), fees: ['stationFee'] }, TIERS, ENCH, ROI, VOL('1'), AGE(24), TEXT],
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
  farm: {
    name: 'Farming', group: 'Island', icon: 'T1_CARROT', columns: ['item', 'route', 'total', 'roi', 'days', 'profit', 'cost', 'net', 'vol', 'age'],
    intro: 'One full plot, collected once a day. Kept animals assume you already own them.',
    filters: [FOCUS, SHOP([['plant', 'Crops and herbs'], ['raise', 'Raise animals'], ['keep', 'Eggs and milk']]), SELL(), TAX, CITY('city', 'Island by', 'Best city'), VOL('1'), AGE(24), TEXT],
    labels: { profit: 'Profit per harvest', total: 'Per plot a day', days: 'Days' },
  },
  labour: {
    name: 'Labourers', group: 'Island', icon: 'T8_JOURNAL_MAGE_FULL', columns: ['item', 'route', 'profit', 'roi', 'cost', 'net', 'vol', 'age'],
    intro: 'Buy a full journal, hand it to a labourer and sell what they bring back. One job takes 22 hours.',
    filters: [BUY, SELL(), TAX, CITY('city', 'Buy in'), { ...TIERS, options: [2, 3, 4, 5, 6, 7, 8] }, AGE(24), TEXT],
    labels: { profit: 'Profit per job', net: 'Brings back' }, sort: 'profit',
  },
};

// The pages that are not a list of results.
export const PAGES = {
  overview: { name: 'Overview', group: 'Program', icon: 'QUESTITEM_TOKEN_ROYAL_T8' },
  prices: { name: 'Item prices', group: 'Trade', icon: 'T6_BAG' },
  settings: { name: 'Settings', group: 'Program', icon: 'T8_2H_TOOL_TRACKING' },
};

export const COLUMNS = {
  item: { label: 'Item' },
  route: { label: 'Where', left: true },
  cost: { label: 'You pay', sort: true, hide: 'hide-s hide-d' },
  net: { label: 'You get', hide: 'hide-s hide-d' },
  profit: { label: 'Profit each', sort: true, hide: 'hide-s' },
  roi: { label: 'Return', sort: true, hide: 'hide-s' },
  units: { label: 'How many', hide: 'hide-s' },
  days: { label: 'Days', hide: 'hide-s' },
  total: { label: 'Total profit', sort: true },
  perFocus: { label: 'Per focus point', sort: true, hide: 'hide-s' },
  vol: { label: 'Sold a day', sort: true, hide: 'hide-m hide-d' },
  age: { label: 'Oldest price', sort: true, hide: 'hide-s hide-d' },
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
