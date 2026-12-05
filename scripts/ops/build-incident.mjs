// Assemble the incident site (criterion 22, doc 11:270-272). The page is hand-written (incident/status.html); this script
// only copies it, stamping the incident date and issue link, to every former URL: / , crates.html, tags.html,
// search/, 404.html and, for every former crate name, crates/<name>.html and crates/<name>/index.html.
// No crate list, search, install command or badge text is ever generated.
//   node scripts/ops/build-incident.mjs --crates <names.txt|index.json> --since <RFC3339 UTC> --issue-url <https://github.com/...> --out <dir>
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const ISSUE = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+$/;
const NAME = /^[a-z0-9_]+$/;

export function parseNames(text) {
  const t = text.trim();
  const names = t.startsWith('{') ? JSON.parse(t).crates.map((c) => c.name) : t.split('\n').map((l) => l.trim()).filter(Boolean);
  if (names.length === 0) throw new Error('crate name list is empty');
  for (const n of names) if (typeof n !== 'string' || !NAME.test(n)) throw new Error(`invalid crate name ${JSON.stringify(n)}`);
  return [...new Set(names)].sort();
}

export function buildIncident({ names, since, issueUrl, out, template = join(root, 'incident', 'status.html') }) {
  if (!RFC3339.test(since)) throw new Error(`--since must be RFC 3339 UTC seconds, got ${JSON.stringify(since)}`);
  if (!ISSUE.test(issueUrl)) throw new Error(`--issue-url must be a github.com issue URL, got ${JSON.stringify(issueUrl)}`);
  const src = readFileSync(template, 'utf8');
  if (!src.includes('@@SINCE@@') || !src.includes('@@ISSUE_URL@@')) throw new Error(`${template} lacks the @@SINCE@@/@@ISSUE_URL@@ placeholders`);
  const page = src.replaceAll('@@SINCE@@', since).replaceAll('@@ISSUE_URL@@', issueUrl);
  rmSync(out, { recursive: true, force: true });
  const put = (p) => { mkdirSync(dirname(join(out, p)), { recursive: true }); writeFileSync(join(out, p), page); };
  for (const p of ['index.html', 'crates.html', 'tags.html', '404.html', 'search/index.html']) put(p);
  for (const n of names) { put(`crates/${n}.html`); put(`crates/${n}/index.html`); }
  writeFileSync(join(out, '.nojekyll'), '');
  return names.length;
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  try {
    const a = process.argv.slice(2);
    const get = (k) => { const i = a.indexOf(k); if (i < 0 || !a[i + 1]) throw new Error(`missing ${k}`); return a[i + 1]; };
    const crates = get('--crates');
    if (!existsSync(crates)) throw new Error(`crate list ${crates} not found (the data branch must hold crates.txt)`);
    const n = buildIncident({ names: parseNames(readFileSync(crates, 'utf8')), since: get('--since'), issueUrl: get('--issue-url'), out: resolve(get('--out')) });
    console.log(`build-incident: status page for ${n} former crate URLs`);
  } catch (e) {
    console.error(`build-incident: ${e.message}`);
    process.exitCode = 2;
  }
}
