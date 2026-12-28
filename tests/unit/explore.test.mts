// Lot F4: the Explore pages. (1) The rules of scripts/lib/explore.mts on a synthetic index, with exact values for every rule and every
// edge (one per maintainer, at most two per maintainer, a hidden target row, unknown and migration dates, the 90-day window counted from
// the index commit). (2) The hand-written config (src/lib/explore-config.ts). (3) The generated file of the build (src/generated/
// explore.json) against an oracle recomputed here from src/generated/crates.json and dependents.json, without the functions under test;
// on the frozen index of round 5 (commit a690a2d) also the exact figures checked against the owner-validated mockup. (4) The socle
// template (components/pages/ExplorePage.astro) rendered through the Astro container: every block, and the explicit empty states.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { getViteConfig } from 'astro/config';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { exploreData, topicQuery, COTAG_LIMIT, type ExploreData as ExploreJson } from '../../scripts/lib/explore.mts';
import type { CrateRecord } from '../../scripts/lib/model.mts';
import { EMBEDDED_TARGETS, EXPLORE_TOPICS, type ExploreTopicConfig } from '../../src/lib/explore-config.ts';
import { parseQueryFull, serializeQuery } from '../../src/lib/search/grammar.ts';
import { cloneDir, real, root } from './helpers.mts';
import { rawCrates } from '../support/live-index.mts';
import { readHistory } from '../../scripts/lib/history.mts';
import { readIndexGit } from '../../scripts/lib/git.mts';
import { parseMaintainer } from '../../scripts/lib/obfuscate.mts';
import { createContainer } from '../support/container.mts';

// ---- (1) rules, synthetic index ----

const rec = (name: string, o: { tags: string[]; logins: string[]; deps?: string[]; exe?: boolean; added?: string | null }): CrateRecord => ({
  name, version: '1.0.0', description: `${name} description`, long_description: null, licenses: 'MIT', tags: o.tags,
  maintainers: [], maintainers_logins: o.logins, authors: [], website: null, website_href: null,
  dependencies: (o.deps ?? []).map((d) => ({ name: d })) as CrateRecord['dependencies'], dependents: [], external: false, externals: [],
  provides: null, forbids: null, last_modified: null, freshness: null, docs_url: '', source_link: null, variant: 'source',
  executables: o.exe ? [name] : [], os_available: [], maintainer_count: o.logins.length, system_packages: [], toolchain: null, provided_to: [],
  indexed_since: null,
  versions: [{ version: '1.0.0', prerelease: false, available: true, added_on: o.added === undefined ? null : o.added, origin: null, extra: {} }],
});

const synthetic: CrateRecord[] = [
  rec('a1', { tags: ['t', 'a', 'x'], logins: ['alice'], added: '2026-12-03T10:00:00Z' }),
  rec('a2', { tags: ['t', 'a'], logins: ['alice'], added: '2026-12-02T10:00:00Z' }),
  rec('a3', { tags: ['t'], logins: ['Alice'], added: '2026-12-01T10:00:00Z' }), // same maintainer, other case
  rec('b1', { tags: ['t', 'b', 'x'], logins: ['bob'], exe: true, added: '2026-11-30T10:00:00Z' }),
  rec('b2', { tags: ['t', 'b'], logins: ['bob'], added: '2026-01-01T10:00:00Z' }), // older than 90 days
  rec('c1', { tags: ['t', 'c'], logins: ['carol'], added: '2026-09-06T00:00:00Z' }), // 89 days before the commit
  rec('d1', { tags: ['t'], logins: ['dave'], added: null }), // date unknown
  rec('e1', { tags: ['t'], logins: ['erin'], added: '2019-06-01T00:00:00Z' }), // before the index migration
  rec('u1', { tags: ['other'], logins: ['zed'], deps: ['a1', 'a2', 'b1'] }),
  rec('u2', { tags: [], logins: ['zed'], deps: ['a1', 'a2'] }),
  rec('u3', { tags: [], logins: ['zed'], deps: ['a1', 'b2'] }),
  rec('u4', { tags: [], logins: ['zed'], deps: ['c1'] }),
];
const cfg: ExploreTopicConfig = {
  id: 'spark', tag: 't', title: 'T crates', short: 'T', blurb: 'The t topic.',
  presets: [{ label: 'Most used first', sort: 'dependents' }, { label: 'Newest', sort: 'updated' }, { label: 'Libraries', is: ['library'] }, { label: 'With x', tags: ['x'] }],
  targets: [{ tag: 'a', label: 'A', detail: 'a boards' }, { tag: 'c', label: 'C', detail: 'c boards' }, { tag: 'b', label: 'B', detail: 'b boards' }],
};
const git = { commit: '0123456789abcdef0123456789abcdef01234567', committed_at: '2026-12-04T00:00:00Z' };
const names = (xs: { name: string }[]) => xs.map((x) => x.name);

test('explore data: the file carries the index commit and counts back from its date, not the build date', () => {
  const d = exploreData(synthetic, git, [cfg]);
  assert.equal(d.index_commit, git.commit);
  assert.equal(d.as_of, '2026-12-04');
  assert.equal(d.recent_days, 90);
  assert.deepEqual(exploreData(synthetic, git, [cfg]), d, 'deterministic');
});

test('explore data: figures (topic, share, maintainers case-insensitive, 90 days from the commit, libraries and programs)', () => {
  const t = exploreData(synthetic, git, [cfg]).topics[0]!;
  assert.deepEqual(t.all, { query: '#t', count: 8 });
  assert.equal(t.indexTotal, 12);
  assert.equal(t.sharePct, 66.7);
  assert.equal(t.maintainers, 5, 'alice/Alice, bob, carol, dave, erin');
  assert.equal(t.updated90, 5, 'a1, a2, a3, b1, c1: b2 is older, d1 unknown, e1 before the migration');
  assert.deepEqual(t.libraries, { query: '#t is:library', count: 7 });
  assert.deepEqual(t.programs, { query: '#t is:executable', count: 1 });
});

test('explore data: presets are serialised queries with the count the list page shows; a sort-only preset is flagged', () => {
  const t = exploreData(synthetic, git, [cfg]).topics[0]!;
  assert.deepEqual(t.presets, [
    { label: 'Most used first', sortOnly: true, query: '#t sort:dependents', count: 8 },
    { label: 'Newest', sortOnly: true, query: '#t sort:new', count: 8 },
    { label: 'Libraries', sortOnly: false, query: '#t is:library', count: 7 },
    { label: 'With x', sortOnly: false, query: '#t #x', count: 2 },
  ]);
});

test('explore data: "Start here" = most direct dependents, one per maintainer; "Also widely used" = the next ones, never the same crate', () => {
  const t = exploreData(synthetic, git, [cfg]).topics[0]!;
  assert.deepEqual(t.start.map((c) => [c.name, c.dependents]), [['a1', 3], ['b1', 1], ['c1', 1]], 'a2 (alice) and b2 (bob) skipped; d1 has none');
  assert.deepEqual(t.widely.map((c) => [c.name, c.dependents]), [['a2', 2], ['b2', 1]]);
  assert.deepEqual(t.start[0]!.tags, ['a', 'x'], 'the topic tag is removed from a crate\'s tags');
});

test('explore data: "Recently updated" = latest release first, real dates only, at most two per maintainer', () => {
  const t = exploreData(synthetic, git, [cfg]).topics[0]!;
  assert.deepEqual(names(t.recent), ['a1', 'a2', 'b1', 'c1', 'b2'], 'a3 is alice\'s third; d1 (unknown) and e1 (migration) have no date');
  assert.deepEqual(t.recent[0]!.updated, { iso: '2026-12-03T10:00:00Z', text: '2026-12-03' });
});

test('explore data: "By target" rows by count then config order, crates by dependents, a row under two crates hidden and named', () => {
  const t = exploreData(synthetic, git, [cfg]).topics[0]!;
  assert.deepEqual(t.targets!.map((r) => [r.label, r.query, r.count, r.crates.map((c) => `${c.name}:${c.dependents}`)]), [
    ['A', '#t #a', 2, ['a1:3', 'a2:2']],
    ['B', '#t #b', 2, ['b1:1', 'b2:1']],
  ]);
  assert.deepEqual(t.targetsHidden, ['C']);
  assert.equal(exploreData(synthetic, git, [{ ...cfg, targets: null }]).topics[0]!.targets, null, 'no target list: null, not []');
});

test('explore data: "Often tagged with" = tags shared by two crates or more, most first then by name, with their total', () => {
  const t = exploreData(synthetic, git, [cfg]).topics[0]!;
  assert.deepEqual(t.cotags, [{ tag: 'a', query: '#t #a', count: 2 }, { tag: 'b', query: '#t #b', count: 2 }, { tag: 'x', query: '#t #x', count: 2 }]);
  assert.equal(t.cotagsTotal, 3);
});

test('explore data: a topic no crate carries gives zeros and empty lists, never an error', () => {
  const t = exploreData(synthetic, git, [{ ...cfg, tag: 'none' }]).topics[0]!;
  assert.deepEqual([t.all.count, t.maintainers, t.updated90, t.start.length, t.widely.length, t.recent.length, t.cotags.length, t.targets!.length], [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(t.targetsHidden, ['A', 'C', 'B']);
});

test('topicQuery: the topic tag first, then the terms, in the grammar\'s canonical order (serializeQuery)', () => {
  assert.equal(topicQuery('spark', { tags: ['embedded'], is: ['library'], sort: 'dependents' }), '#spark #embedded is:library sort:dependents');
});

// ---- (2) the hand-written config ----

test('explore config: two topics; each has sort:dependents and sort:new presets and every preset adds a term to the topic', () => {
  assert.deepEqual(EXPLORE_TOPICS.map((t) => t.id), ['spark', 'embedded']);
  for (const t of EXPLORE_TOPICS) {
    const sorts = t.presets.map((p) => p.sort).filter(Boolean);
    assert.ok(sorts.includes('dependents') && sorts.includes('updated'), `${t.id}: sort presets`);
    for (const p of t.presets) {
      assert.ok((p.tags?.length ?? 0) + (p.is?.length ?? 0) + (p.sort ? 1 : 0) > 0, `${t.id} "${p.label}": adds nothing`);
      const q = topicQuery(t.tag, p);
      assert.equal(serializeQuery(parseQueryFull(q)), q, `${t.id} "${p.label}": the query reads back as written`);
      assert.ok(parseQueryFull(q).tags[0] === t.tag, `${t.id} "${p.label}": starts with the topic tag`);
    }
  }
  assert.equal(EXPLORE_TOPICS.find((t) => t.id === 'spark')!.targets, null);
});

test('explore config: the target tags of Embedded are lower-case tag words, unique, each with a label and a detail', () => {
  assert.equal(EXPLORE_TOPICS.find((t) => t.id === 'embedded')!.targets, EMBEDDED_TARGETS);
  assert.equal(new Set(EMBEDDED_TARGETS.map((t) => t.tag)).size, EMBEDDED_TARGETS.length);
  for (const t of EMBEDDED_TARGETS) {
    assert.match(t.tag, /^[a-z0-9][a-z0-9_-]*$/);
    assert.ok(t.label.trim() && t.detail.trim(), t.tag);
  }
});

// ---- (3) the generated file against an oracle (needs npm run data or a build first, like tags.test.mts) ----

const gen = (f: string) => join(root, 'src/generated', f);
test('explore.json (generated) equals an oracle recomputed from crates.json and dependents.json', () => {
  assert.ok(existsSync(gen('explore.json')), 'src/generated/explore.json is filled (npm run data or npm run build first)');
  const crates = JSON.parse(readFileSync(gen('crates.json'), 'utf8')) as CrateRecord[];
  const deps = (JSON.parse(readFileSync(gen('dependents.json'), 'utf8')) as { crates: Record<string, { direct: string[] }> }).crates;
  const ex = JSON.parse(readFileSync(gen('explore.json'), 'utf8')) as ExploreJson;
  const used = (n: string) => deps[n]?.direct.length ?? 0;
  const since = Date.parse(ex.index_committed_at) - 90 * 86_400_000;
  assert.deepEqual(ex.topics.map((t) => t.id), EXPLORE_TOPICS.map((t) => t.id));
  for (const t of ex.topics) {
    const cfgT = EXPLORE_TOPICS.find((c) => c.id === t.id)!;
    const mine = crates.filter((c) => c.tags.includes(t.tag));
    const has = (c: CrateRecord, tag: string) => c.tags.includes(tag);
    const lib = (c: CrateRecord) => c.variant === 'source' && c.executables.length === 0;
    assert.equal(t.all.count, mine.length, `${t.id}: crates`);
    assert.equal(t.maintainers, new Set(mine.flatMap((c) => c.maintainers_logins.map((l) => l.toLowerCase()))).size, `${t.id}: maintainers`);
    assert.equal(t.libraries.count, mine.filter(lib).length, `${t.id}: libraries`);
    assert.equal(t.programs.count, mine.filter((c) => c.executables.length > 0).length, `${t.id}: programs`);
    const real = (c: CrateRecord) => { const a = c.versions[0]?.added_on; return a && a.slice(0, 10) >= '2020-09-01' ? a : null; };
    assert.equal(t.updated90, mine.filter((c) => real(c) && Date.parse(real(c)!) >= since).length, `${t.id}: updated in 90 days`);
    // each preset: the count of its own terms, computed here
    cfgT.presets.forEach((p, i) => {
      const n = mine.filter((c) => (p.tags ?? []).every((x) => has(c, x)) && (p.is ?? []).every((f) => (f === 'library' ? lib(c) : f === 'executable' ? c.executables.length > 0 : false))).length;
      assert.equal(t.presets[i]!.count, n, `${t.id} preset "${p.label}"`);
    });
    // start / widely: by direct dependents, distinct, one per maintainer in start
    const order = [...t.start, ...t.widely];
    assert.equal(new Set(order.map((c) => c.name)).size, order.length, `${t.id}: no crate in both blocks`);
    for (const c of order) assert.equal(c.dependents, used(c.name), `${t.id}: ${c.name} dependents`);
    const logins = t.start.flatMap((c) => c.logins.map((l) => l.toLowerCase()));
    assert.equal(new Set(logins).size, logins.length, `${t.id}: one crate per maintainer in "Start here"`);
    for (let i = 1; i < t.widely.length; i++) assert.ok(t.widely[i - 1]!.dependents >= t.widely[i]!.dependents, `${t.id}: widely ordered`);
    for (let i = 1; i < t.recent.length; i++) assert.ok(t.recent[i - 1]!.updated!.iso >= t.recent[i]!.updated!.iso, `${t.id}: recent ordered`);
    // cotags: counted here
    for (const c of t.cotags) assert.equal(c.count, mine.filter((m) => has(m, c.tag)).length, `${t.id}: #${c.tag}`);
    assert.ok(t.cotags.length <= COTAG_LIMIT);
    for (const r of t.targets ?? []) assert.equal(r.count, mine.filter((m) => has(m, r.tag)).length, `${t.id}: target ${r.tag}`);
  }
  // The frozen index of round 5 (a690a2d, 2026-12-04): the figures of the owner-validated mockup (ux-analysis/themes-r5/explore-mockup/).
  // Literal counts only on that commit (D-J14: a synced live index is checked by the oracle above).
  if (ex.index_commit.startsWith('a690a2d')) {
    const f = (id: string) => ex.topics.find((t) => t.id === id)!;
    const figs = (id: string) => [f(id).all.count, f(id).maintainers, f(id).updated90, f(id).libraries.count, f(id).programs.count];
    assert.deepEqual(figs('spark'), [58, 29, 16, 52, 6]);
    assert.deepEqual(figs('embedded'), [195, 26, 50, 176, 15]);
    assert.deepEqual(names(f('spark').start), ['sparrow_core', 'functional', 'atomic', 'adacl']);
    assert.deepEqual(f('spark').presets.map((p) => p.count), [58, 58, 52, 6, 23, 11, 6, 5]);
    assert.deepEqual(f('embedded').presets.map((p) => p.count), [195, 195, 31, 29, 10, 23, 15, 12]);
    assert.deepEqual(f('embedded').targets!.map((r) => `${r.label} ${r.count}`), ['RP2040 26', 'ESP32 19', 'STM32 16', 'SAM3X8E 5', 'Arm64 boards 5', 'AVR 4', 'nRF51 3', 'RISC-V 3', 'SAMD51 2']);
  }
});

// ---- (4) the socle template, rendered ----

let server: ViteDevServer;
let container: Awaited<ReturnType<typeof AstroContainer.create>>;
before(async () => {
  const c = await getViteConfig({ root }, { root, logLevel: 'error' })({ mode: 'development', command: 'serve' });
  server = await createServer({ ...c, configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
  container = await createContainer(server);
});
after(async () => {
  await (server as unknown as Record<symbol, Promise<void> | undefined>)[Symbol.for('astro.devServerAppReady')];
  await server?.close();
});

const view = (name: string, dependents: number, updated: { iso: string; text: string } | null = null) => ({
  name, version: '1.0.0', description: `${name} does things`, tags: ['x'], logins: ['alice'], dependents, updated, href: `../crates/${name}.html`, offDemo: false,
});
const link = (query: string, count: number) => ({ query, count, href: `../crates.html?q=${encodeURIComponent(query)}` });
const page = (o: Record<string, unknown> = {}) => ({
  base: '../', id: 'embedded', tag: 'embedded', title: 'Embedded Ada', short: 'Embedded', pageTitle: 't', description: 'd',
  crumbs: [{ label: 'Home', href: '../' }, { label: 'Explore', href: '../explore.html' }, { label: 'Embedded' }],
  topics: [{ id: 'spark', label: 'SPARK', href: '../explore/spark.html', current: false }, { id: 'embedded', label: 'Embedded', href: '../explore/embedded.html', current: true }],
  asOf: '2026-12-04', indexCommit: 'a690a2d', recentDays: 90, indexTotal: 870, sharePct: 22.4,
  all: link('#embedded', 195), maintainers: 26, updated90: 50, libraries: link('#embedded is:library', 176), programs: link('#embedded is:executable', 15),
  presets: [{ ...link('#embedded sort:dependents', 195), label: 'Most used first', sortOnly: true }, { ...link('#embedded #bsp', 10), label: 'Board support packages', sortOnly: false }],
  mostUsed: view('hal', 30), mostRecent: view('ml_kem', 0, { iso: '2026-12-02T15:29:23Z', text: '2026-12-02' }),
  start: [view('hal', 30), view('rp2040_hal', 19)], widely: [view('pico_bsp', 17)], recent: [view('ml_kem', 0, { iso: '2026-12-02T15:29:23Z', text: '2026-12-02' })],
  targets: [{ ...link('#embedded #rp2040', 26), tag: 'rp2040', label: 'RP2040', detail: 'Raspberry Pi Pico', crates: [{ name: 'rp2040_hal', dependents: 19, href: '../crates/rp2040_hal.html', offDemo: false }, { name: 'edc_client', dependents: 0, href: '../crates/edc_client.html', offDemo: false }] }],
  targetsHidden: ['AVR'], cotags: [{ ...link('#embedded #nostd', 31), tag: 'nostd' }], cotagsTotal: 30,
  byDependents: link('#embedded sort:dependents', 195), byNewest: link('#embedded sort:new', 195),
  rules: { figures: 'R-figures', presets: 'R-presets', start: 'R-start', widely: 'R-widely', recent: 'R-recent', targets: 'R-targets', cotags: 'R-cotags' },
  demo: undefined, ...o,
});
const render = async (data: object) => container.renderToString((await server.ssrLoadModule(join(root, 'src/components/pages/ExplorePage.astro'))).default, { props: { data } });
// visible text: a tag boundary is a space, spaces collapsed, no space before punctuation (a missing space INSIDE a text stays missing)
const text = (html: string) => html.replace(/<wbr\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ([.,:)])/g, '$1');

test('ExplorePage: every block, the rule line of each, the searches as links with their counts, the switch', async () => {
  const html = await render(page());
  for (const h of ['Embedded Ada', 'Ready-made searches', 'Start here', 'Also widely used', 'Recently updated', 'By target', 'Often tagged with #embedded']) assert.ok(text(html).includes(h), h);
  for (const r of ['R-figures', 'R-presets', 'R-start', 'R-widely', 'R-recent', 'R-targets', 'R-cotags']) assert.ok(html.includes(r), r);
  assert.match(html, /href="\.\.\/crates\.html\?q=%23embedded%20%23bsp"[^>]*data-count="10"/);
  assert.match(text(html), /Board support packages #embedded #bsp 10 crates/);
  assert.match(text(html), /Most used first #embedded sort:dependents every crate, in that order/, 'no count on a sort-only preset');
  // the current topic is a tag, not a link (no hover state on the page you are on: SB check (h)); the other topic is a link
  assert.match(html, /<span[^>]*aria-current="page"[^>]*>\s*Embedded(<!---->|\s)*<\/span>/);
  assert.match(html, /<a[^>]*href="\.\.\/explore\/spark\.html"[^>]*>\s*SPARK(<!---->|\s)*<\/a>/);
  assert.doesNotMatch(html, /href="\.\.\/explore\/embedded\.html"/);
  assert.match(text(html), /195 crates in the Alire index are tagged #embedded \(22\.4% of the index\), from 26 maintainers\. The most used is hal: 30 crates depend on it directly\. 50 were updated in the last 90 days, most recently ml_kem\. The largest target families are RP2040 \(26\)\. 31 are also tagged #nostd\./);
  assert.match(html, /<time datetime="2026-12-02T15:29:23Z"[^>]*>2026-12-02<\/time>/, 'recent: an absolute date');
  assert.match(text(html), /RP2040 Raspberry Pi Pico rp2040_hal 19 direct dependents · edc_client 26 crates #embedded #rp2040/);
  assert.match(text(html), /Not shown: AVR\./);
  assert.match(text(html), /29 more are not listed\./);
  assert.match(html, /rp2040_<wbr\b/, 'crate names break after "_" only');
  assert.doesNotMatch(html, /style="/, 'no style attribute (CSP)');
});

test('ExplorePage: empty data shows an explicit line in each block, never an empty frame', async () => {
  const html = await render(page({ mostUsed: null, mostRecent: null, updated90: 0, start: [], widely: [], recent: [], targets: [], targetsHidden: ['AVR', 'RP2040'], cotags: [], cotagsTotal: 0 }));
  const t = text(html);
  assert.match(t, /None of them has direct dependents in this index\. 0 were updated in the last 90 days\./);
  assert.match(t, /No crate tagged #embedded has direct dependents in this index\./);
  assert.match(t, /No other crate tagged #embedded has direct dependents\./);
  assert.match(t, /No crate tagged #embedded has a release with a known date\./);
  assert.match(t, /No target tag has enough crates to be shown\..*Not shown: AVR, RP2040\./);
  assert.match(t, /No other tag is carried by two crates tagged #embedded or more\./);
  assert.doesNotMatch(t, /more are not listed/);
});

test('ExplorePage: no "By target" block on a topic without targets (SPARK)', async () => {
  const html = await render(page({ id: 'spark', targets: null, targetsHidden: [] }));
  assert.doesNotMatch(text(html), /By target/);
});

test('ExploreIndexPage: the as-of day (spaced), one tile per topic with its count, linking its page', async () => {
  const html = await container.renderToString((await server.ssrLoadModule(join(root, 'src/components/pages/ExploreIndexPage.astro'))).default, {
    props: { data: { base: './', asOf: '2026-12-04', topics: [
      { id: 'spark', title: 'SPARK crates', blurb: 'B1.', tag: 'spark', count: 58, href: './explore/spark.html' },
      { id: 'embedded', title: 'Embedded Ada', blurb: 'B2.', tag: 'embedded', count: 1195, href: './explore/embedded.html' },
    ] } },
  });
  assert.match(html.replace(/\s+/g, ' '), /as of <time[^>]*>2026-12-04<\/time>\./, 'a space before the day');
  assert.match(text(html), /SPARK crates → 58 crates tagged #spark B1\. Embedded Ada → 1,195 crates tagged #embedded B2\./);
  assert.match(html, /href="\.\/explore\/spark\.html"/);
  assert.match(html, /href="\.\/explore\/embedded\.html"/);
});

// ---- (5) the card fields of the Explore data (src/lib/theme-data.ts, exploreData): licence, published, authors, tags ----
// The cards of the real frozen index (src/generated/*, built by npm run data). Only the cases that the Explore lists contain are
// asserted: every card of spark and embedded has a licence string and a release date, and none has a null author name. The absent
// cases (licence array, licence null, published null, null author name) have no card in these lists, so they are not faked here.

const exploreCards = async (id: string) => {
  const td = (await server.ssrLoadModule(join(root, 'src/lib/theme-data.ts'))) as { exploreData: (id: string, base: string) => any };
  const d = td.exploreData(id, '/');
  return [...d.start, ...d.widely, ...d.recent, d.mostUsed, d.mostRecent].filter(Boolean) as {
    name: string; license: string | null; published: { iso: string; text: string } | null; authors: string[]; tags: string[]; logins: string[];
  }[];
};
const card = async (id: string, name: string) => {
  const found = (await exploreCards(id)).filter((c) => c.name === name);
  assert.equal(found.length > 0, true, `${name} is a card of ${id}`);
  return found[0]!;
};

// Every card of every topic is compared with an oracle from the index FILES (the parsed manifests of ALIRE_INDEX_DIR and the
// first-add dates of its git history), never with literal crate values: the cards are whatever the index holds today. Whether a
// topic must have cards is decided by the files too (a crate carrying the topic tag with a dated latest release), so a lost card
// list fails instead of making the loop vacuous.
const files = rawCrates(real().manifests);
const fileOf = new Map(files.map((r) => [r.name, r] as const));
const adds = readHistory(cloneDir, readIndexGit(cloneDir).shallow).adds;
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : typeof v === 'string' ? [v] : []);
/** Tags in manifest order, trimmed, case-folded, de-duplicated, empty ones dropped (the documented normalisation). */
const orderedTags = (v: unknown) => [...new Set(list(v).map((t) => t.trim().toLowerCase()).filter((t) => t !== ''))];
const licenceOf = (v: unknown) => (typeof v === 'string' && v !== '' ? v : Array.isArray(v) && v.length > 0 ? v.join(', ') : null);
const publishedOf = (name: string, version: string | undefined) => {
  const iso = version ? adds.get(`${name}@${version}`) : undefined;
  return iso ? { iso, text: iso.slice(0, 10) } : null;
};

for (const topic of EXPLORE_TOPICS) {
  test(`Explore cards of ${topic.id}: licence, published, authors, tags and logins are those of the index files, for every card`, async () => {
    const cards = await exploreCards(topic.id);
    const expectCards = files.some((r) => r.tags.includes(topic.tag) && publishedOf(r.name, r.versions[0]) !== null);
    if (expectCards) assert.ok(cards.length > 0, `${topic.id}: the files hold a dated crate tagged #${topic.tag}, so the topic has cards`);
    for (const c of cards) {
      const f = fileOf.get(c.name);
      assert.ok(f, `${c.name}: a crate of the index files`);
      assert.ok(f!.tags.includes(topic.tag), `${c.name}: carries #${topic.tag} in its latest manifest`);
      assert.equal(c.license, licenceOf(f!.data.licenses), `${c.name}: licence`);
      assert.deepEqual(c.published, publishedOf(c.name, f!.versions[0]), `${c.name}: published = first-add date of the latest release`);
      assert.deepEqual(c.authors, list(f!.data.authors).map((a) => parseMaintainer(a, () => {}).name).filter((n): n is string => !!n), `${c.name}: authors, in order`);
      assert.deepEqual(c.tags, orderedTags(f!.data.tags), `${c.name}: tags, the topic tag included`);
      assert.deepEqual(c.logins, f!.logins, `${c.name}: logins`);
    }
  });
}
