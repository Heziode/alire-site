// Regenerates tests/legacy-urls.txt: the URL inventory the legacy gate (tests/legacy/) checks against dist/.
//   node scripts/crawl-legacy-urls.mjs [--offline]
// Live mode: GET https://alire.ada.dev/ , /crates.html , /tags/ and collect every same-site href (path only,
// no query/fragment; /assets/ excluded: the old Bootstrap theme's own files, not a URL contract), plus the fixed
// list from SPEC-DIGEST section 3: /, /crates.html, /search/, /docs/, /install.html, /publish/pending.html and 10 badges.
// Offline mode (or any network failure): the inventory is generated from the index + the fixed list and the file
// header says "NOT live-crawled - regenerate before cut-over". Network failure never fails the script, never fakes "live".
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://alire.ada.dev';
const offline = process.argv.includes('--offline');
const BADGES = ['hal', 'aunit', 'gnatcoll', 'libhello', 'curl', 'aws', 'gprbuild', 'xmlada', 'libadalang', 'a0b_base'];
const FIXED = ['/', '/crates.html', '/search/', '/search/?q=spark', '/docs/', '/install.html', '/publish/pending.html', ...BADGES.map((b) => `/badges/${b}.json`)];

/** Same-site root-relative hrefs of one HTML text, normalised: no fragment, no query, no scheme/host. */
export function sameSiteLinks(html) {
  const out = new Set();
  for (const m of html.matchAll(/\bhref="([^"]*)"/g)) {
    const h = m[1].replace(/&amp;/g, '&').split('#')[0].split('?')[0];
    if (!h.startsWith('/') || h.startsWith('//') || h.startsWith('/assets/')) continue;
    if (/[<>{}'"\s]/.test(h)) continue; // JS string fragments such as href="' + value + '"
    out.add(h);
  }
  return out;
}

async function get(path) {
  const res = await fetch(ORIGIN + path, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.text();
}

let urls = new Set(FIXED);
let header;
const stamp = new Date().toISOString().slice(0, 10);
try {
  if (offline) throw new Error('--offline requested');
  const pages = ['/', '/crates.html', '/tags/'];
  for (const p of pages) for (const l of sameSiteLinks(await get(p))) urls.add(l);
  header = `# LIVE-CRAWLED ${stamp} from ${ORIGIN} (${pages.join(' ')}); same-site links + fixed list. /assets/* excluded (old theme files).`;
} catch (e) {
  const index = JSON.parse(readFileSync(join(root, 'src/generated/index.json'), 'utf8'));
  for (const c of index.crates) urls.add(`/crates/${c.name}`);
  for (const p of ['/tags/']) urls.add(p);
  header = `# NOT live-crawled - regenerate before cut-over (${e.message}). Generated ${stamp} from the index + the fixed list.`;
}
const lines = [...urls].sort();
writeFileSync(join(root, 'tests/legacy-urls.txt'), `${header}\n# One URL per line (path[?query]); resolved by tests/legacy/legacy-urls.test.mts.\n${lines.join('\n')}\n`);
console.log(`${header}\n${lines.length} URLs -> tests/legacy-urls.txt`);
