// Fixture route table for the external build data (no network). Used by:
//   ALIRE_FETCH_FIXTURE=tests/fixtures/external/routes.mts  (fixture site build, determinism build)
//   tests/unit/*.test.mts (imports the helpers).
// Every PR-derived free-text field (title, body, branch, label, login, file path) is hostile.
import type { Route } from '../../../scripts/lib/fetch.mts';
import { API } from '../../../scripts/lib/pending.mts';

/** Pinned instant of the pending fetch for fixture builds (an input: snapshot_at and the base of the age bands). The
 * fixture PRs were created 2026-01-01T08:00:00Z => "1–7 d"; PR 7 (created 2100) is in its future => "other". */
export const FETCHED_AT = '2026-01-07T12:00:00Z';
export const HOSTILE ='<img src=x onerror=alert(1)> <script>alert(1)</script> </textarea> data:text/html,<b>x</b> {{ site.github }} javascript:alert(1)';
export const BASE = 'b'.repeat(40);
export const sha = (n: number) => 'a'.repeat(39) + String(n);
export const OLD = 'index/fi/fixture_crate_a/fixture_crate_a-1.0.0.toml';
export const NEW = 'index/fi/fixture_crate_a/fixture_crate_a-2.0.0.toml';
export const FIRST = 'index/fi/fixture_crate_b/fixture_crate_b-1.0.0.toml';
export const JOB = 'https://github.com/alire-project/alire-index/actions/runs/10/job/20';

export const json = (v: unknown, headers: Record<string, string> = {}): Route => ({ body: JSON.stringify(v), headers });
export const page = (endpoint: string, n = 1) => `${API}${endpoint}${endpoint.includes('?') ? '&' : '?'}per_page=100&page=${n}`;

export const pr = (number: number, changes: Record<string, unknown> = {}) => ({
  number, created_at: '2026-01-01T08:00:00Z', updated_at: `2026-01-0${number}T08:00:00Z`, draft: false,
  head: { sha: sha(number), ref: HOSTILE }, base: { sha: BASE }, user: { login: 'fixture-user-1' },
  title: HOSTILE, body: HOSTILE, labels: [{ name: HOSTILE }], ...changes,
});
export const file = (filename: string, status = 'added') => ({ filename, status, patch: HOSTILE });
export const check = (head: string, changes: Record<string, unknown> = {}) => ({
  app: { slug: 'github-actions' }, head_sha: head, html_url: JOB, name: 'native / windows-latest', status: 'completed',
  conclusion: 'failure', details_url: JOB, ...changes,
});

/** Base-repo routes shared by every PR fixture. */
export function baseRoutes(): Record<string, Route> {
  const manifest = Buffer.from('maintainers-logins = ["fixture-user-1"]').toString('base64');
  return {
    [`${API}/contents/index/fi/fixture_crate_a?ref=${BASE}`]: json([{ path: OLD, type: 'file' }]),
    [`${API}/contents/${OLD}?ref=${BASE}`]: json({ encoding: 'base64', content: manifest }),
  };
}

/** The only well-formed digest in the fixture releases: the install page must show it as plain text (e2e I1) and its Copy button must copy it. */
export const INSTALL_SHA256 = '09c66bcd8c35dd4b97b72c3d9b76e44caa6964a2db35aba069f396f00f1f64c7';

export const releases = [
  { tag_name: 'nightly', draft: false, prerelease: true, published_at: '2026-01-16T10:19:55Z', assets: [] },
  { tag_name: 'v3.0.0-rc1', draft: false, prerelease: true, published_at: '2026-06-01T00:00:00Z', assets: [] },
  { tag_name: 'v9.9.9', draft: true, prerelease: false, published_at: '2026-06-02T00:00:00Z', assets: [] },
  {
    tag_name: 'v2.1.1', draft: false, prerelease: false, published_at: '2026-05-29T06:06:40Z',
    assets: [
      { name: 'alr-2.1.1-bin-x86_64-linux.zip', browser_download_url: 'https://github.com/alire-project/alire/releases/download/v2.1.1/alr-2.1.1-bin-x86_64-linux.zip', size: 12800698, digest: 'sha256:' + INSTALL_SHA256 },
      { name: 'alr-2.1.1-bin-aarch64-macos.zip', browser_download_url: 'https://github.com/alire-project/alire/releases/download/v2.1.1/alr-2.1.1-bin-aarch64-macos.zip', size: 8816840, digest: null },
      { name: 'alr-2.1.1-bin-x86_64-windows.zip', browser_download_url: 'https://github.com/alire-project/alire/releases/download/v2.1.1/alr-2.1.1-bin-x86_64-windows.zip', size: 13399889, digest: 'sha256:xyz' },
      { name: 'evil-host.zip', browser_download_url: 'https://github.com.evil.example/alire-project/alire/releases/download/v2.1.1/evil-host.zip', size: 1, digest: null },
      { name: 'evil-http.zip', browser_download_url: 'http://github.com/alire-project/alire/releases/download/v2.1.1/evil-http.zip', size: 1, digest: null },
      { name: 'evil-org.zip', browser_download_url: 'https://github.com/evil-org/alire/releases/download/v2.1.1/evil-org.zip', size: 1, digest: null },
      { name: 'evil-tag.zip', browser_download_url: 'https://github.com/alire-project/alire/releases/tag/v2.1.1', size: 1, digest: null },
      { name: '<img src=x onerror=alert(1)>.zip', browser_download_url: 'https://github.com/alire-project/alire/releases/download/v2.1.1/x.zip', size: 1, digest: null },
    ],
  },
  {
    tag_name: 'v2.1.0', draft: false, prerelease: false, published_at: '2025-03-04T10:17:22Z',
    assets: [{ name: 'alr-2.1.0-bin-x86_64-linux.zip', browser_download_url: 'https://github.com/alire-project/alire/releases/download/v2.1.0/alr-2.1.0-bin-x86_64-linux.zip', size: 11976137, digest: null }],
  },
];

function routes(): Record<string, Route> {
  const list = '/pulls?state=open&sort=created&direction=asc';
  const r: Record<string, Route> = {
    ...baseRoutes(),
    [`${API.replace('/alire-index', '/alire')}/releases?per_page=30`]: json(releases),
    [`${API}/contents/index/fi/fixture_crate_b?ref=${BASE}`]: { status: 404, body: '{}' },
    [page(list)]: json([
      pr(1), pr(2), pr(3, { labels: [{ name: 'auto-merge: cooling' }, { name: HOSTILE }] }),
      pr(4, { draft: true }), pr(5), pr(6, { labels: [] }), pr(7, { created_at: '2100-01-01T00:00:00Z', updated_at: '2100-01-01T00:00:00Z' }),
    ]),
    [page('/pulls/1/files')]: json([file(FIRST)]),
    [page('/pulls/2/files')]: json([file(`docs/${HOSTILE}`)]),
    [page('/pulls/3/files')]: json([file(NEW)]),
    [page('/pulls/4/files')]: json([file(OLD, 'modified')]),
    [page('/pulls/5/files')]: json([file('index/fi/fixture_crate_a/fixture_crate_c-1.0.0.toml')]),
    [page('/pulls/6/files')]: json([file(OLD, 'modified')]),
    [page('/pulls/7/files')]: json([file(NEW)]),
    [page('/pulls/6/reviews')]: json([{ user: { id: 8, login: HOSTILE }, state: 'CHANGES_REQUESTED' }]),
  };
  for (let n = 1; n <= 7; n++) {
    r[page(`/commits/${sha(n)}/check-runs?filter=latest`)] = json({ check_runs: n === 1 ? [check(sha(1)), check(sha(1), { html_url: 'https://example.invalid/' })] : [] });
  }
  return r;
}
export default routes();

// ---- README fixtures (increment 4). One SYNTHETIC crate per scenario, added to the fixture build by build-data (readmeManifests):
// fixed names, github.com origins, fixed commits. Nothing here depends on what the live index holds (D-J14).
import { parseManifest } from '../../../scripts/lib/manifest.mts';
import type { FixtureReadmeRoute } from '../../../scripts/lib/readme.mts';
import type { Candidate } from '../../../scripts/lib/readme-build.mts';
import { AZIP_MD, BENIGN_MD, HOSTILE_MD, LONG_HTML_MD, NESTED_MD, RELATIVE_IMAGES_MD, SCRIPT_MD, SPLIT_ADDRESS_MD, TEXT_README, TOO_LARGE } from '../readme/docs.mts';
const LONG_BOTH = 'The manifest long description wins over the README (D-J36).';

/** scenario label -> what the fixture serves for the crate's README files (index 0 = README.md ... 4 = README) */
export const README_SCENARIOS: Record<string, (urls: string[]) => Record<string, FixtureReadmeRoute>> = {
  benign: (u) => ({ [u[0]!]: { body: BENIGN_MD } }),
  hostile: (u) => ({ [u[0]!]: { body: HOSTILE_MD } }),
  too_large: (u) => ({ [u[0]!]: { body: TOO_LARGE } }),
  not_found: () => ({}),
  fetch_failed: (u) => ({ [u[0]!]: { status: 500 } }),
  cross_host_redirect: (u) => ({ [u[0]!]: { status: 302, headers: { location: 'https://evil.example/README.md' } } }),
  text_only: (u) => ({ [u[3]!]: { body: TEXT_README } }),
  symlink: (u) => ({ [u[0]!]: { body: 'docs/README.md' } }),
  nested: (u) => ({ [u[0]!]: { body: NESTED_MD } }),
  // served like 'benign', but listed in readme_link_only (README_LINK_ONLY_CRATE, written by scripts/build-fixture.mjs): the page stays link-only
  link_only_override: (u) => ({ [u[0]!]: { body: BENIGN_MD } }),
  // D-J28: README HTML rendered; three linked images on a sourceforge.io subdomain (the shape of the azip README)
  azip_html: (u) => ({ [u[0]!]: { body: AZIP_MD } }),
  // D-J28: <script>, onerror, javascript: and friends in raw HTML are removed, not escaped
  script_html: (u) => ({ [u[0]!]: { body: SCRIPT_MD } }),
  // D-J28: relative images (Markdown and HTML) point at the forge raw URL at the pinned commit
  relative_images: (u) => ({ [u[0]!]: { body: RELATIVE_IMAGES_MD } }),
  // L5: an address split by inline HTML survives the plain masker; no raw .md copy, no button
  split_address: (u) => ({ [u[0]!]: { body: SPLIT_ADDRESS_MD } }),
  // L6: no README (not_found): the About section renders the manifest long-description, raw HTML included (LONG_HTML_MD)
  long_html: () => ({}),
  // D-J36: both texts exist: the page shows the long description, the README is not rendered (served like 'benign')
  long_and_readme: (u) => ({ [u[0]!]: { body: BENIGN_MD } }),
  // D-J36: the long description sanitizes to nothing (only a <script>): it still wins over the README
  long_unrenderable: (u) => ({ [u[0]!]: { body: BENIGN_MD } }),
};
const LONG_DESCRIPTIONS: Record<string, string> = { long_html: LONG_HTML_MD, long_and_readme: LONG_BOTH, long_unrenderable: '<script>x</script>' };
/** D-J37: the public URL the fixture build is told (SITE_URL); the badge e2e expects exactly the shields.io URLs built from it. */
export const FIXTURE_SITE_URL = 'https://site.fixture.example/preview/';
export const readmeCrateName = (label: string): string => `fixture_readme_${label}`;
export const README_LINK_ONLY_CRATE = readmeCrateName('link_only_override');
const commitOf = (i: number): string => (i + 1).toString(16).padStart(2, '0').repeat(20);

/** The synthetic manifests (one release each; no long description except the L6 scenario, so the fallback shows the plain notice). */
export function readmeManifests() {
  return Object.keys(README_SCENARIOS).map((label, i) => {
    const name = readmeCrateName(label);
    return parseManifest(`${name}-1.0.0.toml`, name, '1.0.0',
      `name = "${name}"\nversion = "1.0.0"\ndescription = "Synthetic crate for the README scenario ${label}"${LONG_DESCRIPTIONS[label] ? `\nlong-description = '''${LONG_DESCRIPTIONS[label]}'''` : ""}\n[origin]\nurl = "git+https://github.com/fixture-owner/${name}"\ncommit = "${commitOf(i)}"\n`, 'fi');
  });
}

export function readmeFixture(candidates: Candidate[]): { routes: Record<string, FixtureReadmeRoute>; scenarios: Record<string, string> } {
  const routes: Record<string, FixtureReadmeRoute> = {};
  const scenarios: Record<string, string> = {};
  for (const label of Object.keys(README_SCENARIOS)) {
    const c = candidates.find((x) => x.crate === readmeCrateName(label));
    if (!c) throw new Error(`README fixture: the synthetic crate for "${label}" is missing from the build`);
    Object.assign(routes, README_SCENARIOS[label]!(c.urls));
    scenarios[c.crate] = label;
  }
  return { routes, scenarios };
}

// ---- Search autocomplete fixtures (L4B). Ten SYNTHETIC crates whose names start with a prefix no real crate uses, so the
// e2e suggestion tests query SEARCH_PREFIX and never depend on what the live index holds (D-J14). More than 8 on purpose
// (the dropdown shows the top 8); the first has a long description (one truncated line) and every crate has tags.
export const SEARCH_PREFIX = 'zzqa';
export const SEARCH_CRATES = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa'].map((s) => `${SEARCH_PREFIX}_${s}`);
const LONG = 'A deliberately long description for the autocomplete fixture crate, repeated until it cannot fit on one line of the dropdown: '.repeat(3).trim();
export function searchManifests() {
  return SEARCH_CRATES.map((name, i) =>
    parseManifest(`${name}-1.${i}.0.toml`, name, `1.${i}.0`,
      `name = "${name}"\nversion = "1.${i}.0"\ndescription = "${i === 0 ? LONG : `Synthetic autocomplete crate ${i}`}"\ntags = ["${SEARCH_PREFIX}", "fixture"]\n[origin]\nurl = "https://fixture-owner.example/${name}-1.${i}.0.zip"\nhashes = ["sha512:${'ab'.repeat(64)}"]\n`, SEARCH_PREFIX.slice(0, 2)));
}

// ---- License display fixtures (L6-meta). SYNTHETIC crates (prefix no real crate uses) with one license shape each, so the
// e2e license tests never depend on what the live index holds (D-J14). `licenses` is the manifest TOML value.
export const LICENSE_PREFIX = 'zzlic';
export const LICENSE_CRATES: Record<string, string> = {
  simple: '"MIT"',
  or: '"MIT OR Apache-2.0"',
  with: '"(GPL-3.0-or-later WITH GCC-exception-3.1) OR MIT"',
  ref: '"LicenseRef-Proprietary"',
  legacy: '"GPL 3.0"',
  list: '["MIT", "GPL 3.0"]',
  comma: '"MIT, Apache-2.0"', // a scalar containing a comma is one (invalid) entry, never a list
};
export const licenseCrateName = (k: string): string => `${LICENSE_PREFIX}_${k}`;
export function licenseManifests() {
  return Object.entries(LICENSE_CRATES).map(([k, lic]) => {
    const name = licenseCrateName(k);
    return parseManifest(`${name}-1.0.0.toml`, name, '1.0.0',
      `name = "${name}"\nversion = "1.0.0"\ndescription = "Synthetic license fixture ${k}"\nlicenses = ${lic}\n[origin]\nurl = "https://fixture-owner.example/${name}-1.0.0.zip"\nhashes = ["sha512:${'ab'.repeat(64)}"]\n`, LICENSE_PREFIX.slice(0, 2));
  });
}

// ---- Layout fixture (horizontal overflow regression, tests/e2e/overflow.spec.ts). One SYNTHETIC crate with a 64-character name
// (no break opportunity) and a long project-file path, so the crate page, its facts card, its install block and its docs.ada.dev
// link are exercised at a phone width without depending on the live index (D-J14).
export const LAYOUT_CRATE = 'zzlayout_an_exceptionally_long_crate_name_for_overflow_checks_xy';
// H-B (owner decision: no "Project files" fact): the long unbreakable text of the facts card is now a long author name (People block)
export const LAYOUT_PERSON = 'Zzlayout_Person_With_An_Exceptionally_Long_Unbreakable_Name_For_Overflow_Checks_Xy';
export function layoutManifests() {
  return [parseManifest(`${LAYOUT_CRATE}-1.0.0.toml`, LAYOUT_CRATE, '1.0.0',
    `name = "${LAYOUT_CRATE}"\nversion = "1.0.0"\ndescription = "Synthetic layout fixture with a very long name"\nexecutables = ["${LAYOUT_CRATE}"]\nauthors = ["${LAYOUT_PERSON}"]\n[origin]\nurl = "https://fixture-owner.example/${LAYOUT_CRATE}-1.0.0.zip"\nhashes = ["sha512:${'ab'.repeat(64)}"]\n`, LAYOUT_CRATE.slice(0, 2))];
}
