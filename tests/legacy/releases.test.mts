// Release pages, releases.json, Atom feed, state badges and the per-page CSP / cache policy in the BUILT site (dist/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';
import { decodeEmail } from '../../scripts/lib/obfuscate.mts';
import { FEED_LIMIT } from '../../scripts/lib/releases.mts';
import { parseXml } from '../support/xml.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dist = join(root, 'dist');
const read = (p: string) => readFileSync(join(dist, p), 'utf8');
const rel = JSON.parse(read('api/v1/releases.json')) as { count: number; releases: { crate: string; version: string; date: string | null; cacheKey: string; url: string }[] };
const meta = JSON.parse(read('api/v1/meta.json')) as { counts: { releases: number } };
const index = JSON.parse(read('api/v1/index.json')) as { crates: { name: string }[] };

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

// Releases of each crate, newest first, from releases.json (the index decides which crates and versions exist today).
const byCrate = new Map<string, typeof rel.releases>();
for (const r of rel.releases) byCrate.set(r.crate, [...(byCrate.get(r.crate) ?? []), r]);
const pageOf = (r: { url: string }) => readFileSync(join(dist, 'api/v1', r.url), 'utf8');

// The previous link follows the crate's version order, not the date order of releases.json, so the test checks the
// relation that holds for any index: a rel=prev target is another release of the same crate, and a page has no
// previous link exactly when it says it is the first release.
test('release pages: rel=prev targets another release of the same crate; exactly the first release has no previous link', () => {
  let withPrev = 0;
  for (const r of rel.releases) {
    const html = pageOf(r);
    const tag = html.match(/<a\b[^>]*\brel="prev"[^>]*>/)?.[0];
    if (tag) {
      withPrev++;
      const href = /href="([^"]+)"/.exec(tag)![1]!;
      const own = byCrate.get(r.crate)!.map((x) => x.url);
      assert.ok(own.includes(href), `${r.url} links to ${href}, not a release of ${r.crate}`);
    }
    assert.equal(tag === undefined, /data-diff="first"/.test(html), `${r.url}: first-release marker and missing previous link disagree`);
    for (const m of html.matchAll(/data-email-obf="([^"]+)"/g)) {
      const addr = decodeEmail(m[1]!);
      assert.ok(addr && addr.includes('@'), `${r.url}: ${m[1]}`);
      assert.equal(html.includes(addr!), false, `${r.url}: plaintext address on the page`);
    }
  }
  const multi = [...byCrate.values()].some((rs) => rs.length >= 2);
  assert.equal(withPrev > 0, multi, 'a previous link exists exactly when some crate has two releases');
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
  }
  assert.equal(JSON.parse(read('badges/hal.json')).message, JSON.parse(read('api/v1/crates/hal.json')).version);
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
  const crate = cspTag(read('crates/hal.html'));
  assert.match(crate, /content="default-src 'self'; /);
  for (const p of ['crates/hal/0.4.0.html', `crates/hal/${(JSON.parse(read('api/v1/crates/hal.json')) as { version: string }).version}.html`]) {
    const html = read(p);
    assert.equal(cspTag(html), crate, p);
    assert.doesNotMatch(html, /http-equiv="(Cache-Control|Expires|Pragma)"/i, p);
  }
});

test('release pages: "Not the latest version" banner with the exact latest link; next link; none on the latest', () => {
  const latest = (JSON.parse(read('api/v1/crates/hal.json')) as { version: string }).version;
  const old = read('crates/hal/0.4.0.html');
  assert.match(old, /data-latest-banner/);
  assert.match(old, /role="note"/);
  assert.match(old, /Not the latest version\./);
  assert.match(old, new RegExp(`<a [^>]*href="\\.\\./\\.\\./crates/hal/${latest.replace(/\./g, '\\.')}\\.html"[^>]*data-latest-link[^>]*>hal ${latest.replace(/\./g, '\\.')}</a>`));
  assert.match(old, /rel="next" href="\.\.\/\.\.\/crates\/hal\/1\.0\.0\.html"/);
  const cur = read(`crates/hal/${latest}.html`);
  assert.doesNotMatch(cur, /data-latest-banner|Not the latest/);
  assert.doesNotMatch(cur, /rel="next"/);
  assert.match(cur, /data-no-next/);
  // every release: banner iff not the newest of its crate
  const byCrate = new Map<string, string>();
  for (const r of rel.releases) {
    const c = JSON.parse(read(`api/v1/crates/${r.crate}.json`)) as { version: string };
    byCrate.set(r.crate, c.version);
  }
  const wrong: string[] = [];
  for (const r of rel.releases) {
    const html = readFileSync(join(dist, 'api/v1', r.url), 'utf8');
    if (html.includes('data-latest-banner') !== (byCrate.get(r.crate) !== r.version)) wrong.push(r.url);
  }
  assert.deepEqual(wrong.slice(0, 20), []);
});
