// Demo-mode gate (docs/themes.md), `npm run test:demo`: builds the smoke theme as a vote sub-site (ALIRE_THEME=99-smoke ALIRE_DEMO=1) in a
// scratch clone (fixture environment, like scripts/check-determinism.mjs: no network, the checkout is never written), then checks:
//   (a) links: every local href/src of every HTML page, every href of feeds/*.xml and every "url" of api/v1/releases.json resolves
//       to a file of the build (a crate or release outside the demo must point to the current site instead);
//   (b) pruning: no page, JSON twin, CI file, badge or raw README of a crate outside the demo set; every demo crate has its page;
//   (c) every page (an HTML file with <main>) carries the G15 banner;
//   (d) in a browser: the cards/table switch keeps the query and the count; the free zone R18 gets an `alire:results` event on every
//       change, including a filter change that leaves the same rows (its detail lists the filter); off-demo rows link to the current site.
//   node scripts/check-demo.mjs                  build + check (clean working tree required, or --allow-dirty)
//   node scripts/check-demo.mjs --dist <dir>     check an existing demo build of 99-smoke only
// Exit 0 = all checks pass; 1 = a problem (listed); 2 = usage or environment error.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { OperationalError, cloneCheckout, files, fixtureEnv, resolveScratch } from './check-determinism.mjs';
import { readDemoSet, currentSiteUrl } from './lib/demo-set.mjs';
import { PER_CRATE_DIRS } from '../src/integrations/theme-demo.mjs';

const log = (m) => console.log(`[demo] ${m}`);
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\?)/i;

/** Two search queries hold the same terms (the island writes them in its canonical order, src/lib/search/grammar.ts). */
export function sameTerms(a, b) {
  const terms = (q) => q.trim().split(/\s+/).filter(Boolean).sort();
  return JSON.stringify(terms(a)) === JSON.stringify(terms(b));
}

/** Every local link of the build that does not resolve to a file: ["<file>: <link>"]. */
export function brokenLinks(dist) {
  const all = new Set(files(dist));
  const out = [];
  const check = (file, link) => {
    if (link === '' || EXTERNAL.test(link) || link.startsWith('__')) return;
    const p = decodeURIComponent(link.replace(/[?#].*$/, ''));
    if (p === '') return;
    let target = relative(dist, resolve(dist, dirname(file), p));
    if (p.endsWith('/') || p === '.' || p === '..') target = join(target, 'index.html');
    if (target.startsWith('..') || !all.has(target)) out.push(`${file}: ${link}`);
  };
  for (const f of all) {
    if (f.endsWith('.html')) {
      const t = readFileSync(join(dist, f), 'utf8');
      for (const m of t.matchAll(/\s(?:href|src)="([^"]*)"/g)) check(f, m[1].replace(/&amp;/g, '&'));
    } else if (/^feeds\/.*\.xml$/.test(f)) {
      for (const m of readFileSync(join(dist, f), 'utf8').matchAll(/\shref="([^"]*)"/g)) check(f, m[1]);
    } else if (f === 'api/v1/releases.json') {
      for (const r of JSON.parse(readFileSync(join(dist, f), 'utf8')).releases) check(f, r.url);
    }
  }
  return out;
}

/** Files of crates outside the demo set, and demo crates without their page. */
export function pruningProblems(dist, keep) {
  const out = [];
  for (const sub of [...PER_CRATE_DIRS, 'crates']) {
    const d = join(dist, sub);
    if (!existsSync(d)) continue;
    for (const e of readdirSync(d)) {
      if (sub === 'crates' && /^page-\d+\.html$/.test(e)) continue; // legacy list stubs (scripts/write-stubs.mjs)
      if (!keep.has(e.replace(/\.(json|html|md)$/, ''))) out.push(`${sub}/${e}: a crate outside the demo set`);
    }
  }
  for (const n of keep) if (!existsSync(join(dist, 'crates', `${n}.html`))) out.push(`crates/${n}.html: missing demo crate page`);
  return out;
}

/** Pages (HTML with <main>, not a meta-refresh stub) without the G15 banner. */
export function bannerProblems(dist) {
  return files(dist).filter((f) => f.endsWith('.html')).filter((f) => {
    const t = readFileSync(join(dist, f), 'utf8');
    return t.includes('<main') && !t.includes('http-equiv="refresh"') && !t.includes('data-req="G15"'); // redirect stubs (write-stubs.mjs) excepted
  }).map((f) => `${f}: no G15 demo banner`);
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.xml': 'application/xml' };
function serve(dist) {
  const server = createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = join(dist, p);
    if (!f.startsWith(dist) || !existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' });
    res.end(readFileSync(f));
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

/** Browser checks (d) on a served demo build of 99-smoke (it fills R18 with zones/SearchFree.astro and opens in the table view). */
export async function browserProblems(dist, current) {
  const { chromium } = await import('@playwright/test');
  const server = await serve(dist);
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const out = [];
  const expect = (cond, msg) => { if (!cond) out.push(msg); };
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
    await page.addInitScript(() => {
      window.__alireEvents = 0;
      document.addEventListener('alire:results', () => { window.__alireEvents += 1; });
    });
    await page.goto(`${base}/crates.html`);
    await page.waitForSelector('[data-testid="result-count"]:not([aria-busy="true"])');
    const state = () => page.evaluate(() => ({ ...window.alireResults, events: Number(document.querySelector('[data-smoke-results]')?.dataset.events ?? 0) }));
    // Condition, not a delay (B0-r2 P3): each step waits for the island to send its alire:results event for the change it made.
    const eventCount = () => page.evaluate(() => window.__alireEvents);
    // A timeout is not thrown: the assertions that follow report what did not happen (an event that never came).
    const settle = (before) => page.waitForFunction((b) => window.__alireEvents > b, before, { timeout: 5000 }).catch(() => {});
    expect(await page.$eval('input[name="crates-view"]:checked', (e) => e.value) === 'table', 'switch: 99-smoke must open in the table view (layout.searchDefault)');
    // a query with exactly one row, then a filter that keeps that row
    const e0 = await eventCount();
    await page.fill('input[name="q"]', 'sparknacl');
    await settle(e0);
    const one = await state();
    expect(one.count === 1 && one.names?.[0] === 'sparknacl', `R18: after "sparknacl", expected the single row sparknacl, got ${JSON.stringify(one.names)}`);
    const chip = await page.$('[data-facets] button[aria-pressed="false"]:has-text(" 1")');
    if (!chip) out.push('R18: no filter chip with a count of 1 to toggle');
    else {
      const e1 = await eventCount();
      await chip.click();
      await settle(e1);
      const after = await state();
      expect(after.events > one.events, 'R18: a filter change that keeps the same rows sent no alire:results event');
      expect(after.filters?.length === 1 && JSON.stringify(after.names) === JSON.stringify(one.names), `R18: expected one active filter and the same rows, got ${JSON.stringify(after)}`);
    }
    // cards/table switch: same terms, same count, an event with the new view. Since lot F1 (CrateSearch.svelte, F1-1) the view is a
    // term of the query: choosing cards (not 99-smoke's default) adds exactly `view:cards` and keeps every other term; choosing the
    // default (table) again drops it, back to the terms of before.
    const before = await state();
    const count = await page.textContent('[data-testid="result-count"]');
    const e2 = await eventCount();
    await page.check('input[name="crates-view"][value="cards"]');
    await settle(e2);
    const cards = await state();
    expect(cards.view === 'cards' && cards.events > before.events, 'R18: switching to cards sent no event with view "cards"');
    const cardsQuery = await page.inputValue('input[name="q"]');
    expect((await page.textContent('[data-testid="result-count"]')) === count && sameTerms(cardsQuery, `${before.query} view:cards`),
      `switch: the view change lost the query or the count (query ${JSON.stringify(before.query)} -> ${JSON.stringify(cardsQuery)}, expected the same terms and view:cards)`);
    // cards rows are flex (name, version, description wrap in one row: B1b-1), never the table's grid
    expect((await page.$eval('.crate-rows > li', (e) => getComputedStyle(e).display)) === 'flex', 'switch: the cards view does not lay rows out as cards');
    const e2b = await eventCount();
    await page.check('input[name="crates-view"][value="table"]');
    await settle(e2b);
    const tableQuery = await page.inputValue('input[name="q"]');
    expect((await page.textContent('[data-testid="result-count"]')) === count && sameTerms(tableQuery, before.query),
      `switch: back to the default view, the query is not the one of before (${JSON.stringify(before.query)} -> ${JSON.stringify(tableQuery)}) or the count changed`);
    expect((await page.$eval('.crate-rows > li', (e) => getComputedStyle(e).display)) === 'grid', 'switch: the table view does not lay rows out in columns');
    // off-demo rows: crates of the full list that the demo does not render
    const e3 = await eventCount();
    await page.fill('input[name="q"]', 'gnatcoll_iconv');
    await settle(e3);
    const [text, href] = await page.$eval('.crate-rows > li a.crate-name', (a) => [a.textContent, a.getAttribute('href')]);
    expect(href.startsWith(`${current}crates/`) && text.endsWith('→ current site'), `demo: the gnatcoll_iconv row should leave for the current site, marked; got ${text} -> ${href}`);
  } finally {
    await browser.close();
    server.close();
  }
  return out;
}

async function main(argv) {
  const args = new Set(argv);
  const distArg = argv.indexOf('--dist');
  const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  let dist;
  if (distArg >= 0) {
    dist = resolve(argv[distArg + 1] ?? '');
    if (!existsSync(join(dist, 'index.html'))) throw new OperationalError(`${dist}: not a build`);
  } else {
    for (const a of args) if (a !== '--allow-dirty') throw new OperationalError(`unknown argument ${a}`);
    const name = `alire-site-demo-${createHash('sha256').update(realpathSync(here)).digest('hex').slice(0, 12)}`;
    const { root, scratch, exists } = resolveScratch(here, process.env.TMPDIR || '/tmp', name);
    const clone = join(scratch, 'site');
    cloneCheckout({ root, scratch, exists, clone, args });
    log('npm ci --prefer-offline');
    execFileSync('npm', ['ci', '--prefer-offline', '--no-audit', '--no-fund'], { cwd: clone, stdio: ['ignore', 'ignore', 'inherit'] });
    log('build ALIRE_THEME=99-smoke ALIRE_DEMO=1');
    const t0 = Date.now();
    execFileSync('npm', ['run', 'build'], { cwd: clone, stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, PUBLIC_PALETTE_PREVIEW: undefined, ...fixtureEnv(root), ALIRE_THEME: '99-smoke', ALIRE_DEMO: '1', ALIRE_ASTRO_CACHE_DIR: join(scratch, 'astro-cache') } });
    log(`built in ${Math.round((Date.now() - t0) / 1000)} s`);
    dist = join(clone, 'dist');
  }
  const keep = readDemoSet(join(here, 'data/demo-crates.toml'));
  const problems = [...brokenLinks(dist), ...pruningProblems(dist, keep), ...bannerProblems(dist)];
  log(`${files(dist).length} files; static checks: ${problems.length} problem(s)`);
  problems.push(...(await browserProblems(dist, currentSiteUrl())));
  for (const p of problems.slice(0, 40)) console.error(`  ${p}`);
  if (problems.length > 40) console.error(`  ... and ${problems.length - 40} more`);
  log(problems.length === 0 ? 'OK: links resolve, pruning, banner, switch and R18 event' : `${problems.length} problem(s)`);
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => {
    console.error(`[demo] ${e.message}`);
    process.exit(2);
  });
}
