// Release pages, releases.json, Atom feed, state badges and cache headers in the BUILT site (dist/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';
import { decodeEmail } from '../../scripts/lib/obfuscate.mts';
import { FEED_LIMIT } from '../../scripts/lib/releases.mts';
import { parseXml } from '../support/xml.mts';
import { headersFor } from '../../scripts/write-headers.mjs';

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

const shape = (html: string) => {
  const scripts: string[] = [];
  let main = false;
  const visit = (n: any) => {
    if (n.nodeName === 'script') scripts.push(n.attrs.find((a: any) => a.name === 'src')?.value ?? '(inline)');
    if (n.nodeName === 'main') main = true;
    for (const c of n.childNodes ?? []) visit(c);
  };
  visit(parse(html));
  return { scripts, main, islands: html.includes('<astro-island') };
};

test('release pages are non-island: only assets/site.js + the inline theme script, 0 B framework JS', () => {
  const bad: string[] = [];
  for (const r of rel.releases) {
    const html = readFileSync(join(dist, 'api/v1', r.url), 'utf8');
    const s = shape(html);
    if (!s.main) bad.push(`${r.url}: no <main>`);
    if (s.islands) bad.push(`${r.url}: astro-island`);
    if (/_astro\/[^"']*\.js/.test(html)) bad.push(`${r.url}: _astro js`);
    if (JSON.stringify(s.scripts) !== JSON.stringify(['(inline)', '../../assets/site.js'])) bad.push(`${r.url}: scripts ${s.scripts.join(',')}`);
  }
  assert.deepEqual(bad.slice(0, 20), []);
});

test('hal 1.0.0 release page: facts, previous-release link, diff, obfuscated email that round-trips, no plaintext', () => {
  const html = read('crates/hal/1.0.0.html');
  assert.match(html, /<h1[^>]*>[\s\S]*hal[\s\S]*1\.0\.0/);
  assert.match(html, /href="\.\.\/\.\.\/crates\/hal\/0\.4\.0\.html"/);
  assert.match(html, /rel="prev"/);
  assert.match(html, /data-diff="changes"/);
  assert.match(html, /data-diff-changed="origin"/);
  const obf = [...html.matchAll(/data-email-obf="([^"]+)"/g)].map((m) => m[1]!);
  assert.ok(obf.length >= 1);
  for (const o of obf) {
    const addr = decodeEmail(o);
    assert.ok(addr && addr.includes('@'), o);
    assert.equal(html.includes(addr!), false, 'plaintext address on the page');
  }
});

test('first release page says so (no previous link, no diff table)', () => {
  const html = read('crates/hal/0.1.0.html');
  assert.match(html, /data-diff="first"/);
  assert.doesNotMatch(html, /rel="prev"/);
});

test('crate page links every release to its page', () => {
  const html = read('crates/hal.html');
  for (const v of ['0.1.0', '0.3.0', '0.3.1', '0.4.0', '1.0.0']) assert.match(html, new RegExp(`href="\\.\\./crates/hal/${v.replace(/\./g, '\\.')}\\.html"`));
  assert.match(html, /href="\.\.\/badges\/hal\/state\.json"/);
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

test('_headers: release pages immutable, CSP kept for everything', () => {
  const h = read('_headers');
  assert.match(h, /^\/\*\n {2}Content-Security-Policy: /);
  assert.match(h, /\n\/crates\/:name\/:version\n {2}Cache-Control: public, max-age=31536000, immutable\n\n\/crates\/:name\/index\.html\n {2}! Cache-Control\n$/);
  // which real files of dist get the immutable header (platform semantics emulated by headersFor)
  const immutable = (p: string) => headersFor('/' + p)['Cache-Control'] === 'public, max-age=31536000, immutable';
  const walkFiles = (d: string, base = ''): string[] => readdirSync(join(d, base), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walkFiles(d, `${base}${e.name}/`) : [`${base}${e.name}`]);
  const files = walkFiles(dist).filter((f) => f.endsWith('.html'));
  const got = files.filter(immutable).sort();
  const want = rel.releases.map((r) => r.url.slice('../../'.length)).sort();
  assert.deepEqual(got, want, 'exactly the release pages are immutable (not crates/<name>.html, crates/page-N.html, stubs, docs, ...)');
});
