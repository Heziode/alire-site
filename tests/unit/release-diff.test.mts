// Lot F5: "Changes since <previous release>". The display form of a manifest diff (scripts/lib/diff-view.mts: one category of
// change at a time, exact values), the forge comparison link (never invented), the previous-release state (pre-release, withdrawn),
// and the REAL release page rendered with the Astro container (kit ReleaseDiff through ReleasePage.astro): first release, nothing
// but the version, only the pinned source, every category. Needs src/generated (npm run data, or a build, first).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, type ViteDevServer } from 'vite';
import { getViteConfig } from 'astro/config';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { parseManifest } from '../../scripts/lib/manifest.mts';
import { buildReleases, PEOPLE_KEYS } from '../../scripts/lib/releases.mts';
import { diffManifests } from '../../scripts/lib/manifest-diff.mts';
import { forgeCompare, isEmptyView, isSourceOnlyView, originSummary, toView, type DiffView } from '../../scripts/lib/diff-view.mts';
import { normalizeOrigin } from '../../scripts/lib/deps.mts';
import { createContainer } from '../support/container.mts';
import { rawCrates } from '../support/live-index.mts';
import { real } from './helpers.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const A = 'a'.repeat(40), B = 'b'.repeat(40);
const AGAINST = { version: '1.0.0', prerelease: false, withdrawn: false };
const view = (prev: Record<string, unknown>, cur: Record<string, unknown>): DiffView => toView(diffManifests(prev, cur), PEOPLE_KEYS, AGAINST);
const gh = (commit: string, repo = 'https://github.com/o/r') => ({ url: `git+${repo}.git`, commit });
const base = { name: 'x', version: '1.0.0', licenses: 'MIT', origin: gh(A) };

test('F5 licence: changed, added, removed: the expression before -> after, nothing else reported', () => {
  const v = view(base, { ...base, version: '1.1.0', licenses: 'Apache-2.0 WITH LLVM-exception' });
  assert.deepEqual(v.license, { from: ['MIT'], to: ['Apache-2.0 WITH LLVM-exception'] });
  assert.deepEqual([v.changed, v.added, v.removed, v.lists], [[], [], [], []]);
  const { licenses: _l, ...noLic } = base;
  assert.deepEqual(view(noLic, base).license, { from: null, to: ['MIT'] }, 'licence added');
  assert.deepEqual(view(base, noLic).license, { from: ['MIT'], to: null }, 'licence removed');
  assert.deepEqual(view({ ...base, licenses: ['MIT', 'BSD-3-Clause'] }, base).license, { from: ['MIT, BSD-3-Clause'], to: ['MIT'] }, 'a list reads as the facts show it');
  // the same text in another form (string -> one-element list) is still reported, as a value change
  const same = view(base, { ...base, licenses: ['MIT'] });
  assert.equal(same.license, null);
  assert.deepEqual(same.lists.map((l) => [l.attr, l.reordered]), [['licenses', true]]);
});

test('F5 pinned source: summary before -> after; GitHub compare link only for two commits of the same repository', () => {
  const v = view(base, { ...base, origin: gh(B) });
  assert.deepEqual(v.origin, {
    from: [`git https://github.com/o/r at ${'a'.repeat(12)}`],
    to: [`git https://github.com/o/r at ${'b'.repeat(12)}`],
    changed: true,
    details: [],
    compare: { href: `https://github.com/o/r/compare/${A}...${B}`, forge: 'GitHub' },
  });
  assert.equal(isSourceOnlyView(v), true);
  assert.equal(isEmptyView(v), false);
  // another repository: the change is shown, no link
  const moved = view(base, { ...base, origin: gh(B, 'https://github.com/o/other') });
  assert.deepEqual(moved.origin!.to, [`git https://github.com/o/other at ${'b'.repeat(12)}`]);
  assert.equal(moved.origin!.compare, null);
  // review r1 F1 (the libadalang 23.0.0 -> 24.0.0 shape): URL, hash and archive-name change TOGETHER: the summary, then every other field
  const arch = view(
    { ...base, origin: { url: 'https://h.example/x-1.tgz', 'archive-name': 'x-1.tgz', hashes: ['sha512:1', 'sha256:1'] } },
    { ...base, origin: { url: 'https://h.example/x-2.tgz', hashes: ['sha512:2'] } });
  assert.deepEqual(arch.origin, {
    from: ['archive https://h.example/x-1.tgz'], to: ['archive https://h.example/x-2.tgz'], changed: true,
    details: [
      { label: ['archive-name'], attr: 'archive-name', from: ['x-1.tgz'], to: null },
      { label: ['hashes'], attr: 'hashes', from: ['sha512:1, sha256:1'], to: ['sha512:2'] },
    ],
    compare: null,
  });
  assert.deepEqual(arch.changed, [], 'nothing of the origin is left over as JSON');
  // a change the summary does not show (same URL, new hash, binary added): summary unchanged, the fields listed
  const hash = view({ ...base, origin: { url: 'https://h.example/x.tgz', hashes: ['sha256:1'] } }, { ...base, origin: { url: 'https://h.example/x.tgz', hashes: ['sha256:2'], binary: true } });
  assert.deepEqual(hash.origin, {
    from: ['archive https://h.example/x.tgz'], to: ['archive https://h.example/x.tgz'], changed: false,
    details: [
      { label: ['binary'], attr: 'binary', from: null, to: ['true'] },
      { label: ['hashes'], attr: 'hashes', from: ['sha256:1'], to: ['sha256:2'] },
    ],
    compare: null,
  });
  assert.equal(isSourceOnlyView(hash), true);
  // the summary does not render a .git suffix: a URL change it hides is listed as a field, never lost
  const suffix = view({ ...base, origin: { url: 'git+https://github.com/o/r', commit: A } }, { ...base, origin: gh(A) });
  assert.deepEqual(suffix.origin!.details, [{ label: ['url'], attr: 'url', from: ['git+https://github.com/o/r'], to: ['git+https://github.com/o/r.git'] }]);
  // a per-platform origin has no summary: a value change, as canonical JSON
  const plat = view({ ...base, origin: { 'case(os)': { linux: { url: 'u1' } } } }, { ...base, origin: { 'case(os)': { linux: { url: 'u2' } } } });
  assert.equal(plat.origin, null);
  assert.deepEqual(plat.changed.map((c) => [c.attr, c.from, c.to]), [['origin', ['{"case(os)":{"linux":{"url":"u1"}}}'], ['{"case(os)":{"linux":{"url":"u2"}}}']]]);
});

test('F5 forgeCompare: GitHub, GitLab (subgroups), Codeberg; never for sr.ht, another forge, http, archives, equal or non-hex commits', () => {
  const o = (url: string, commit: string | undefined = A) => normalizeOrigin(commit === undefined ? { url } : { url, commit });
  const cmp = (a: string, b: string = a, ca = A, cb = B) => forgeCompare(o(a, ca), o(b, cb));
  assert.deepEqual(cmp('git+https://github.com/o/r.git'), { href: `https://github.com/o/r/compare/${A}...${B}`, forge: 'GitHub' });
  assert.deepEqual(cmp('git+https://gitlab.com/g/sub/r.git'), { href: `https://gitlab.com/g/sub/r/-/compare/${A}...${B}`, forge: 'GitLab' });
  assert.deepEqual(cmp('git+https://codeberg.org/o/r.git'), { href: `https://codeberg.org/o/r/compare/${A}...${B}`, forge: 'Codeberg' });
  assert.equal(cmp('git+https://git.sr.ht/~o/r'), null, 'sr.ht has no comparison page');
  assert.equal(cmp('git+https://git.savannah.nongnu.org/git/r.git'), null, 'unknown forge');
  assert.equal(cmp('git+http://github.com/o/r.git'), null, 'not https');
  assert.equal(cmp('git+https://github.com/o/r/extra.git'), null, 'not a repository path');
  assert.equal(cmp('git+https://github.com/o/r.git', 'git+https://github.com/o/s.git'), null, 'two repositories');
  assert.equal(cmp('git+https://github.com/o/r.git', undefined, A, A), null, 'same commit');
  assert.equal(cmp('git+https://github.com/o/r.git', undefined, 'main', B), null, 'a branch name is not a pinned commit');
  assert.equal(forgeCompare(o('https://github.com/o/r/archive/v1.tar.gz', undefined), o('https://github.com/o/r/archive/v2.tar.gz', undefined)), null, 'archives');
  assert.equal(forgeCompare(null, o('git+https://github.com/o/r.git')), null);
  assert.equal(originSummary(normalizeOrigin({ url: 'git+https://github.com/o/r.git', commit: A, subdir: 'lib' })), `git https://github.com/o/r at ${'a'.repeat(12)} (subdirectory lib)`);
  assert.equal(originSummary(normalizeOrigin({ 'case(os)': { linux: { url: 'u' } } })), null, 'per-platform origin: no summary');
});

test('F5 dependencies: added, removed, constraint changed (before -> after), case() conditions, exact parts', () => {
  const prev = { ...base, 'depends-on': [{ gnat: '>=11', libfoo: '^1.0', 'case(os)': { linux: { libudev: '^1' } } }] };
  const cur = { ...base, 'depends-on': [{ gnat: '>=12', libbar: '*', 'case(os)': { linux: { libudev: '^2' }, windows: { libwin: '~0.1' } } }] };
  const v = view(prev, cur);
  assert.deepEqual(v.dependencies, {
    added: [{ name: ['libbar'], constraint: ['*'], when: null }, { name: ['libwin'], constraint: ['~0.1'], when: ['os = windows'] }],
    removed: [{ name: ['libfoo'], constraint: ['^1.0'], when: null }],
    changed: [{ name: ['gnat'], when: null, from: ['>=11'], to: ['>=12'] }, { name: ['libudev'], when: ['os = linux'], from: ['^1'], to: ['^2'] }],
  });
  assert.deepEqual([v.changed, v.added, v.removed, v.lists, v.license, v.origin], [[], [], [], [], null, null]);
});

test('F5 list values: items added / removed (in order); a pure reorder says so; a scalar <-> list counts as a list', () => {
  const v = view({ ...base, tags: ['a', 'b', 'c'], executables: ['x'] }, { ...base, tags: ['b', 'd', 'c', 'e'], executables: 'x' });
  assert.deepEqual(v.lists.map((l) => ({ attr: l.attr, added: l.added, removed: l.removed, reordered: l.reordered })), [
    { attr: 'executables', added: [], removed: [], reordered: true },
    { attr: 'tags', added: [['d'], ['e']], removed: [['a']], reordered: false },
  ]);
  assert.deepEqual(view({ ...base, tags: ['a', 'b'] }, { ...base, tags: ['b', 'a'] }).lists.map((l) => l.reordered), [true]);
});

test('F5 other values: strings as written, other values as canonical JSON; keys that appear / disappear carry their value', () => {
  const v = view({ ...base, description: 'Old', 'build-switches': { '*': { Ada_Version: 'Ada2012' } }, notes: 'n', maintainers: [{ name: 'Ann', email_obf: null }] },
    { ...base, description: 'New', 'build-switches': { '*': { Ada_Version: 'Ada2022' } }, available: false, authors: [{ name: 'Zed', email_obf: 'x' }, { name: null, email_obf: null }] });
  assert.deepEqual(v.changed.map((c) => [c.attr, c.from, c.to, c.length]), [
    ['build-switches', ['{"*":{"Ada_Version":"Ada2012"}}'], ['{"*":{"Ada_Version":"Ada2022"}}'], 31],
    ['description', ['Old'], ['New'], 3],
  ]);
  assert.deepEqual(v.added.map((k) => [k.attr, k.value]), [['authors', ['Zed, Anonymous']], ['available', ['false']]], 'people: the names only');
  assert.deepEqual(v.removed.map((k) => [k.attr, k.value]), [['maintainers', ['Ann']], ['notes', ['n']]]);
});

test('F5 states: nothing but the version is an empty view; the previous release withdrawn / pre-release is recorded', () => {
  assert.equal(isEmptyView(view(base, { ...base, version: '1.0.1' })), true);
  const man = (v: string, extra = '') => parseManifest(`foo-${v}.toml`, 'foo', v, `name = "foo"\nversion = "${v}"\n${extra}`, 'fo');
  const rs = buildReleases([man('1.0.0', 'available = false\n'), man('1.1.0-rc1'), man('1.1.0')], new Map());
  assert.deepEqual(rs.map((r) => r.diff?.against ?? null), [
    null,
    { version: '1.0.0', prerelease: false, withdrawn: true },
    { version: '1.1.0-rc1', prerelease: true, withdrawn: false },
  ]);
  assert.equal(rs[1]!.diff!.removed.map((k) => k.attr).join(), 'available', 'available = false -> absent: a removed key');
});

// ---- the release page (kit ReleaseDiff through the socle template) ----

let server: ViteDevServer;
let container: Awaited<ReturnType<typeof AstroContainer.create>>;
before(async () => {
  const cfg = await getViteConfig({ root }, { root, logLevel: 'error' })({ mode: 'development', command: 'serve' });
  server = await createServer({ ...cfg, configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
  container = await createContainer(server);
});
after(async () => {
  await (server as unknown as Record<symbol, Promise<void> | undefined>)[Symbol.for('astro.devServerAppReady')];
  await server?.close();
});
const page = async (toml: string[], version: string) => {
  const ms = toml.map((t, i) => parseManifest(`foo-${i}.toml`, 'foo', /version = "([^"]+)"/.exec(t)![1]!, `name = "foo"\n${t}`, 'fo'));
  const rel = buildReleases(ms, new Map(), () => {}).find((r) => r.version === version)!;
  const mod = (await server.ssrLoadModule('/src/pages/crates/[name]/[version].astro')).default;
  const html = await container.renderToString(mod, { props: { release: rel }, request: new Request(`http://localhost/crates/foo/${version}.html`) });
  // Svelte's SSR markers (<!--[-->, <!---->) are not content: removed so the assertions read the markup
  return (/<section[^>]*data-slot="release-diff"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '').replace(/<!--[\s\S]*?-->/g, '');
};
// Visible text: screen-reader-only spans out; a cell boundary (term, value, row, paragraph, heading, the mark) reads as a space.
const text = (h: string) => h.replace(/<span class="sr-only"[^>]*>[^<]*<\/span>/g, '')
  .replace(/<\/(dt|dd|li|p|h2|h3|div)>|(<\/svg>[^<]*<\/span>)/g, (m) => `${m} `)
  .replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const ORIGIN = (c: string) => `[origin]\nurl = "git+https://github.com/o/foo.git"\ncommit = "${c}"\n`;

test('F5 page: first release -> heading "Changes" and the explicit first-release sentence, no list', async () => {
  const s = await page([`version = "1.0.0"\n`], '1.0.0');
  assert.match(s, /data-diff-state="first"/);
  assert.equal(text(s), 'Changes Nothing to compare with: there is no earlier release of foo in the index.');
});

test('F5 page: nothing but the version -> "No manifest changes besides the version."; previous link', async () => {
  const s = await page([`version = "1.0.0"\n`, `version = "1.0.1"\n`], '1.0.1');
  assert.match(s, /data-diff-state="none"/);
  assert.match(s, /<a class="link" href="\.\.\/\.\.\/crates\/foo\/1\.0\.0\.html" data-diff-prev-link="">foo 1\.0\.0<\/a>/);
  assert.equal(text(s), 'Changes since 1.0.0 Compared with foo 1.0.0, the previous release in version order, as the index stood when this site was built. No manifest changes besides the version.');
});

test('F5 page: only the pinned source moved -> the source row, the GitHub comparison link (new tab), the explicit sentence', async () => {
  const s = await page([`version = "1.0.0"\n${ORIGIN(A)}`, `version = "1.1.0"\n${ORIGIN(B)}`], '1.1.0');
  assert.match(s, /data-diff-state="source"/);
  assert.match(s, /on GitHub<span class="sr-only"> \(foo 1\.0\.0 to 1\.1\.0\)<\/span><span class="sr-only" data-new-tab-hint=""> \(opens in a new tab\)<\/span><\/a>/, 'accessible name: which releases, new tab');
  assert.match(s, new RegExp(`<a class="link" href="https://github.com/o/foo/compare/${A}\\.\\.\\.${B}" target="_blank" rel="nofollow ugc noopener noreferrer" data-user-link="" data-diff-compare="">`));
  assert.match(text(s), new RegExp(`Pinned source Changed Before git https://github.com/o/foo at a{12} After git https://github.com/o/foo at b{12} Compare the two commits on GitHub No other manifest changes besides the version and the pinned source\\.$`));
});

test('F5 page (review r1 F1): an archive origin whose URL, hash and archive-name change shows all three', async () => {
  const s = await page([
    `version = "23.0.0"\n[origin]\nurl = "https://h.example/x-23.tgz"\narchive-name = "x-23.tgz"\nhashes = ["sha512:aa"]\n`,
    `version = "24.0.0"\n[origin]\nurl = "https://h.example/x-24.tgz"\nhashes = ["sha512:bb"]\n`,
  ], '24.0.0');
  assert.match(text(s), /Pinned source Changed Before archive https:\/\/h\.example\/x-23\.tgz After archive https:\/\/h\.example\/x-24\.tgz archive-name Before x-23\.tgz After none hashes Before sha512:aa After sha512:bb No other manifest changes/);
});

// The dependency that links to its crate page must be a crate of THIS build and the others must not be: both are chosen from the
// index FILES at test time (no live crate name pinned; gnatcoll was, and a valid index without it broke the test).
const liveNames = new Set(rawCrates(real().manifests).map((r) => r.name));
const sortedLive = [...liveNames].sort();
const LIVE = sortedLive.find((n) => !n.includes('_')) ?? sortedLive[0]!; // a name without "_" (a <wbr> break point) when there is one
const absent = (n: string) => { while (liveNames.has(n)) n += '_x'; return n; };
const LIBFOO = absent('libfoo'), LIBUDEV = absent('libudev');
test('F5 page: every category, marks are icon + word, licence boxed first, previous withdrawn pre-release said', async () => {
  const s = await page([
    `version = "1.0.0-rc1"\navailable = false\nlicenses = "MIT"\ntags = ["a", "b"]\ndescription = "Old"\nnotes = "gone"\n${ORIGIN(A)}[[depends-on]]\n${LIVE} = "^24"\n${LIBFOO} = "^1"\n`,
    `version = "1.0.0"\nlicenses = "Apache-2.0"\ntags = ["b", "c"]\ndescription = "New"\nwebsite = "https://w.example"\n${ORIGIN(B)}[[depends-on]]\n${LIVE} = "^25"\n[[depends-on]]\n[depends-on.'case(os)'.linux]\n${LIBUDEV} = "^2"\n`,
  ], '1.0.0');
  assert.match(s, /data-diff-state="changes"/);
  assert.match(s, /<span data-diff-against-prerelease="">, a pre-release<\/span><span data-diff-against-withdrawn="">, withdrawn \(available = false\)<\/span>/);
  assert.ok(s.indexOf('data-diff-license') < s.indexOf('Pinned source'), 'the licence comes first');
  assert.match(text(s), /License changed MIT → Apache-2\.0 Pinned source/);
  // dependencies: icon (svg) + word, constraint before -> after, condition, link to a crate of the build only
  assert.match(s, /<li class="release-diff-row" data-change="changed" data-dep-changed=""><span class="release-diff-mark" data-change-mark="changed"><svg aria-hidden="true"[^>]*>[\s\S]*?<\/svg>Changed<\/span>/);
  assert.ok(text(s).includes(`Dependencies Added ${LIBUDEV} ^2 (when os = linux) Removed ${LIBFOO} ^1 Changed ${LIVE} ^24 → ^25 Changed values`), text(s));
  assert.ok(s.includes(`<a class="link" href="../../crates/${LIVE}.html">${LIVE}</a>`), `${LIVE}: a crate of the build is linked`);
  assert.ok(!new RegExp(`href="[^"]*${LIBFOO}`).test(s) && !new RegExp(`href="[^"]*${LIBUDEV}`).test(s), 'a crate absent from the build is not linked');
  assert.match(text(s), /Changed values Changed tags Added c Removed a Changed description Before Old After New Manifest keys Added website https:\/\/w\.example Removed available false Removed notes gone$/);
  assert.equal((s.match(/class="release-diff-mark"/g) ?? []).length, (s.match(/<svg aria-hidden="true"/g) ?? []).length, 'every mark has its icon');
});
