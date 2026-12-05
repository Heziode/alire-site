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
import { chipHref, groupByTag, listItems, refineHref, tagPageSet, tagSlug, warnSkipped } from '../../src/lib/tags.ts';
import { emailHits } from '../support/emails.mts';
import { root } from './helpers.mts';
import { parseManifest } from '../../scripts/lib/manifest.mts';
import { buildCrates } from '../../scripts/lib/model.mts';
import { buildReleases } from '../../scripts/lib/releases.mts';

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

const MAIL = 'jo@acme-mail.io';
const live = () => JSON.parse(readFileSync(join(root, 'src/generated/crates.json'), 'utf8')) as { name: string; tags: string[] }[];
// A synthetic crate record (built from a synthetic manifest) that carries the name of a crate the page accepts (the page
// requires a dependents.json entry for a live crate); nothing else about the live index is read or asserted.
const dependentsKey = () => Object.keys((JSON.parse(readFileSync(join(root, 'src/generated/dependents.json'), 'utf8')) as { crates: object }).crates)[0]!;
const manifest = (name: string, version: string, extra: string) => parseManifest(`${name}-${version}.toml`, name, version, `name = "${name}"\nversion = "${version}"\n${extra}`, name.slice(0, 2));
const pageOf = async (p: string) => (await server.ssrLoadModule(p)).default;

test('chipHref / tagPageSet: a chip links to a page only when that page exists in this build', () => {
  const pages = tagPageSet([{ name: 'a', tags: ['Ada', 'web'] }]);
  assert.deepEqual([...pages].sort(), ['ada', 'web']);
  assert.equal(chipHref('../', 'Ada', pages), '../tags/ada.html');
  assert.equal(chipHref('../', 'only-on-an-old-release', pages), '../search.html?q=%23only-on-an-old-release', 'URL-safe but no current crate has it');
  assert.equal(chipHref('../', 'a b', pages), '../search.html?q=%23a%20b');
  assert.equal(chipHref('../', 'index', pages), '../search.html?q=%23index');
});

test('crate page: chips link to existing tag pages only; README/source URL holding an address is a masked non-link (dette/007 c)', async () => {
  const name = dependentsKey();
  const [crate] = buildCrates([manifest(name, '1.0.0', 'description = "d"\ntags = ["Embedded", "bad tag", "zz-no-current-crate-has-this"]\n')]);
  const hasPage = [...tagPageSet(live())][0]!; // any tag the live index has a page for: no name pinned
  const withPage = { ...crate!, tags: [hasPage, ...crate!.tags] };
  const latest = { ...withPage.versions[0], origin: { ...withPage.versions[0].origin, readme_href: `https://h.io/u/${MAIL}/README.md`, source_href: `https://h.io/u/${MAIL}.git`, source_link: true } };
  const synthetic = { ...withPage, versions: [latest, ...withPage.versions.slice(1)] };
  const html = await container.renderToString(await pageOf('/src/pages/crates/[name].astro'), { props: { crate: synthetic, tombstone: null }, request: new Request(`http://localhost/crates/${name}.html`) });
  assert.match(html, new RegExp(`<a [^>]*href="\\.\\./tags/${hasPage}\\.html"[^>]*>#${hasPage}</a>`));
  assert.match(html, /<a [^>]*href="\.\.\/search\.html\?q=%23bad%20tag"[^>]*>#bad tag<\/a>/);
  assert.match(html, /<a [^>]*href="\.\.\/search\.html\?q=%23zz-no-current-crate-has-this"[^>]*>#zz-no-current-crate-has-this<\/a>/);
  assert.ok(!/href="[^"]*acme-mail/.test(html), 'no link holds the address');
  assert.deepEqual(emailHits(html), [], 'no plaintext address');
  assert.match(html, /README at pinned commit: <span class="break-all"[^>]*>https:<button[^>]*data-email-obf=/);
  assert.match(html, /source: https:<button[^>]*data-email-obf=/);
});

test('release page: a URL-safe tag only an older release carries links to the search, not to a missing tag page', async () => {
  const rs = buildReleases([
    manifest('foo', '1.0.0', 'tags = ["zz-only-on-the-old-release", "bad tag"]\n'),
    manifest('foo', '1.1.0', 'tags = ["other"]\n'),
  ], new Map(), () => {});
  const old = rs.find((r) => r.version === '1.0.0')!;
  const html = await container.renderToString(await pageOf('/src/pages/crates/[name]/[version].astro'), { props: { release: old }, request: new Request('http://localhost/crates/foo/1.0.0.html') });
  assert.ok(!tagPageSet(live()).has('zz-only-on-the-old-release'), 'precondition: no current crate has the tag');
  assert.match(html, /<a [^>]*href="\.\.\/\.\.\/search\.html\?q=%23zz-only-on-the-old-release"[^>]*>#zz-only-on-the-old-release<\/a>/);
  assert.match(html, /<a [^>]*href="\.\.\/\.\.\/search\.html\?q=%23bad%20tag"[^>]*>#bad tag<\/a>/);
  assert.ok(!html.includes('tags/zz-only'), 'no link to a missing tag page');
});

test('/tags.html items: an unpaged tag links to the search; one holding an address is not linked and never reaches an href', async () => {
  const { hasEmail } = await import('../../scripts/lib/diff-view.mts');
  const crates = [{ name: 'a', tags: ['ok', 'a b', MAIL, 'index'] }, { name: 'b', tags: ['ok', 'a b'] }];
  const items = listItems(crates, '../', hasEmail);
  assert.deepEqual(items.map((i) => [i.label, i.n, i.href]), [
    ['ok', 2, '../tags/ok.html'], ['a b', 2, '../search.html?q=%23a%20b'], ['index', 1, '../search.html?q=%23index'], [MAIL, 1, null],
  ]);
  const html = await container.renderToString(await pageOf('/src/components/tags/TagList.astro'), { props: { items } });
  assert.deepEqual(emailHits(html), [], 'no plaintext address (text or attribute)');
  assert.ok(!html.includes('acme-mail'));
  assert.match(html, /data-email-obf=/, 'the address stays revealable');
  assert.ok(!/<a [^>]*href="[^"]*%40/.test(html), 'no link carries the encoded address');
});
