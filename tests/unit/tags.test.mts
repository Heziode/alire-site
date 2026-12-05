// Tag pages (/tags/<tag>.html, D-J18): slug/escaping logic on synthetic tags, structural invariants on the live index
// (no literal counts: D-J14), and the real page template rendered from a synthetic group (hostile description + address).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { getViteConfig } from 'astro/config';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { computeFacets } from '../../src/lib/search/facets.ts';
import { groupByTag, refineHref, tagSlug, warnSkipped } from '../../src/lib/tags.ts';
import { emailHits } from '../support/emails.mts';
import { root } from './helpers.mts';

const crate = (name: string, tags: string[], description: string | null = `${name} crate`) => ({ name, description, tags });

test('tagSlug: lowercase [a-z0-9-] words only; anything else has no page', () => {
  assert.equal(tagSlug('embedded'), 'embedded');
  assert.equal(tagSlug('ada-2022'), 'ada-2022');
  assert.equal(tagSlug('6502'), '6502');
  assert.equal(tagSlug('Ada'), 'ada', 'uppercase folds to the lowercase slug (the search lowercases tags too)');
  assert.equal(tagSlug(' spark '), 'spark');
  for (const bad of ['', ' ', '<script>alert(1)</script>', '../x', '../../etc/passwd', 'a/b', 'a b', 'a.b', 'a_b', '-#x', '-x', 'a?b', 'a#b', 'a%2fb', 'été', 'ａｄａ', '日本語', 'a\u0000b', 'index']) {
    assert.equal(tagSlug(bad), null, JSON.stringify(bad));
  }
});

test('groupByTag: merges case variants, dedupes members, sorts slugs and crates, reports skipped tags', () => {
  const g = groupByTag([
    crate('zeta', ['Ada', 'ada', 'web']),
    crate('alpha', ['ada', '<script>', '../x']),
    crate('mid', ['web', 'index', 'été', '']),
  ]);
  assert.deepEqual(g.tags.map((t) => t.slug), ['ada', 'web']);
  assert.deepEqual(g.tags[0]!.crates.map((c) => c.name), ['alpha', 'zeta'], 'zeta carries ada twice (Ada, ada): listed once');
  assert.deepEqual(g.tags[1]!.crates.map((c) => c.name), ['mid', 'zeta']);
  assert.deepEqual(g.skipped, ['', '../x', '<script>', 'index', 'été']);
  assert.deepEqual(groupByTag([]), { tags: [], skipped: [] });
  assert.deepEqual(groupByTag([crate('a', [])]), { tags: [], skipped: [] });
});

test('warnSkipped: silent when nothing is skipped, one JSON-quoted warning line otherwise', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  warnSkipped([]);
  assert.equal(warn.mock.callCount(), 0);
  warnSkipped(['<b>', 'a"b']);
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(warn.mock.calls[0]!.arguments[0], 'tags: 2 tag(s) without a page (not URL-safe): "<b>", "a\\"b"');
});

test('refineHref: the search deep link of the tag, relative to the page root', () => {
  assert.equal(refineHref('../', 'embedded'), '../search.html?q=%23embedded');
  assert.equal(refineHref('./', 'a b&c'), './search.html?q=%23a%20b%26c');
});

test('live index: every facet tag has exactly one group, with the facet count, and every other tag is reported as skipped', () => {
  const crates = JSON.parse(readFileSync(join(root, 'src/generated/crates.json'), 'utf8')) as { name: string; description: string | null; tags: string[] }[];
  assert.ok(crates.length > 0, 'src/generated/crates.json is filled (npm run build first)');
  const facets = computeFacets(crates.map((c) => ({ id: c.name, name: c.name, description: c.description ?? '', tags: c.tags, logins: [], version: '' }) as any));
  const g = groupByTag(crates);
  const fs = facets.tags as { value: string; count: number }[];
  assert.deepEqual(g.tags.map((t) => [t.slug, t.crates.length]).sort(), fs.filter((f) => tagSlug(f.value) !== null).map((f) => [f.value, f.count]).sort());
  assert.deepEqual(g.skipped.map((t) => t.toLowerCase()).sort(), [...new Set(fs.filter((f) => tagSlug(f.value) === null).map((f) => f.value))].sort(), "every facet tag is either a page or reported as skipped");
  const slugs = g.tags.map((t) => t.slug);
  assert.deepEqual(slugs, [...slugs].sort(), 'tags sorted');
  for (const t of g.tags) {
    const names = t.crates.map((c) => c.name);
    assert.deepEqual(names, [...new Set(names)].sort(), `${t.slug}: crates sorted and unique`);
  }
});

let server: ViteDevServer;
let container: Awaited<ReturnType<typeof AstroContainer.create>>;
before(async () => {
  const cfg = await getViteConfig({ root }, { root, logLevel: 'error' })({ mode: 'development', command: 'serve' });
  server = await createServer({ ...cfg, configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
  container = await AstroContainer.create();
});
after(async () => {
  await (server as unknown as Record<symbol, Promise<void> | undefined>)[Symbol.for('astro.devServerAppReady')];
  await server?.close();
});

test('tag page template: escaped description, masked address, relative links, singular count, zero script beyond the layout', async () => {
  const MAIL = 'jo@acme-mail.io';
  const group = { slug: 'ada', crates: [{ name: 'foo', description: `<script>alert(1)</script> & mail ${MAIL}` }, { name: 'bar', description: null }] };
  const page = (await server.ssrLoadModule('/src/pages/tags/[tag].astro')).default;
  const html = await container.renderToString(page, { props: { group }, request: new Request('http://localhost/tags/ada.html') });
  assert.match(html, /<title>Crates tagged #ada — Alire<\/title>/);
  assert.match(html, /data-testid="tag-count"[^>]*>2 crates · <a [^>]*href="\.\.\/search\.html\?q=%23ada"[^>]*>Refine this search<\/a>/);
  assert.match(html, /<a [^>]*href="\.\.\/crates\/foo\.html"[^>]*>foo<\/a>/);
  assert.match(html, /<a [^>]*href="\.\.\/crates\/bar\.html"[^>]*>bar<\/a>/);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; mail '), 'description escaped');
  assert.ok(!html.includes('<script>alert'), 'no injected script');
  assert.deepEqual(emailHits(html), [], 'no plaintext address');
  assert.ok(!html.includes('acme-mail'));
  const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
  assert.equal(scripts.length, 2, `theme-init + site.js only: ${scripts.join(' ')}`);
  assert.ok(!/<astro-island|client:/.test(html));
  const one = await container.renderToString(page, { props: { group: { slug: 'x', crates: [{ name: 'only', description: null }] } }, request: new Request('http://localhost/tags/x.html') });
  assert.match(one, /data-testid="tag-count"[^>]*>1 crate · /);
});

test('crate page: tag chips link to the tag page, an unpaged tag keeps the search link; a README/source URL holding an address is a non-link fallback (dette/007 c)', async () => {
  const MAIL = 'jo@acme-mail.io';
  const crates = JSON.parse(readFileSync(join(root, 'src/generated/crates.json'), 'utf8')) as any[];
  const hal = crates.find((c) => c.name === 'hal');
  assert.ok(hal, 'src/generated/crates.json has hal (run npm run build first)');
  const bad = `${MAIL}`;
  const latest = { ...hal.versions[0], origin: { ...hal.versions[0].origin, readme_href: `https://h.io/u/${MAIL}/README.md`, source_href: `https://h.io/u/${MAIL}.git`, source_link: true } };
  const synthetic = { ...hal, tags: ['Embedded', 'bad tag', bad], versions: [latest, ...hal.versions.slice(1)] };
  const page = (await server.ssrLoadModule('/src/pages/crates/[name].astro')).default;
  const html = await container.renderToString(page, { props: { crate: synthetic, tombstone: null }, request: new Request('http://localhost/crates/hal.html') });
  assert.match(html, /<a [^>]*href="\.\.\/tags\/embedded\.html"[^>]*>#Embedded<\/a>/);
  assert.match(html, /<a [^>]*href="\.\.\/crates\.html\?q=%23bad%20tag"[^>]*>#bad tag<\/a>/);
  assert.ok(!/href="[^"]*acme-mail/.test(html), 'no link holds the address');
  assert.deepEqual(emailHits(html), [], 'no plaintext address');
  assert.match(html, /README at pinned commit: <span class="break-all"[^>]*>https:<button[^>]*data-email-obf=/);
  assert.match(html, /source: https:<button[^>]*data-email-obf=/);
});
