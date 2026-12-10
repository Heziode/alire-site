// Lighthouse accessibility >= 90 on the 7 sampled pages (doc 11:90, 11:335, 11:375-376, 11:416), light and dark theme.
//   npm run audit:lighthouse            (after `npm run build`; OFFLINE: uses the npx cache only)
//   npm run audit:lighthouse:install    (same, but may download lighthouse@12 from the npm registry: the only networked variant)
// An opt-in audit, not a test, and not part of test:gates: lighthouse is NOT a dependency. By default the script never
// downloads anything (`npx --offline`) and stops with a clear message when lighthouse@12 is not in the npx cache.
// Chromium is Playwright's (`npx playwright install chromium`).
// The built site is served by tests/support/serve.mjs (same server as the e2e oracle: no CSP header, the pages' <meta> CSP applies, as on GitHub Pages) on a private port;
// the tombstone page is a real one (gnat: removed from the index, 200 + noindex).
// Dark theme: see the comment above the run loop (the site's own localStorage choice, asserted per theme).
// Output: tests/artifacts/lighthouse/summary.json (+ one full report per page and theme). Exit 1 if any score < 90.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { chromium } from '@playwright/test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const THRESHOLD = 90;
const install = process.argv.includes('--install');
const NPX = install ? ['-y', 'lighthouse@12'] : ['--offline', 'lighthouse@12'];
const out = join(root, 'tests/artifacts/lighthouse');
// Playwright's headless shell (the binary `playwright test` itself uses) paints reliably under lighthouse; the full Chrome for
// Testing in --headless=new intermittently ends with NO_FCP on macOS. Fall back to it only when the shell is not installed.
function chromeBinary() {
  const full = chromium.executablePath();
  const m = /^(.*\/ms-playwright)\/chromium-\d+\//.exec(full);
  if (m) {
    for (const d of readdirSync(m[1]).filter((n) => n.startsWith('chromium_headless_shell-')).sort().reverse()) {
      for (const sub of readdirSync(join(m[1], d))) {
        const bin = join(m[1], d, sub, 'chrome-headless-shell');
        if (existsSync(bin)) return bin;
      }
    }
  }
  return full;
}
const chrome = chromeBinary();
if (!existsSync(chrome)) { console.error(`lighthouse: Playwright chromium not installed (${chrome}); run \`npx playwright install chromium\``); process.exit(2); }
if (!existsSync(join(root, 'dist/index.html'))) { console.error('lighthouse: dist/ must be built first (`npm run build`)'); process.exit(2); }

const SITE = 4331;
const PAGES = [
  { name: 'home', port: SITE, path: '/' },
  { name: 'crates', port: SITE, path: '/crates.html' },
  { name: 'search', port: SITE, path: '/crates.html?q=json' },
  { name: 'crate', port: SITE, path: '/crates/hal.html' },
  { name: 'tombstone', port: SITE, path: '/crates/gnat.html' },
  { name: 'install', port: SITE, path: '/install.html' },
  { name: 'status', port: SITE, path: '/status.html' },
];

const server = spawn(process.execPath, ['tests/support/serve.mjs', String(SITE), '/'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, ORACLE_RUN: randomUUID() } });
const stop = () => server.kill();
process.on('exit', stop);
let up = false;
for (let i = 0; i < 50 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${SITE}/`)).ok; } catch { await new Promise((r) => setTimeout(r, 200)); } }
if (!up) { console.error(`lighthouse: static server on ${SITE} did not start`); process.exit(2); }

mkdirSync(out, { recursive: true });
const have = spawnSync('npx', [...NPX, '--version'], { cwd: out, encoding: 'utf8', timeout: 180000 });
if (have.status !== 0) {
  stop();
  console.error(install ? `lighthouse: could not fetch lighthouse@12 (${have.stderr.trim().split('\n').pop()})` : 'lighthouse: lighthouse@12 is not in the npx cache and this audit does not download it.\n  Run `npm run audit:lighthouse:install` once (needs the npm registry), then `npm run audit:lighthouse`.');
  process.exit(2);
}
// Lighthouse has no colour-scheme setting and Chrome flags (--force-dark-mode, --blink-settings) do not flip
// prefers-color-scheme in headless. Each theme therefore gets a private Chrome profile whose localStorage holds the site's own
// theme choice ('alire-theme', read by the no-flash script); lighthouse launches Chrome on that profile (--user-data-dir
// in --chrome-flags) with --disable-storage-reset so the choice survives. The seeding step asserts data-theme per theme.
const results = [];
const profiles = mkdtempSync(join(tmpdir(), 'lh-profile-'));
for (const theme of ['light', 'dark']) {
  const dir = join(profiles, theme);
  const ctx = await chromium.launchPersistentContext(dir, { executablePath: chrome });
  try {
    const pg = await ctx.newPage();
    await pg.goto(`http://127.0.0.1:${SITE}/`);
    await pg.evaluate((t) => localStorage.setItem('alire-theme', t), theme);
    await pg.reload();
    const applied = await pg.evaluate(() => document.documentElement.getAttribute('data-theme'));
    if (applied !== theme) { console.error(`lighthouse: theme probe failed (wanted ${theme}, page has ${applied})`); process.exit(2); }
  } finally { await ctx.close(); }
  for (const p of PAGES) {
    const url = `http://127.0.0.1:${p.port}${p.path}`;
    const file = join(out, `${p.name}-${theme}.json`);
    const r = spawnSync('npx', [...NPX, url, '--only-categories=accessibility', '--quiet', '--output=json', `--output-path=${file}`,
      '--disable-storage-reset', `--chrome-flags=--headless=new --no-sandbox --user-data-dir=${dir}`], { cwd: out, env: { ...process.env, CHROME_PATH: chrome }, encoding: 'utf8', timeout: 180000 });
    if (r.status !== 0) { console.error(r.stderr); console.error(`lighthouse: run failed for ${url} (${theme}), RC ${r.status}`); process.exit(2); }
    const lhr = JSON.parse(readFileSync(file, 'utf8'));
    const score = Math.round(lhr.categories.accessibility.score * 100);
    const failed = Object.values(lhr.audits).filter((x) => x.score === 0 && x.scoreDisplayMode === 'binary').map((x) => x.id).sort();
    results.push({ page: p.name, path: p.path, theme, score, failed_audits: failed, lighthouse_version: lhr.lighthouseVersion });
    console.log(`${p.name.padEnd(9)} ${theme.padEnd(5)} ${String(score).padStart(3)}${failed.length ? '  failed: ' + failed.join(', ') : ''}`);
  }
}
stop();
rmSync(profiles, { recursive: true, force: true });
const summary = { threshold: THRESHOLD, generated_by: 'scripts/lighthouse.mjs', results };
writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
const bad = results.filter((r) => r.score < THRESHOLD);
if (bad.length) { console.error(`lighthouse: ${bad.length} run(s) below ${THRESHOLD}: ${bad.map((r) => `${r.page}/${r.theme}=${r.score}`).join(', ')}`); process.exit(1); }
console.log(`lighthouse: ${results.length} runs, all >= ${THRESHOLD}; summary in tests/artifacts/lighthouse/summary.json`);
