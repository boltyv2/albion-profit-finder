// Shares out the plots of every island over what pays best, within what the markets take in a day.

/**
 * One entry of `options` is one thing to do on one island:
 *   ground, places  the island, and how many plots it has
 *   worth           profit a day of one plot
 *   boosted, focus  the same with focus, and the focus one takes a day
 *   sale, room, each  what it sells and where, how much of that sells in a day, and how much one plot gives
 * @returns {{option: object, units: number, focused: number}[]}
 */
export function fill(options, { focus = 0 } = {}) {
  const left = new Map(options.map((o) => [o.ground, o.places]));
  const room = new Map(options.map((o) => [o.sale, o.room]));
  const touched = new Set();
  const taken = new Map();
  const take = (o, most, focused) => {
    // The first one always fits: a market that takes less than one a day still takes one now and then.
    const fits = Math.max(touched.has(o.sale) ? 0 : 1, Math.floor(room.get(o.sale) / o.each + 1e-9));
    const n = Math.min(left.get(o.ground), fits, most);
    if (!(n > 0)) return;
    left.set(o.ground, left.get(o.ground) - n);
    room.set(o.sale, room.get(o.sale) - n * o.each);
    touched.add(o.sale);
    const t = taken.get(o) || { option: o, units: 0, focused: 0 };
    t.units += n;
    if (focused) t.focused += n;
    taken.set(o, t);
  };
  // Focus goes first, where each point adds most compared with the best the same plot can do without it.
  if (focus > 0) {
    const plain = new Map();
    for (const o of options) plain.set(o.ground, Math.max(plain.get(o.ground) || 0, o.worth));
    const gain = (o) => (o.boosted - plain.get(o.ground)) / o.focus;
    for (const o of options.filter((x) => x.focus > 0 && gain(x) > 0).sort((a, b) => gain(b) - gain(a))) {
      const before = taken.get(o)?.units || 0;
      take(o, Math.floor(focus / o.focus), true);
      focus -= ((taken.get(o)?.units || 0) - before) * o.focus;
    }
  }
  for (const o of options.filter((x) => x.worth > 0).sort((a, b) => b.worth - a.worth)) take(o, Infinity, false);
  return [...taken.values()];
}
