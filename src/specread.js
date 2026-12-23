// What a character's name and spec levels, and the server's global discount factor, look like in the messages of the game server.
const numbers = (x) => (Buffer.isBuffer(x) ? [...x] : Array.isArray(x) && x.every(Number.isInteger) ? x : null);

/** The factor on fixed silver fees, which comes with every greeting as a whole number of ten-thousandths. */
export const factorIn = (v) => (Number.isInteger(v[84]) && v[84] >= 1000 && v[84] <= 100_000 ? v[84] / 10_000 : null);

/** The message that greets a character: its own number, its name and where it is, among a lot more. */
export function whoIs(v) {
  if (!Buffer.isBuffer(v[1]) || v[1].length !== 16 || typeof v[2] !== 'string' || !/^[\p{L}\p{N}_-]{1,40}$/u.test(v[2]) || typeof v[8] !== 'string') return null;
  return { guid: v[1].toString('hex'), name: v[2] };
}

/**
 * The message with everything on the Destiny Board: what is finished (1), what is not (2) and the levels of that (3).
 * `order` is [id, has levels, neighbours] in the order of the game files, because the message only has numbers in that order.
 * It is known by its shape, not by its code, since the codes move with every big patch.
 * Gives null when it is another message, and what is `odd` when the numbers do not fit these game files.
 */
export function levelsIn(v, order) {
  const [done, open, levels] = [v[1] === undefined ? [] : numbers(v[1]), numbers(v[2]), numbers(v[3])];
  if (!done || !open || !levels || open.length !== levels.length || !open.length || done.length + open.length < 8) return null;
  if (Object.keys(v).some((k) => Number(k) > 9 && Number(k) < 250) || levels.some((n) => n < 0 || n > 120)) return null;
  const all = new Set([...done, ...open]);
  if (all.size !== done.length + open.length) return null;
  // Other messages have lists of the same shape, with the numbers of things and items in them. A board has only as many
  // numbers as there are specs, and some room for what the next patch adds.
  if ([...all].some((i) => i < 0 || i >= order.length * 1.2)) return null;
  // Whatever is unlocked is next to something else that is. With files from another patch the numbers have moved, and that breaks.
  // Even one is too many: a patch often moves only the last part, and then most of it still looks right.
  const lost = [...all].filter((i) => !order[i]?.[2].some((n) => all.has(n)));
  if (lost.length && all.size < 20) return null; // Too few to say that it was a board at all.
  if (lost.length) return { odd: lost.map((i) => order[i]?.[0] || i) };
  const out = {};
  for (const i of done) if (order[i]?.[1]) out[order[i][0]] = 100;
  open.forEach((i, k) => { if (order[i]?.[1] && levels[k]) out[order[i][0]] = levels[k]; });
  return { levels: out };
}
