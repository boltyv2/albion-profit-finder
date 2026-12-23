// The numbers of one craft the player sets up: whole materials, whole silver, every fee on its own.
// Nothing here touches the page, so the tests can run it too.

/** Share of the materials that comes back, from the summed production bonuses. */
export const returnRate = (bonus) => bonus / (1 + bonus);

/** The game rounds each fee up, on the whole lot. */
const feeOn = (total, rate) => (rate && total > 0 ? Math.max(1, Math.ceil(total * rate - 1e-9)) : 0);

/**
 * How many of one material to buy for a number of runs, and how many are left at the end. What comes back is used again,
 * but the last run still needs its full amount in hand.
 */
export function amounts(each, runs, rate) {
  const need = Math.ceil(each * runs - each * (runs - 1) * rate - 1e-9);
  return { need, left: Math.floor(need - each * runs * (1 - rate) + 1e-9) };
}

/** Focus efficiency points from spec levels. `set` lists the specs that count for an item: [spec, points per level]. */
export const pointsFrom = (set, levels) => (set || []).reduce((sum, [id, each]) => sum + each * (levels?.[id] || 0), 0);

/**
 * The chance of each quality, Normal first. Every 100 quality points give one more roll, and the best roll counts.
 * `one` holds the chances of a single roll. What is left below 100 points is the chance of yet another.
 */
export function qualityShares(points, one) {
  const more = Math.max(0, points) / 100;
  const sure = 1 + Math.floor(more);
  const extra = more - Math.floor(more);
  let below = 0;
  let before = 0;
  return one.map((p, k) => {
    below = k === one.length - 1 ? 1 : below + p;
    const upTo = below ** sure * (1 - extra + extra * below);
    const share = upTo - before;
    before = upTo;
    return share;
  });
}

export const focusEach = (base, points, perPoint) => base / perPoint ** ((points || 0) / 100);

/**
 * recipe     { n, product, nutrition, silver, weight, materials: [{ n, back, weight }] }
 * bonus      the production bonuses together
 * buys       one { price, order } for each material; `order` is a buy order, which costs the setup fee
 * sell       { price, order }; `order` is a sell order
 * leftovers  whether the materials that are left are sold again, at the price they were bought for
 */
export function calculate({ recipe, runs, bonus, stationFee, taxed, tax, setup, buys, sell, leftovers = true, other = 0 }) {
  const rate = returnRate(bonus);
  const saleOf = (count, price, order) => {
    const gross = count * price;
    const fees = { setup: taxed && order ? feeOn(gross, setup) : 0, tax: taxed ? feeOn(gross, tax) : 0 };
    return { count, price, gross, ...fees, net: gross - fees.setup - fees.tax };
  };
  const inputs = recipe.materials.map((m, k) => {
    // Some recipes give more of the product instead of materials back.
    const { need, left } = amounts(m.n, runs, m.back && !recipe.product ? rate : 0);
    const gross = need * buys[k].price;
    const fee = buys[k].order ? feeOn(gross, setup) : 0;
    return { need, left, price: buys[k].price, gross, setup: fee, total: gross + fee, back: leftovers && left ? saleOf(left, buys[k].price, true) : null };
  });
  const made = recipe.product ? Math.floor(recipe.n * runs * (1 + rate) + 1e-9) : recipe.n * runs;
  const output = saleOf(made, sell.price, sell.order);
  const craftFee = Math.round(recipe.nutrition * runs * stationFee / 100);
  const silverFee = Math.round(recipe.silver * runs);
  const sales = [output, ...inputs.map((x) => x.back).filter(Boolean)];
  const sum = (list, of) => list.reduce((s, x) => s + of(x), 0);
  const income = sum(sales, (x) => x.gross);
  const expenses = sum(inputs, (x) => x.total) + sum(sales, (x) => x.setup + x.tax) + craftFee + silverFee + other;
  return {
    rate, inputs, output, craftFee, silverFee, other, income, expenses, profit: income - expenses, roi: expenses > 0 ? (income - expenses) / expenses : 0,
    weightIn: sum(inputs.map((x, k) => x.need * recipe.materials[k].weight), (x) => x), weightOut: made * recipe.weight,
  };
}
