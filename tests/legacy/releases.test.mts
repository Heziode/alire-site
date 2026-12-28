// Release pages, releases.json, Atom feed, state badges and the per-page CSP / cache policy in the BUILT site (dist/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';
import { decodeEmail } from '../../scripts/lib/obfuscate.mts';
import { FEED_LIMIT } from '../../scripts/lib/releases.mts';
import { sortVersionsDesc } from '../../scripts/lib/semver.mts';
import { parseXml } from '../support/xml.mts';
import { rawCrates } from '../support/live-index.mts';
import { readIndex } from '../../scripts/lib/manifest.mts';
import { readIndexGit } from '../../scripts/lib/git.mts';
import { cloneDir } from '../unit/helpers.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dist = join(root, 'dist');
const read = (p: string) => readFileSync(join(dist, p), 'utf8');
const rel = JSON.parse(read('api/v1/releases.json')) as { count: number; releases: { crate: string; version: string; date: string | null; cacheKey: string; url: string }[] };
const meta = JSON.parse(read('api/v1/meta.json')) as { counts: { releases: number } };
const index = JSON.parse(read('api/v1/index.json')) as { crates: { name: string }[] };
// The index FILES the site was built from: every loop below runs over releases.json, which must list exactly their releases,
// so no loop can become vacuous because the output lost releases, and no size of the live index is assumed.
const files = rawCrates(readIndex(join(cloneDir, 'index')));
test('releases.json lists exactly the releases of the index files the site was built from; index.json their crates', () => {
  assert.equal((JSON.parse(read('api/v1/meta.json')) as { index_commit: string }).index_commit, readIndexGit(cloneDir).commit, `dist was built from ${cloneDir}`);
  assert.deepEqual(rel.releases.map((r) => `${r.crate}@${r.version}`).sort(), files.flatMap((f) => f.versions.map((v) => `${f.name}@${v}`)).sort());
  assert.deepEqual(index.crates.map((c) => c.name).sort(), files.map((f) => f.name));
});

test('releases.json lists every release once, newest first, and matches meta/stats counts', () => {
  assert.equal(rel.count, rel.releases.length);
  assert.equal(rel.count, meta.counts.releases);
  assert.equal(new Set(rel.releases.map((r) => `${r.crate}@${r.version}`)).size, rel.count);
  const dated = rel.releases.filter((r) => r.date !== null).map((r) => Date.parse(r.date!));
  assert.deepEqual(dated, [...dated].sort((a, b) => b - a));
  const crates = new Set(index.crates.map((c) => c.name));
  for (const r of rel.releases) assert.ok(crates.has(r.crate), r.crate);
});

test('every release in releases.json has a page at its (relative, host-neutral) url, and every url is relative', () => {
  const missing: string[] = [];
  for (const r of rel.releases) {
    assert.match(r.url, /^\.\.\/\.\.\/crates\/[a-z0-9_]+\/[A-Za-z0-9._+-]+\.html$/);
    if (!existsSync(join(dist, 'api/v1', r.url))) missing.push(`${r.crate}@${r.version}`);
  }
  assert.deepEqual(missing.slice(0, 20), []);
  assert.ok(!/https?:\/\//.test(JSON.stringify(rel)), 'no absolute URL in releases.json');
});

// The rule crate pages obey (legacy-urls.test.mts "crate pages ship zero framework JS"), applied unchanged to release pages:
// no astro-island, no _astro/ chunk, only assets/site.js (the shared theme + click-to-reveal script, loaded by Base.astro
// on every reading page) and exactly one inline script (the theme init). Release pages sit one level deeper, hence `(../)*`.
test('release pages obey the crate-page script rule: no island, no _astro js, only assets/theme-init.js + assets/site.js', () => {
  const bad: string[] = [];
  for (const r of rel.releases) {
    const html = readFileSync(join(dist, 'api/v1', r.url), 'utf8');
    if (html.includes('<astro-island')) bad.push(`${r.url}: astro-island`);
    for (const m of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)) {
      if (!/^(\.\.\/)*assets\/(site|theme-init)\.js$/.test(m[1]!)) bad.push(`${r.url}: script src=${m[1]}`);
    }
    if (/_astro\/[^"']*\.js/.test(html)) bad.push(`${r.url}: references _astro js`);
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)].length;
    if (inline !== 0) bad.push(`${r.url}: ${inline} inline scripts (expected none: the theme init is an external script)`);
  }
  assert.deepEqual(bad.slice(0, 20), []);
});

// Releases of each crate in ASCENDING version order. Nothing is pinned: the crates and versions are whatever releases.json
// lists today. The order is computed here, independently of the release pages and of the date order of releases.json, by
// sortVersionsDesc (semver.mts, unit-tested on its own in tests/unit/semver.test.mts) and, for crates whose versions are all
// plain dotted numbers, cross-checked against a naive numeric sort written in this file.
const byCrate = new Map<string, typeof rel.releases>();
for (const r of rel.releases) byCrate.set(r.crate, [...(byCrate.get(r.crate) ?? []), r]);
for (const [c, rs] of byCrate) {
  const asc = sortVersionsDesc(rs.map((r) => r.version)).reverse();
  byCrate.set(c, asc.map((v) => rs.find((r) => r.version === v)!));
}
const pageOf = (r: { url: string }) => readFileSync(join(dist, 'api/v1', r.url), 'utf8');
const multi = [...byCrate].filter(([, rs]) => rs.length >= 2);
const relHref = (html: string, kind: 'prev' | 'next') => /href="([^"]+)"/.exec(html.match(new RegExp(`<a\\b[^>]*\\brel="${kind}"[^>]*>`))?.[0] ?? '')?.[1];

test('release version order: semver order, equal to a naive numeric sort wherever every version is plain dotted numbers', () => {
  // No size guard: the multi-release crates are those of the index files (releases.json = files, test above).
  assert.equal(multi.length, files.filter((f) => f.versions.length >= 2).length, 'multi-release crates = those of the index files');
  const plain = (v: string) => /^\d+(\.\d+)*$/.test(v);
  const naive = (a: string, b: string) => {
    const x = a.split('.').map(Number), y = b.split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
    return 0;
  };
  for (const [c, rs] of multi) {
    const vs = rs.map((r) => r.version);
    if (vs.every(plain)) assert.deepEqual(vs, [...vs].sort(naive), c);
  }
});

// Each release page links its ADJACENT neighbours in that order: rel=prev = the next lower version, rel=next = the next higher
// one; the lowest version has no previous link and says so (data-diff="first"); the highest has no next link (data-no-next).
test('release pages: rel=prev / rel=next are the adjacent versions; first and last releases are marked', () => {
  for (const rs of byCrate.values()) {
    rs.forEach((r, i) => {
      const html = pageOf(r);
      assert.equal(relHref(html, 'prev'), i > 0 ? rs[i - 1]!.url : undefined, `${r.url}: previous release`);
      assert.equal(relHref(html, 'next'), i + 1 < rs.length ? rs[i + 1]!.url : undefined, `${r.url}: next release`);
      assert.equal(/data-diff="first"/.test(html), i === 0, `${r.url}: first-release marker`);
      assert.equal(/data-no-next/.test(html), i === rs.length - 1, `${r.url}: no-next marker`);
      for (const m of html.matchAll(/data-email-obf="([^"]+)"/g)) {
        const addr = decodeEmail(m[1]!);
        assert.ok(addr && addr.includes('@'), `${r.url}: ${m[1]}`);
        assert.equal(html.includes(addr!), false, `${r.url}: plaintext address on the page`);
      }
    });
  }
});

test('every crate Versions tab links every release to its page, and the crate page links the state badge', () => {
  for (const [crate, rs] of byCrate) {
    const html = read(`crates/${crate}/versions.html`);
    for (const r of rs) assert.ok(html.includes(`href="${r.url}"`), `${crate}: ${r.version}`);
    assert.match(read(`crates/${crate}.html`), new RegExp(`href="\\.\\./badges/${crate}/state\\.json"`), crate);
  }
});

test('releases.xml: strict XML, Atom shape, newest FEED_LIMIT dated releases, ids = tag: URIs, links resolve to real pages', () => {
  const xml = read('feeds/releases.xml');
  const feed = parseXml(xml);
  assert.equal(feed.name, 'feed');
  const entries = feed.children.filter((c) => c.name === 'entry');
  assert.equal(entries.length, FEED_LIMIT);
  const dated = rel.releases.filter((r) => r.date !== null).slice(0, FEED_LIMIT);
  const t = (n: typeof feed, name: string) => n.children.find((c) => c.name === name)!.text;
  assert.deepEqual(entries.map((e) => t(e, 'title')), dated.map((r) => `${r.crate} ${r.version}`));
  assert.equal(t(feed, 'updated'), dated[0]!.date);
  const ids = entries.map((e) => t(e, 'id'));
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^tag:alire\.ada\.dev,2020-09-01:release\/[a-z0-9_]+\/[A-Za-z0-9._+-]+$/);
  for (const e of entries) {
    const href = e.children.find((c) => c.name === 'link')!.attrs.href!;
    assert.ok(existsSync(join(dist, 'feeds', href)), href);
    assert.ok(Date.parse(t(e, 'updated')) > 0);
  }
});

test('state badges: <crate>/state.json for every crate; legacy <crate>.json untouched', () => {
  for (const c of index.crates) {
    const j = JSON.parse(read(`badges/${c.name}/state.json`));
    assert.equal(j.message, 'active');
    assert.equal(j.label, c.name);
    assert.equal(j.schemaVersion, 1);
    // the legacy badge of every live crate keeps carrying its current version (whatever crates the index holds)
    const legacy = JSON.parse(read(`badges/${c.name}.json`));
    assert.equal(legacy.label, c.name);
    assert.equal(legacy.message, (JSON.parse(read(`api/v1/crates/${c.name}.json`)) as { version: string | null }).version ?? '', c.name);
  }
  assert.equal(index.crates.length, files.length, 'every crate of the index files was checked');
});

// GitHub Pages sends no custom header (no _headers, no per-path rule): what a page gets is its <meta> CSP, and the cache policy is
// the host's own for every HTML page. Release pages therefore get exactly what /crates/<name>.html gets: the same CSP tag, no cache directive.
test('release pages: the same meta CSP as /crates/<name>.html, no per-path rule, no immutable cache directive', () => {
  assert.equal(existsSync(join(dist, '_headers')), false, 'no _headers (GitHub Pages ignores it)');
  const cspTag = (html: string) => {
    const tags = html.match(/<meta http-equiv="Content-Security-Policy"[^>]*>/g) ?? [];
    assert.equal(tags.length, 1);
    return tags[0];
  };
  // every release page of every crate (none is pinned) carries exactly the CSP tag of its crate page, and that tag is the policy
  let checked = 0;
  for (const [crate, rs] of byCrate) {
    const page = cspTag(read(`crates/${crate}.html`));
    assert.match(page, /content="default-src 'self'; /, crate);
    for (const r of rs) {
      const html = pageOf(r);
      assert.equal(cspTag(html), page, r.url);
      assert.doesNotMatch(html, /http-equiv="(Cache-Control|Expires|Pragma)"/i, r.url);
      checked++;
    }
  }
  assert.equal(checked, files.reduce((n, f) => n + f.versions.length, 0), 'every release of the index files was checked');
});

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
test('release pages: "Not the latest version" banner with the exact latest link on every older release; none on the latest', () => {
  // The latest version is the crate's own (api/v1/crates/<crate>.json), for every crate of this build.
  const wrong: string[] = [];
  let banners = 0;
  for (const [crate, rs] of byCrate) {
    const latest = (JSON.parse(read(`api/v1/crates/${crate}.json`)) as { version: string | null }).version;
    for (const r of rs) {
      const html = pageOf(r);
      const has = html.includes('data-latest-banner');
      if (has !== (latest !== r.version)) { wrong.push(r.url); continue; }
      if (!has) {
        assert.doesNotMatch(html, /Not the latest/, r.url);
        continue;
      }
      banners++;
      assert.match(html, /role="note"/, r.url);
      assert.match(html, /Not the latest version\./, r.url);
      assert.match(html, new RegExp(`<a [^>]*href="\\.\\./\\.\\./crates/${esc(crate)}/${esc(latest!)}\\.html"[^>]*data-latest-link[^>]*>${esc(crate)} ${esc(latest!)}</a>`), r.url);
    }
  }
  assert.deepEqual(wrong.slice(0, 20), []);
  // every non-latest release of the index files carries the banner (the latest = the crate's own version, see the loop)
  assert.equal(banners, files.reduce((n, f) => n + f.versions.filter((v) => v !== f.versions[0]).length, 0), 'banner count = older releases of the index files');
});
