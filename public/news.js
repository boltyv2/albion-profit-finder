// Messages about alerts: one from Windows when that is allowed, and always one in the corner of the program.
import { h, pic } from './dom.js';
import { line } from './icons.js';

const KEY = 'newsAt';
let last = Number(localStorage.getItem(KEY)) || Date.now();
const LINGER = 60_000;

export const canNotify = () => ('Notification' in window ? Notification.permission : 'denied');
export const askToNotify = () => Notification.requestPermission();

/** Tells everything that is new since the last time. `news` has the newest first. */
export function tellNews(news = []) {
  const fresh = news.filter((x) => x.at > last).reverse();
  if (!fresh.length) return;
  last = Math.max(...fresh.map((x) => x.at));
  try { localStorage.setItem(KEY, String(last)); } catch { /* Then it is told once more after a restart. */ }
  for (const x of fresh) show(x);
}

export function show(x) {
  const go = () => { window.focus(); location.hash = x.link; };
  if (canNotify() === 'granted') {
    const n = new Notification(x.title, { body: x.text, icon: x.icon ? `/icon/${encodeURIComponent(x.icon)}.png?q=${x.q || 1}` : '/icon.svg', tag: `${x.alert || 'test'} ${x.at}` });
    n.addEventListener('click', () => { go(); n.close(); });
  }
  let box = document.getElementById('news');
  if (!box) document.body.append(box = h('div', { id: 'news', role: 'status' }));
  const card = h('div', { class: 'card' }, x.icon ? pic(x.icon, x.q || 1) : null,
    h('a', { href: `#${x.link}`, onclick: () => card.remove() }, h('b', {}, x.title), h('span', {}, x.text)),
    h('button', { class: 'close', type: 'button', 'aria-label': 'Close this message', onclick: () => card.remove() }, line('close')));
  box.prepend(card);
  while (box.children.length > 4) box.lastChild.remove();
  setTimeout(() => card.remove(), LINGER);
}
