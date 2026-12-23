// Listens along with the game, when the player has asked for it. The helper passes on what the server sends, and this reads it.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';
import { GameReader } from './gameread.js';

const HELPER = path.join(ROOT, 'reader', 'SpecReader.exe');
const NO_DRIVER = 3;
const TRY_AGAIN = 30_000;
const SILENT = 60_000; // A running game is never quiet for this long.

/** Cuts what the helper writes into its messages: a length, a kind and the content. */
export function messages(onMessage) {
  let rest = Buffer.alloc(0);
  return (chunk) => {
    rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    let at = 0;
    while (rest.length - at >= 5) {
      const size = rest.readUInt32LE(at);
      if (rest.length - at < 4 + size) break;
      onMessage(rest[at + 4], rest.subarray(at + 5, at + 4 + size));
      at += 4 + size;
    }
    rest = rest.subarray(at);
  };
}

export class GameLink {
  /** `on` is what the reader needs: the order of the board, and whom to tell about each thing it finds. */
  constructor({ helper = HELPER, args = [], ...on }) {
    this.reader = new GameReader(on);
    this.helper = helper;
    this.args = args;
    this.child = null;
    this.status = 'off'; // off, starting, listening, playing, nodriver, missing or failed
  }

  /** What to tell the player: `playing` only while the game is really sending something. */
  get doing() {
    return this.status === 'playing' && Date.now() - this.heard > SILENT ? 'listening' : this.status;
  }

  start() {
    if (this.child || this.status === 'starting') return;
    clearTimeout(this.again);
    if (!existsSync(this.helper)) { this.status = 'missing'; return; }
    this.status = 'starting';
    const child = spawn(this.helper, this.args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    this.child = child;
    child.stdin.on('error', () => {}); // It stopped first.
    child.stdout.on('data', messages((kind, body) => {
      if (this.child !== child) return;
      if (kind === 1 && body.length > 6) {
        this.status = 'playing';
        this.heard = Date.now();
        this.reader.packet([...body.subarray(0, 4)].join('.'), body.readUInt16BE(4), body.subarray(6));
      } else if (kind === 2) this.status = body.toString('utf8').startsWith('listening') ? 'listening' : 'failed';
    }));
    const over = (status) => {
      if (this.child !== child) return;
      this.child = null;
      this.status = status;
      if (status === 'failed') this.again = setTimeout(() => this.start(), TRY_AGAIN).unref();
    };
    child.on('error', () => over('failed')); // Often a virus scanner that holds it back.
    child.on('exit', (code) => over(code === NO_DRIVER ? 'nodriver' : 'failed'));
  }

  stop() {
    clearTimeout(this.again);
    const { child } = this;
    this.child = null;
    this.status = 'off';
    child?.stdin.end(); // It stops by itself when nobody is there to listen.
    child?.kill();
  }
}
