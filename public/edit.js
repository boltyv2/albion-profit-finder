// Double-click a price to use your own. One number can rest on several prices, so the editor lists all of them.
import { amount, h, post, QUALITY, silver, toast } from './dom.js';

const LABEL = { ask: 'Lowest listing', bid: 'Highest buy order', avg: 'Usual price', list: 'Your sell order', place: 'Your buy order', npc: 'Price at the merchant' };
export const what = (x) => `${LABEL[x.side]}${x.city ? ` in ${x.city}` : ''}${x.graded ? `, ${QUALITY[x.q]}` : ''}`;
const same = (a, b) => a.side === b.side && a.id === b.id && a.city === b.city && a.q === b.q;

let shut = null; // Closes the editor that is open.
export const editing = () => !!shut;

/** The different prices behind some ledger lines. */
export const pricesIn = (lines) => lines.map((l) => l.ref).filter((x, k, all) => x && all.findIndex((y) => y && same(x, y)) === k);

/**
 * Makes an element open the editor on double-click, or with Enter when it can take the focus.
 * `saved` gets the new state of the program, the changes that were made and the ones that undo them.
 */
export function editable(el, prices, saved, { focus = false } = {}) {
  if (!prices.length) return el;
  el.classList.add('price');
  if (prices.some((x) => x.own.length)) el.classList.add('mine');
  el.title = prices.some((x) => x.own.length) ? 'Your own price. Double-click to change it' : 'Double-click to use your own price';
  const open = (e) => { e.preventDefault(); e.stopPropagation(); getSelection()?.removeAllRanges(); edit(el, prices, saved); };
  el.addEventListener('dblclick', open);
  if (focus) {
    el.tabIndex = 0;
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === el) open(e); });
  }
  return el;
}

function edit(anchor, prices, saved) {
  shut?.();
  const send = async (changes) => {
    try {
      const state = await post('/api/prices', { prices: changes });
      shut?.();
      toast('Saved');
      saved(state, changes, changes.map((c) => {
        const x = prices.find((y) => y.id === c.id && y.city === c.city && y.q === c.q);
        return { ...c, price: x.own.includes(c.side) && x.side === c.side ? x.price : null };
      }));
    } catch (err) {
      toast(err.message);
    }
  };
  const change = (x, side, price) => ({ side, id: x.id, q: x.q, city: x.city, price });
  const rows = prices.map((x) => {
    const input = h('input', { class: 'field num', inputmode: 'numeric', value: x.price ? silver(x.price) : '', autocomplete: 'off', oninput: () => input.classList.remove('wrong') });
    return { x, input, el: h('label', {}, h('span', {}, x.name, h('small', {}, what(x), ['bid', 'list'].includes(x.side) ? ', before taxes' : '')), input) };
  });
  const own = prices.filter((x) => x.own.length);
  const form = h('form', {
    class: 'editor', role: 'dialog', 'aria-label': 'Use your own price',
    onsubmit: (e) => {
      e.preventDefault();
      const changes = [];
      for (const { x, input } of rows) {
        const n = amount(input.value);
        if (n === null || n < 1) { input.classList.add('wrong'); input.focus(); return; }
        if (Math.round(n) !== Math.round(x.price)) changes.push(change(x, x.side, Math.round(n)));
      }
      if (changes.length) send(changes);
      else shut();
    },
    onkeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); anchor.focus?.(); } },
  }, h('div', { class: 'list' }, rows.map((r) => r.el)),
  h('div', { class: 'actions' },
    own.length ? h('button', { class: 'btn plain', type: 'button', onclick: () => send(own.flatMap((x) => x.own.map((side) => change(x, side, null)))) }, own.length > 1 ? 'Use market prices' : 'Use the market price') : null,
    h('button', { class: 'btn', type: 'button', onclick: () => shut() }, 'Cancel'), h('button', { class: 'btn main-btn' }, 'Save')));

  document.body.append(form);
  const at = anchor.getBoundingClientRect();
  const left = Math.min(Math.max(8, at.right - form.offsetWidth), innerWidth - form.offsetWidth - 8);
  const below = at.bottom + 6 + form.offsetHeight <= innerHeight - 8;
  form.style.left = `${Math.max(8, left)}px`;
  form.style.top = `${below ? at.bottom + 6 : Math.max(8, Math.min(at.top - 6, innerHeight - 8) - form.offsetHeight)}px`;

  const outside = (e) => { if (!form.contains(e.target)) shut(); };
  shut = () => { shut = null; document.removeEventListener('pointerdown', outside, true); form.remove(); };
  document.addEventListener('pointerdown', outside, true);
  rows[0].input.focus();
  rows[0].input.select();
}
export const closeEditor = () => shut?.();
