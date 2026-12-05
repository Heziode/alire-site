// Tiny static server for the subpath oracle. node:http only.
//   node tests/support/serve.mjs <port> <prefix>      e.g. 4321 /alire/preview/v2/   or   4322 /
// - maps <prefix><path> -> dist/<path>, tries <path>.html, 404 -> dist/404.html (status 404)
// - ANY request outside the prefix gets a 404; only those carrying the per-run `x-oracle-run: $ORACLE_RUN`
//   header (sent by the Playwright browser contexts) are recorded (GET /__escapes returns them as JSON)
// - sends the same CSP the build wrote to dist/_headers, so CSP violations surface as console errors.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPortablePattern, patternMatches } from '../../scripts/write-headers.mjs';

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

// dist/_headers (Netlify / Cloudflare Pages format): a path pattern line, then indented "Name: value" lines. Only the STRICT common
// subset is implemented (scripts/write-headers.mjs, patternMatches): an exact path, or one trailing `/*` (prefix). Any other pattern
// (mid-segment splat, placeholder, host...) or a malformed line is an error, so a test can never pass on syntax a real host ignores.
const rules = [];
let headersText = null;
try { headersText = await readFile(join(dist, '_headers'), 'utf8'); } catch { /* no _headers yet: build not finished (reported below) */ }
if (headersText !== null) {
  let cur = null;
  for (const line of headersText.split('\n')) {
    if (line.trim() === '') continue;
    if (!/^\s/.test(line)) {
      const pattern = line.trimEnd();
      if (!isPortablePattern(pattern)) throw new Error(`${dist}/_headers: pattern ${JSON.stringify(pattern)} is outside the portable subset (exact path or one trailing /*)`);
      cur = { pattern, headers: [] };
      rules.push(cur);
      continue;
    }
    const m = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(line);
    if (!cur || !m) throw new Error(`${dist}/_headers: malformed line ${JSON.stringify(line)}`);
    cur.headers.push([m[1].toLowerCase(), m[2].trim()]);
  }
}
if (!rules.some((r) => r.headers.some(([n]) => n === 'content-security-policy'))) throw new Error(`${dist}/_headers has no CSP: run \`npm run build\` (and \`node scripts/build-fixture.mjs\` for the fixture site) first`);
/** headers of every rule matching a SITE path (prefix removed); repeated names are kept (several CSPs are all enforced) */
function headersFor(sitePath) {
  const out = {};
  for (const r of rules) if (patternMatches(r.pattern, sitePath)) for (const [n, v] of r.headers) (out[n] ??= []).push(v);
  return out;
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
  const send = (status, type, body, sitePath = '/') => {
    const h = headersFor(sitePath);
    const ct = h['content-type']?.at(-1) ?? type;
    delete h['content-type'];
    res.writeHead(status, { ...h, 'content-type': ct, 'cache-control': 'no-store' });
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
  if (body) return send(200, MIME[extname(file)] ?? 'application/octet-stream', body, '/' + rel);
  const nf = await readIfFile(join(dist, '404.html'));
  return send(404, MIME['.html'], nf ?? 'not found');
}).listen(port, '127.0.0.1', () => console.log(`serving ${dist} at http://127.0.0.1:${port}${prefix}`));
