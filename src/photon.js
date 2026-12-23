// Unpacks what the game server sends. Albion uses the Photon network library, with values in its "protocol 18".
// How that is laid out was learned from the open-source Albion Online Data client (github.com/ao-data/albiondata-client).
const HEADER = 12;
const RELIABLE = 6;
const UNRELIABLE = 7;
const FRAGMENT = 8;
const RESPONSES = new Set([3, 7]);
const EVENT = 4;
const ENCRYPTED = 131;
const LARGEST = 8 * 1024 * 1024;

/** Reads values one after another. Anything that does not fit ends in an error, and the message is dropped. */
class Values {
  constructor(buf) { this.b = buf; this.at = 0; }
  take(n) {
    if (n < 0 || this.at + n > this.b.length) throw new RangeError('The message ends too early');
    this.at += n;
    return this.b.subarray(this.at - n, this.at);
  }
  byte() { return this.take(1)[0]; }
  short() { return this.take(2).readInt16LE(); }
  /** A whole number in as few bytes as it needs. */
  count() {
    let value = 0;
    for (let k = 0; k < 10; k++) {
      const b = this.byte();
      value += (b & 0x7f) * 2 ** (7 * k);
      if (b < 0x80) return value;
    }
    throw new RangeError('Not a number');
  }
  signed() { const n = this.count(); return n % 2 ? -(n + 1) / 2 : n / 2; }
  text() { return this.take(this.count()).toString('utf8'); }
  many(n, one) {
    if (n > this.b.length * 8) throw new RangeError('Too many');
    return Array.from({ length: n }, one);
  }
  table() {
    const out = {};
    for (let n = this.count(); n > 0; n--) { const key = this.byte(); out[key] = this.value(this.byte()); }
    return out;
  }
  pairs() {
    const [k, v] = [this.byte(), this.byte()];
    return this.many(this.count(), () => [this.value(k || this.byte()), this.value(v || this.byte())]);
  }
  custom() { return this.take(this.count()); }
  value(type) {
    if (type >= 0x80) return this.custom();
    switch (type) {
      case 0: case 8: return null;
      case 2: return this.byte() !== 0;
      case 3: return this.byte();
      case 4: return this.short();
      case 5: return this.take(4).readFloatLE();
      case 6: return this.take(8).readDoubleLE();
      case 7: return this.text();
      case 9: case 10: return this.signed();
      case 11: case 15: return this.byte();
      case 12: case 16: return -this.byte();
      case 13: case 17: return this.take(2).readUInt16LE();
      case 14: case 18: return -this.take(2).readUInt16LE();
      case 19: this.byte(); return this.custom();
      case 20: case 21: return this.pairs();
      case 23: return this.many(this.count(), () => this.value(this.byte()));
      case 24: case 26: return { code: this.byte(), values: this.table() };
      case 25: { const code = this.byte(); this.short(); this.value(this.byte()); return { code, values: this.table() }; }
      case 27: return false;
      case 28: return true;
      case 29: case 30: case 31: case 32: case 33: case 34: return 0;
      case 0x40: { const n = this.count(); const inner = this.byte(); return this.many(n, () => this.value(inner)); }
      default:
        if (type > 0x40) return this.list(type - 0x40);
        throw new RangeError(`Unknown kind of value ${type}`);
    }
  }
  /** A list in which everything is of one kind. */
  list(type) {
    const n = this.count();
    if (type === 3) return this.take(n);
    if (type === 2) { const bits = this.take(Math.ceil(n / 8)); return this.many(n, (_, k) => (bits[k >> 3] >> (k & 7) & 1) === 1); }
    if (type === 19) { this.byte(); return this.many(n, () => this.custom()); }
    return this.many(n, () => this.value(type));
  }
}

/**
 * One connection to a game server. `onEvent` and `onResponse` get the numbered values of each message.
 * `onLocked` gets the size of one that is encrypted, which nobody but the game can read.
 */
export class Connection {
  constructor({ onEvent, onResponse, onLocked = () => {} }) {
    this.onEvent = onEvent;
    this.onResponse = onResponse;
    this.onLocked = onLocked;
    this.parts = new Map(); // Long messages arrive in pieces.
  }

  /** The content of one packet. Windows may have joined several into one. */
  feed(buf) {
    let at = 0;
    while (at + HEADER <= buf.length) {
      const flag = buf[at + 2];
      if (flag === 1) return; // Encrypted.
      const commands = buf[at + 3];
      at += HEADER + (flag === 0xcc ? 4 : 0);
      if (!commands) return;
      for (let k = 0; k < commands; k++) {
        if (at + 12 > buf.length) return;
        const size = buf.readUInt32BE(at + 4);
        if (size < 12 || at + size > buf.length) return;
        this.command(buf[at], buf[at + 1], buf.subarray(at + 12, at + size));
        at += size;
      }
    }
  }

  command(kind, channel, body) {
    if (kind === RELIABLE) this.message(body);
    else if (kind === UNRELIABLE) this.message(body.subarray(4));
    else if (kind === FRAGMENT && body.length > 20) this.piece(channel, body);
  }

  piece(channel, body) {
    const key = `${channel}/${body.readUInt32BE(0)}`;
    const total = body.readUInt32BE(12);
    const from = body.readUInt32BE(16);
    const piece = body.subarray(20);
    if (!total || total > LARGEST || from + piece.length > total) return;
    let whole = this.parts.get(key);
    if (!whole) {
      if (this.parts.size >= 64) this.parts.delete(this.parts.keys().next().value); // A piece of the oldest got lost.
      this.parts.set(key, whole = { buf: Buffer.alloc(total), got: new Set(), size: 0 });
    }
    if (whole.buf.length !== total || whole.got.has(from)) return; // Sent again.
    piece.copy(whole.buf, from);
    whole.got.add(from);
    whole.size += piece.length;
    if (whole.size < total) return;
    this.parts.delete(key);
    this.message(whole.buf);
  }

  message(body) {
    if (body.length < 4) return;
    const kind = body[1];
    try {
      if (kind === EVENT) {
        if (body[2] === 3) return; // Someone moved. By far the most common, and in a form of its own.
        const v = new Values(body.subarray(3));
        this.onEvent(v.table());
      } else if (RESPONSES.has(kind)) {
        const v = new Values(body.subarray(3));
        const refused = v.short() !== 0;
        const remark = v.value(v.byte());
        if (refused) return; // The server said no.
        // The orders on the market stand where other answers have room for a remark, and then there is nothing after them.
        this.onResponse(Array.isArray(remark) ? { 0: remark } : v.table());
      } else if (kind === ENCRYPTED) {
        this.onLocked(body.length);
      }
    } catch (err) {
      if (!(err instanceof RangeError)) throw err;
    }
  }
}
