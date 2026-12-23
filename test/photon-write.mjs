// Writes messages the way the game server does, so the tests can read them back.
export const varint = (n) => { const out = []; while (n >= 0x80) { out.push(n % 128 + 128); n = Math.floor(n / 128); } out.push(n); return Buffer.from(out); };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const i16 = (n) => { const b = Buffer.alloc(2); b.writeInt16LE(n); return b; };
export const bytes = (list) => Buffer.concat([Buffer.from([0x43]), varint(list.length), Buffer.from(list)]);
export const shorts = (list) => Buffer.concat([Buffer.from([0x44]), varint(list.length), ...list.map(i16)]);
export const bools = (list) => { const b = Buffer.alloc(Math.ceil(list.length / 8)); list.forEach((x, k) => { if (x) b[k >> 3] |= 1 << (k & 7); }); return Buffer.concat([Buffer.from([0x42]), varint(list.length), b]); };
export const text = (s) => { const b = Buffer.from(s); return Buffer.concat([Buffer.from([7]), varint(b.length), b]); };
export const int = (n) => Buffer.concat([Buffer.from([9]), varint(n < 0 ? -n * 2 - 1 : n * 2)]);
export const table = (o) => Buffer.concat([varint(Object.keys(o).length), ...Object.entries(o).flatMap(([k, v]) => [Buffer.from([Number(k)]), v])]);
export const event = (code, values) => Buffer.concat([Buffer.from([0xf3, 4, 1]), table({ ...values, 252: Buffer.concat([Buffer.from([4]), i16(code)]) })]);
export const response = (code, values, refused = 0) => Buffer.concat([Buffer.from([0xf3, 3, 1]), i16(refused), Buffer.from([8]), table({ ...values, 253: Buffer.concat([Buffer.from([4]), i16(code)]) })]);
const command = (kind, body, seq = 1) => Buffer.concat([Buffer.from([kind, 0, 1, 4]), u32(body.length + 12), u32(seq), body]);
export const packet = (...commands) => Buffer.concat([Buffer.from([0, 0, 0, commands.length]), u32(1234), u32(0x1f2e3d4c), ...commands]);
export const reliable = (message) => command(6, message);
/** One long message in pieces of `size` bytes. */
export function pieces(message, size, start = 77) {
  const n = Math.ceil(message.length / size);
  return Array.from({ length: n }, (_, k) => packet(command(8, Buffer.concat([u32(start), u32(n), u32(k), u32(message.length), u32(k * size), message.subarray(k * size, (k + 1) * size)]), start + k)));
}
export const join = (name, guid, factor = 11_560) => response(2, { 0: int(4711), 1: bytes([...Buffer.from(guid, 'hex')]), 2: text(name), 8: text('3004'), 58: text('Some Guild'), 84: int(factor) });
export const board = ({ done, open, levels }) => event(151, { 0: int(4711), 1: shorts(done), 2: shorts(open), 3: bytes(levels), 4: bools(done.map(() => true)), 5: bools(open.map((_, k) => k % 3 === 0)) });

/** A character that has unlocked `size` things on the board, each next to something it had before. */
export function character(order, size, seed = 1) {
  let r = seed;
  const random = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  const root = order.findIndex(([id]) => id === 'CRAFT_TRAINEE');
  const have = new Set([root]);
  for (let guard = 0; have.size < size && guard < 1e5; guard++) {
    const from = [...have][Math.floor(random() * have.size)];
    const next = order[from][2];
    if (next.length) have.add(next[Math.floor(random() * next.length)]);
  }
  const all = [...have].sort((a, b) => a - b);
  const done = all.filter((i) => i === root || random() < 0.3);
  const open = all.filter((i) => !done.includes(i));
  return { done, open, levels: open.map((i) => (order[i][1] ? Math.floor(random() * 100) : 0)) };
}

/** An answer whose remark is a list of texts, which is how the orders on the market come. */
export const texts = (list) => Buffer.concat([Buffer.from([0x47]), varint(list.length), ...list.flatMap((s) => { const b = Buffer.from(s); return [varint(b.length), b]; })]);
export const ints = (list) => Buffer.concat([Buffer.from([0x49]), varint(list.length), ...list.map((n) => varint(n < 0 ? -n * 2 - 1 : n * 2))]);
export const orders = (list) => Buffer.concat([Buffer.from([0xf3, 3, 1]), i16(0), texts(list.map((o) => JSON.stringify(o)))]);
export const locked = (size) => Buffer.concat([Buffer.from([0xf3, 131]), Buffer.alloc(size, 9)]);
export const hello = (place) => response(2, { 1: bytes(Array(16).fill(3)), 2: text('Rowan'), 8: text(place), 84: int(11_560) });
