// What the pages are built from: a menu icon for each, limits that can say what they are set to, and the files they need.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { COLUMNS, DOWNLOAD, PAGES, REPO, tipLink, VIEWS } from '../public/views.js';

const read = (f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('every page has an icon in the menu', async () => {
  globalThis.document = { createElementNS: () => ({ setAttribute() {}, append() {} }) };
  const { line } = await import('../public/icons.js');
  for (const name of [...Object.keys(VIEWS), ...Object.keys(PAGES), 'choices', 'refresh', 'close', 'tips', 'repo']) assert.doesNotThrow(() => line(name), name);
});

test('a limit says what it is set to, for its usual value and for every other choice', () => {
  let n = 0;
  for (const [name, v] of [...Object.entries(VIEWS), ...Object.entries(PAGES)]) for (const f of v.filters || []) {
    if (!f.say) continue;
    for (const value of [f.value ?? '', ...(f.options || []).map(([x]) => x), ...(f.options ? [] : [0, 12, '30'])]) {
      const text = f.say(value);
      assert.equal(typeof text, 'string', `${name} ${f.key} ${value}`);
      assert.ok(text.length > 3 && !/undefined|NaN|null/.test(text), `${name} ${f.key} ${value}: ${text}`);
      n++;
    }
  }
  assert.ok(n > 100);
});

test('the styles know every column that can be hidden, and bring everything they use themselves', () => {
  const css = read('app.css');
  for (const c of Object.values(COLUMNS)) if (c.hide) assert.ok(css.includes(`.${c.hide} { display: none; }`), c.hide);
  for (const [, url] of css.matchAll(/url\("([^"]+)"\)/g)) assert.ok(url.startsWith('data:') || fs.existsSync(new URL(`../public${url}`, import.meta.url)), url);
  assert.ok(!/@import|https?:\/\/(?!www\.w3\.org)/.test(css));
  assert.match(read('fonts/OFL.txt'), /SIL Open Font License/);
  assert.match(read('icons-LICENSE.txt'), /ISC License/);
});

test('the link for tips opens the form with the label tips, and tells no more than the version', () => {
  const url = new URL(tipLink('2.0'));
  assert.equal(url.origin + url.pathname, `${REPO}/issues/new`);
  assert.deepEqual([...url.searchParams], [['template', 'tips.yml'], ['labels', 'tips'], ['version', '2.0']]);
  assert.equal(DOWNLOAD, `${REPO}/releases/latest`);
  const form = fs.readFileSync(new URL('../.github/ISSUE_TEMPLATE/tips.yml', import.meta.url), 'utf8');
  assert.match(form, /^labels: \["tips"\]$/m);
  assert.match(form, /^ {4}id: version$/m);
});
