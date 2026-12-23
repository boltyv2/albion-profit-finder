// The levels a character has on the Destiny Board. They decide how much focus every craft costs.
import { focusEach, pointsFrom } from './calc.js';
import { age, get, h, percent, pic, seg, silver, toast } from './dom.js';
import { PAGES } from './views.js';

const MOST = 30;
const FIRST = { id: 'first', name: '', levels: {}, points: {} };

/** The characters with something to call each of them, and which one counts. */
export function charactersOf({ characters, character }) {
  const list = characters.map((x, k) => ({ id: x.id, name: x.name || (characters.length > 1 ? `Character ${k + 1}` : 'your character'), empty: !Object.keys(x.levels).length && !Object.keys(x.points).length }));
  return { list, now: list.find((x) => x.id === character) || list[0] || null };
}
export const characterMenu = (settings, onpick) => {
  const { list, now } = charactersOf(settings);
  return h('select', { class: 'field', 'aria-label': 'Character', onchange: (e) => onpick(e.target.value) }, list.map((x) => h('option', { value: x.id, selected: x === now }, x.name)));
};

/** A level as it was typed, or null when it is not one. Nothing is level 0. */
const levelIn = (text) => (/^\s*\d{0,3}\s*$/.test(text) && Number(text) <= 100 ? Number(text) : null);

const NPCAP = 'https://npcap.com/#download';
/** What the reader is doing, or what it needs. */
function linkText({ status, read }, now, shown, pick, before) {
  const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
  if (status === 'nodriver') return ['This needs Npcap, a free driver for reading network traffic. The Albion Online Data client uses it too. ', link(NPCAP, 'Get Npcap'), ', install it, and tick this again.'];
  if (status === 'missing') return ['The file reader\\SpecReader.exe is missing. A virus scanner may have taken it away, or it was not unpacked with the rest.'];
  if (status === 'failed') return ['The reader could not start or found no network connection. It tries again by itself.'];
  if (read?.odd) return ['What the game sent does not match the game files here, probably because the game was updated. Newer files are being looked for. Until they are here your specs stay as they are.'];
  if (read?.at) { const min = Math.floor((now - read.at) / 60_000); return [h('b', {}, `Read ${read.count} specs of ${read.name}`), min < 1 ? ' just now. ' : ` ${age(min)} ago. `,
    read.id && read.id !== shown ? h('button', { class: 'btn plain', type: 'button', onclick: () => pick(read.id) }, 'Use these') : 'Log in to another character to read that one too.']; }
  const kept = before ? ' Until then the specs from last time are used.' : '';
  // The game sends the board at the login and in every new zone. Someone who was playing already has missed it.
  if (status === 'playing') return [h('b', { class: 'todo-now' }, 'Walk into another zone, or log out and in again.'), ` That is when the game sends your specs, and you were already playing when this started.${kept}`];
  return [`Ready. Now start the game and log in to a character.${kept}`];
}

let branch = 0; // Which part of the board is open. It lasts until the program closes.

export async function specsPage(main, app, save, current) {
  const board = await get('/api/specs').catch(() => null);
  if (!current()) return;
  const head = [h('h1', {}, PAGES.specs.name),
    h('p', { class: 'intro' }, 'Your levels on the Destiny Board, under crafting, refining and farming. Every page that uses focus counts with what it really costs you. Have them read from the game, or type them in. Changes are saved as you make them.')];
  if (!board) {
    main.replaceChildren(...head, h('p', { class: 'intro' }, 'The game files are still loading.'));
    setTimeout(() => { if (current()) specsPage(main, app, save, current); }, 2000);
    return;
  }
  const s = () => app.state.settings;
  const me = () => s().characters.find((x) => x.id === s().character) || s().characters[0] || FIRST;
  let levels = { ...me().levels };

  // One change at a time, each made on what the one before it left. The program may also have read a character meanwhile.
  let queue = Promise.resolve();
  const step = (make) => {
    queue = queue.then(async () => {
      app.state = await get('/api/state').catch(() => app.state);
      return save(make(s().characters.length ? s().characters : [FIRST]), () => {});
    });
    return queue;
  };
  const change = (make) => step((list) => { const { id } = me(); return { characters: list.map((x) => (x.id === id ? make(x) : x)), character: id }; });
  const keep = () => { const now = { ...levels }; return change((x) => ({ ...x, levels: now })); };

  /* ---------- Whose specs ---------- */

  const use = async (id) => { await step(() => ({ character: id })); open(); };
  const link = h('p', { class: 'dim', role: 'status' });
  const drawLink = () => link.replaceChildren(...(s().readGame ? linkText(app.state.reader, app.state.now, me().id, use, s().characters.some((x) => x.readAt)) : ['It only listens to what the game sends to this PC while you play, and changes nothing in the game. Your specs stay on this PC. It also keeps the Global discount factor up to date, and reads the market pages and trade mails you open. Settings has a switch for each.']));
  const fromGame = h('section', { class: 'fromgame' }, h('label', { class: 'check' }, h('input', {
    type: 'checkbox', checked: s().readGame, onchange: async (e) => { await save({ readGame: e.target.checked }, () => {}); drawLink(); },
  }), 'Read my specs from the game while I play'), link);
  // While this page is open, what comes in from the game shows at once, but not under someone who is typing.
  let seen = app.state.reader?.read?.changed;
  app.tick = () => {
    drawLink();
    const now = app.state.reader?.read?.changed;
    if (now === seen || (main.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox]), select'))) return;
    seen = now;
    open();
  };

  const who = h('div', { class: 'filters' });
  const old = h('div');
  function drawWho() {
    const several = s().characters.length > 1;
    let sure = false;
    const remove = h('button', {
      class: 'btn plain', type: 'button', onclick: async () => {
        if (!sure) { sure = true; remove.textContent = 'Click again to remove'; return; }
        const { id } = me();
        await step((list) => ({ characters: list.filter((x) => x.id !== id), character: '' }));
        open();
      },
    }, several ? 'Remove this character' : 'Clear everything');
    who.replaceChildren(...[
      several ? h('label', {}, 'Character', characterMenu(s(), use)) : null,
      h('label', {}, 'Name', h('input', { class: 'field', value: me().name, maxlength: 40, placeholder: several ? charactersOf(s()).now.name : 'My character', autocomplete: 'off', spellcheck: 'false', onchange: async (e) => { const name = e.target.value; await change((x) => ({ ...x, name })); drawWho(); } })),
      h('button', {
        class: 'btn', type: 'button', onclick: async () => {
          if (s().characters.length >= MOST) { toast(`${MOST} is the most you can have here`); return; }
          const id = Date.now().toString(36);
          await step((list) => ({ characters: [...list, { id, name: '', levels: {}, points: {} }], character: id }));
          open();
          who.querySelector('input').focus();
        },
      }, 'Add a character'),
      s().characters.length ? remove : null].filter(Boolean));
    const { readAt } = me();
    if (readAt) who.append(h('p', { class: 'dim' }, `Read from the game on ${new Date(readAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}. What you change here lasts until it is read again.`));
    const typed = Object.keys(me().points).length;
    old.replaceChildren(typed ? h('p', { class: 'notice' }, `You typed in focus efficiency for ${typed} ${typed > 1 ? 'categories' : 'category'} in an older version. It still counts for everything you have no levels for here.`,
      h('button', { class: 'btn plain', type: 'button', onclick: async () => { await change((x) => ({ ...x, points: {} })); drawWho(); } }, 'Forget it')) : '');
  }

  /* ---------- The board ---------- */

  const holder = h('div', { class: 'board' });
  let shown = []; // What to write again when a level changes.
  let text = '';
  let filled = false;

  function box(node, group) {
    let was = levels[node.id] || 0; // What a typing mistake goes back to.
    const el = h('input', {
      class: 'field num', inputmode: 'numeric', maxlength: 3, autocomplete: 'off', value: levels[node.id] || '', 'aria-label': `${node.name}, level`, placeholder: '0',
      onfocus: () => el.select(),
      oninput: () => {
        const n = levelIn(el.value);
        el.classList.toggle('wrong', n === null);
        set(node, n ?? was);
        effects();
      },
      onchange: () => {
        const mistake = el.classList.contains('wrong');
        el.value = was = levels[node.id] || '';
        el.classList.remove('wrong');
        if (mistake) toast('A level is a whole number from 0 to 100');
        else keep();
      },
      onkeydown: (e) => {
        if (e.key !== 'Enter') return;
        const all = [...holder.querySelectorAll('.spec input')];
        (all[all.indexOf(el) + (e.shiftKey ? -1 : 1)] || el).focus();
      },
    });
    group.push({ node, put: (n) => { set(node, n); el.value = n || ''; was = n; } });
    return el;
  }
  const set = (node, n) => { if (Number(n)) levels[node.id] = Number(n); else delete levels[node.id]; };

  /** How much less focus the item of each spec costs, with all the others that count for it. */
  function effects() {
    for (const { node, out } of shown) {
      const points = pointsFrom(node.set, levels);
      out.textContent = points ? `−${percent(1 - focusEach(1, points, board.perPoint))}` : '';
      out.title = points ? `${silver(points)} focus efficiency` : '';
    }
  }

  function card(g) {
    const boxes = [];
    const row = (node) => {
      const out = h('span', { class: 'num good' });
      const tier = /^CRAFT_REFINE_.*_T(\d)$/.exec(node.id)?.[1];
      if (node.set) shown.push({ node, out });
      return h('label', { class: `spec ${node.main ? 'main' : ''}` }, pic(node.icon), node.main ? h('h3', {}, node.name, h('small', {}, 'Counts for all of these')) : h('span', { class: 'name' }, node.name, tier ? h('small', { class: 'level' }, h('span', { class: `t${tier}` }, `Tier ${tier}`)) : null), out, box(node, boxes));
    };
    const rows = g.nodes.map(row);
    const all = h('input', {
      class: 'field num', inputmode: 'numeric', maxlength: 3, autocomplete: 'off', placeholder: '0', 'aria-label': `${g.name}: the same level for every spec`,
      onchange: () => {
        if (all.value.trim() === '') return;
        const n = levelIn(all.value);
        if (n === null) toast('A level is a whole number from 0 to 100');
        else {
          for (const b of boxes) if (!b.node.main) b.put(n);
          effects();
          keep();
        }
        all.value = '';
      },
    });
    const several = g.nodes.filter((n) => !n.main).length > 1;
    return h('section', { class: 'specs' }, g.nodes.some((n) => n.main) ? null : h('h3', { class: 'spec' }, pic(g.icon), g.name), rows,
      several ? h('label', { class: 'same' }, h('span', {}, g.nodes.some((n) => n.main) ? 'Set all except the first to' : 'Set all to'), all) : null);
  }

  function draw() {
    const word = text.trim().toLowerCase();
    const every = board.branches.flatMap((b) => b.groups);
    const has = (x) => x.toLowerCase().includes(word);
    const groups = (word || filled ? every : board.branches[branch].groups)
      .filter((g) => !word || has(g.name) || g.nodes.some((n) => has(n.name))).filter((g) => !filled || g.nodes.some((n) => levels[n.id]));
    shown = [];
    holder.replaceChildren(...(groups.length ? groups.map(card) : [h('p', { class: 'intro' }, word ? 'No spec has that name.' : 'You have not typed in any levels yet.')]));
    tabs.hidden = !!word || filled;
    effects();
  }
  const tabs = seg(board.branches.map((b, k) => [k, b.name]), branch, (k) => { branch = k; draw(); }, 'Part of the Destiny Board');
  tabs.classList.add('wrap');
  let wait;
  const find = h('div', { class: 'filters' },
    h('label', {}, 'Find a spec', h('input', { class: 'field', type: 'search', placeholder: 'Claymore', autocomplete: 'off', oninput: (e) => { clearTimeout(wait); wait = setTimeout(() => { text = e.target.value; draw(); }, 150); } })),
    h('label', {}, h('span', { class: 'check' }, h('input', { type: 'checkbox', onchange: (e) => { filled = e.target.checked; draw(); } }), 'Only what I have filled in')));

  /** Everything again, for another character. */
  function open() {
    levels = { ...me().levels };
    drawLink();
    drawWho();
    draw();
  }
  main.replaceChildren(...head, fromGame, who, old, find, tabs,
    h('p', { class: 'dim hint' }, 'The green number is how much less focus that item costs you, with every spec that counts for it. Press Enter to go to the next box.'), holder);
  open();
}
