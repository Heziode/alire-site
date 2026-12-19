// Tiny static server for the subpath oracle. node:http only.
//   node tests/support/serve.mjs <port> <prefix>      e.g. 4321 /alire/preview/v2/   or   4322 /
//   (the e2e block 4321–4324 moves with E2E_PORT, see tests/support/e2e-port.ts)
// - maps <prefix><path> -> dist/<path>, tries <path>.html, 404 -> dist/404.html (status 404)
// - ANY request outside the prefix gets a 404; only those carrying the per-run `x-oracle-run: $ORACLE_RUN`
//   header (sent by the Playwright browser contexts) are recorded (GET /__escapes returns them as JSON)
// - sends no CSP header, like GitHub Pages: the <meta> CSP of each page is the only policy, so violations of it surface as console errors.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
// DIST_DIR: the tombstone-fixture site (scripts/build-fixture.mjs) is served by a third instance.
const dist = resolve(root, process.env.DIST_DIR ?? 'dist');
const port = Number(process.argv[2]);
let prefix = process.argv[3] ?? '/';
if (!prefix.endsWith('/')) prefix += '/';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
};

// Like GitHub Pages, the production host, this server sends NO Content-Security-Policy (nor any other custom) header: the only
// policy in force is the <meta> tag scripts/write-headers.mjs injects into every page, so the e2e tests prove that tag alone is
// enforced. A dist without that tag is a build that did not finish: refuse to serve it.
let home = '';
try { home = await readFile(join(dist, 'index.html'), 'utf8'); } catch { /* reported below */ }
if (!home.includes('<meta http-equiv="Content-Security-Policy" data-alire-csp content="')) {
  throw new Error(`${dist}/index.html has no generated CSP <meta>: run \`npm run build\` (and \`node scripts/build-fixture.mjs\` for the fixture site) first`);
}

const run = process.env.ORACLE_RUN;
if (!run) throw new Error('ORACLE_RUN is required (set by playwright.config.ts)');
const escapes = [];

async function readIfFile(p) {
  try { if ((await stat(p)).isFile()) return await readFile(p); } catch { /* not found */ }
  return null;
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (status, type, body) => {
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(body);
  };
  if (url.pathname === '/__escapes') return send(200, MIME['.json'], JSON.stringify(escapes));
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { return send(400, 'text/plain', 'bad request'); }
  if (!pathname.startsWith(prefix)) {
    if (req.headers['x-oracle-run'] === run) escapes.push(`${req.method} ${req.url} (referer: ${req.headers.referer ?? "none"}, sec-purpose: ${req.headers["sec-purpose"] ?? "-"})`);
    return send(404, 'text/plain', 'outside prefix');
  }
  const tail = pathname.slice(prefix.length);
  const rel = tail === '' ? '' : normalize(tail).replace(/^(\.\.[/\\])+/, '');
  const base = join(dist, rel);
  if (!base.startsWith(dist)) return send(403, 'text/plain', 'forbidden');
  let file = base;
  let body = null;
  if (rel === '' || rel.endsWith('/')) { file = join(base, 'index.html'); body = await readIfFile(file); }
  else { body = (await readIfFile(base)) ?? (file = base + '.html', await readIfFile(base + '.html')); }
  if (body) return send(200, MIME[extname(file)] ?? 'application/octet-stream', body);
  const nf = await readIfFile(join(dist, '404.html'));
  return send(404, MIME['.html'], nf ?? 'not found');
}).listen(port, '127.0.0.1', () => console.log(`serving ${dist} at http://127.0.0.1:${port}${prefix}`));
