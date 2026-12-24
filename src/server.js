import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { PORT, ROOT } from './config.js';
import { icon } from './icons.js';
import { Service, VIEWS } from './service.js';

const PUBLIC = path.join(ROOT, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png', '.woff2': 'font/woff2' };
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const ORIGINS = new Set([...HOSTS].map((h) => `http://${h}`));

const service = new Service();

const server = http.createServer(async (req, res) => {
  try {
    // Only this computer, and only pages from this program: a website open in the browser cannot reach in.
    if (!HOSTS.has(req.headers.host)) return send(res, 403, { error: 'Not allowed' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === 'POST') return await post(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Not allowed' });
    if (url.pathname.startsWith('/api/')) return await api(res, url);
    if (url.pathname.startsWith('/icon/')) return await picture(res, url);
    return await file(res, url);
  } catch (err) {
    console.error(err);
    return send(res, 500, { error: err.message });
  }
});

async function api(res, url) {
  const [, , name, arg] = url.pathname.split('/').map(decodeURIComponent);
  if (name === 'ping') return send(res, 200, { app: 'albion-profit-finder' });
  if (name === 'state') return send(res, 200, service.state());
  if (!service.game || !service.market) return send(res, 503, { error: 'Still starting' });
  const query = Object.fromEntries(url.searchParams);
  if (name === 'find' && Object.hasOwn(VIEWS, arg || '')) return send(res, 200, await service.find(arg, query));
  if (name === 'overview') return send(res, 200, await service.overview(query));
  if (name === 'search') return send(res, 200, service.search(query.text || '', { made: query.made === '1' }));
  if (name === 'traded') return send(res, 200, await service.traded());
  if (name === 'specs') return send(res, 200, service.specs());
  if (name === 'places') return send(res, 200, service.places());
  if (name === 'own') return send(res, 200, service.ownPrices());
  if (name === 'trip') return send(res, 200, await service.trips(query));
  if (name === 'day') return send(res, 200, await service.day(query));
  if (name === 'next') return send(res, 200, await service.nextSpec(query));
  if (name === 'ages') return send(res, 200, service.ages(url.searchParams.getAll('of')));
  if (name === 'backup') {
    // Where the program stands on this PC is nobody's business, in case the file is passed on.
    const { folder, ...own } = service.backup.make();
    res.setHeader('content-disposition', `attachment; filename="albion-profit-finder-${new Date().toLocaleDateString('sv-SE')}.json"`);
    return send(res, 200, own);
  }
  if (name === 'alerts') return send(res, 200, service.alertList());
  if (name === 'log') return send(res, 200, service.logView());
  if (name === 'manual') {
    const craft = service.manual(arg);
    return craft ? send(res, 200, craft) : send(res, 404, { error: 'That item cannot be crafted' });
  }
  if (name === 'item') {
    const item = service.item(arg);
    return item ? send(res, 200, item) : send(res, 404, { error: 'No such item' });
  }
  if (name === 'history' && service.game.byId.has(arg)) {
    return send(res, 200, await service.history(arg, /^[1-5]$/.test(query.q) ? query.q : '1'));
  }
  return send(res, 404, { error: 'Not found' });
}

async function post(req, res, url) {
  if (!ORIGINS.has(req.headers.origin) || !/^application\/json\b/.test(req.headers['content-type'] || '')) {
    return send(res, 403, { error: 'Not allowed' });
  }
  let body = '';
  for await (const part of req) {
    body += part;
    // A backup has the whole log in it.
    if (body.length > (url.pathname === '/api/backup' ? 20_000_000 : 1_000_000)) return send(res, 413, { error: 'Too much' });
  }
  if (url.pathname === '/api/refresh') {
    service.refresh();
    return send(res, 200, service.state());
  }
  let input;
  try {
    input = JSON.parse(body);
  } catch {
    return send(res, 400, { error: 'Not valid JSON' });
  }
  if (url.pathname === '/api/settings') {
    await service.setSettings(input);
    return send(res, 200, service.state());
  }
  if (url.pathname === '/api/prices' || url.pathname === '/api/prices/clear') {
    if (!service.game || !service.market) return send(res, 503, { error: 'Still starting' });
    if (url.pathname.endsWith('/clear')) await service.clearPrices();
    else if (!await service.setPrices(input?.prices)) return send(res, 400, { error: 'That is not a price' });
    return send(res, 200, service.state());
  }
  if (url.pathname === '/api/alerts' || url.pathname === '/api/log') {
    if (!service.game || !service.market) return send(res, 503, { error: 'Still starting' });
    if (url.pathname === '/api/alerts') return await service.setAlerts(input?.alerts) ? send(res, 200, service.alertList()) : send(res, 400, { error: 'That alert is not complete' });
    return await service.setLog(input) ? send(res, 200, service.logView()) : send(res, 400, { error: 'That is not complete' });
  }
  if (url.pathname === '/api/backup') {
    if (!service.game || !service.market) return send(res, 503, { error: 'Still starting' });
    if (input?.skip === true) { await service.setSettings({}); await service.backup.decided(); return send(res, 200, service.state()); }
    return await service.restore(input?.backup) ? send(res, 200, service.state()) : send(res, 400, { error: 'That is not a backup of this program' });
  }
  return send(res, 404, { error: 'Not found' });
}

async function picture(res, url) {
  const name = decodeURIComponent(url.pathname.slice(6)).replace(/\.png$/, '');
  const data = await icon(name, url.searchParams.get('q') || '1', url.searchParams.get('size') || 'small');
  if (!data) return send(res, 404, { error: 'No picture' });
  res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=604800' });
  return res.end(data);
}

async function file(res, url) {
  const wanted = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
  const type = TYPES[path.extname(wanted)];
  if (!wanted.startsWith(PUBLIC + path.sep) || !type) return send(res, 404, { error: 'Not found' });
  let data;
  try {
    data = await fs.readFile(wanted);
  } catch {
    return send(res, 404, { error: 'Not found' });
  }
  res.writeHead(200, {
    'content-type': type, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  });
  return res.end(data);
}

function send(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(JSON.stringify(data));
}

server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use.` : err.message);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Albion Profit Finder is running at http://127.0.0.1:${PORT}`);
  service.start();
});

// Started by the launcher: stop when the launcher is gone, so nothing is left running in the background.
const parent = Number(process.argv.find((a) => a.startsWith('--parent='))?.slice(9));
if (parent) {
  setInterval(() => {
    try {
      process.kill(parent, 0);
    } catch (err) {
      if (err.code === 'ESRCH') process.exit(0);
    }
  }, 2000).unref();
}
