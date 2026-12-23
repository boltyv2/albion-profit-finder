/** Builds elements. Text is always set as text, never as markup. */
export function h(tag, props = {}, ...kids) {
  const el = tag === 'svg' || h.svg.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
h.svg = new Set(['g', 'path', 'line', 'rect', 'circle', 'text']);

export const silver = (n) => (n === null || n === undefined ? '' : Math.round(n).toLocaleString('en-US'));
/** Reads "5m", "2.5 m", "800k" and "5,000,000". */
export function amount(text) {
  const m = /^\s*([\d.,\s]+)\s*([km]?)\s*$/i.exec(text);
  if (!m) return null;
  const unit = { k: 1e3, m: 1e6 }[m[2].toLowerCase()];
  const n = unit ? Number(m[1].replace(',', '.').replace(/\s/g, '')) * unit : Number(m[1].replace(/[,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}
export const small = (n) => (n >= 10 || Number.isInteger(n) ? silver(n) : n.toLocaleString('en-US', { maximumFractionDigits: 1 }));
export const percent = (x) => `${Math.round(x * 100).toLocaleString('en-US')}%`;
/** 0.025 as "2.5%". */
export const rate = (x) => `${Number((x * 100).toFixed(1))}%`;
/** Seconds as something to say: "about 40 seconds", "about 2 minutes". */
export function about(seconds) {
  if (seconds <= 50) return `about ${Math.max(10, Math.ceil(seconds / 10) * 10)} seconds`;
  const min = Math.ceil(seconds / 60);
  return `about ${min} minute${min > 1 ? 's' : ''}`;
}
export function age(min) {
  if (min < 1) return 'now';
  if (min < 60) return `${min} min`;
  if (min < 60 * 48) return `${Math.round(min / 60)} h`;
  return `${Math.round(min / 1440)} days`;
}
export const ageEl = (min) => h('span', { class: `age num ${min > 720 ? 'old' : min > 120 ? 'mid' : ''}` }, age(min));
const cityClass = (city) => `city-${city.toLowerCase().replace(/[^a-z]+/g, '-')}`;
export const flag = (city) => h('span', { class: `flag ${cityClass(city)}`, 'aria-hidden': 'true' });
/** A place with its pennant. `as` is the city or kind of place whose colour it wears, when it has a name of its own. */
export const stop = (city, extra, as) => h('span', { class: `stop ${cityClass(as || city)}` }, flag(as || city), h('span', { class: 'where' }, city), extra ? h('small', {}, extra) : null);

/** "6.1" in the colours the game itself gives that tier and enchantment. */
export const level = (tier, ench) => h('span', { class: 'level' }, h('span', { class: `t${tier}` }, String(tier)), h('span', { class: `e${ench}` }, `.${ench}`));

export const QUALITY = ['', 'Normal', 'Good', 'Outstanding', 'Excellent', 'Masterpiece'];

export function pic(id, q = 1, large = false) {
  const img = h('img', { src: `/icon/${encodeURIComponent(id)}.png?q=${q}`, alt: '', loading: 'lazy', width: 40, height: 40 });
  img.addEventListener('error', () => { img.style.visibility = 'hidden'; });
  if (large) {
    const big = new Image();
    big.onload = () => { img.src = big.src; };
    big.src = `/icon/${encodeURIComponent(id)}.png?q=${q}&size=large`;
  }
  return img;
}

export async function get(path) {
  const res = await fetch(path);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `The program answered ${res.status}`);
  return data;
}
export async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `The program answered ${res.status}`);
  return data;
}

let timer;
export function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(timer);
  timer = setTimeout(() => el.classList.remove('on'), 1800);
}

export function seg(options, value, onpick, label) {
  const box = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  for (const [v, text] of options) {
    box.append(h('button', {
      type: 'button', 'aria-pressed': String(v === value),
      onclick: (e) => {
        for (const b of box.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
        onpick(v);
      },
    }, text));
  }
  return box;
}
