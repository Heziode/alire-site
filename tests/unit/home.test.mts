// T5-show: home facts, curated collections, the `os:` facet and tag normalization (dette/008).
// Literal values only on synthetic fixtures; live-index tests (the cron build runs them after syncing) use invariants and
// oracles recomputed from the manifests or from the published JSON, never a count or a crate name (D-J14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { availableOs, OS_UNIVERSE } from '../../scripts/lib/variants.mts';
import { COLLECTION_CRATE_LIMIT, homeFacts, parseCollections, RECENT_LIMIT } from '../../scripts/lib/home.mts';
import { normalizeTags } from '../../scripts/lib/model.mts';
import { parseManifest } from '../../scripts/lib/manifest.mts';
import { buildCrates, applyReleaseDates } from '../../scripts/lib/model.mts';
import { deriveSearchDoc } from '../../src/lib/search/derive.ts';
import { computeFacets, facetLabel, facetTerm } from '../../src/lib/search/facets.ts';
import { createIndex, filterDocs, parseQueryFull, search, type CrateDoc } from '../../src/lib/search/grammar.ts';
import { tagSlug } from '../../src/lib/tags.ts';
import { real, root } from './helpers.mts';

// ---- availableOs (synthetic expressions) ----
test('availableOs: explicit list, alternation, case-insensitive names, sorted', () => {
  assert.deepEqual(availableOs({ 'case(os)': { 'linux|MacOS': true, windows: false, '...': false } }), ['linux', 'macos']);
  assert.deepEqual(availableOs({ 'case(os)': { windows: true, linux: true, '...': false } }), ['linux', 'windows']);
});

test('availableOs: "..." = true expands over OS_UNIVERSE minus the OSes the table names', () => {
  assert.deepEqual(availableOs({ 'case(os)': { windows: false, '...': true } }), OS_UNIVERSE.filter((o) => o !== 'windows'));
  assert.deepEqual(availableOs({ 'case(os)': { '...': true } }), [...OS_UNIVERSE]);
  // an OS named true outside the universe is reported; an OS named in the table is never added by the expansion
  assert.deepEqual(availableOs({ 'case(os)': { openbsd: true, linux: false, '...': true } }), ['freebsd', 'macos', 'openbsd', 'windows']);
});

test('availableOs: no table entry for an OS and no "..." means unknown, not available', () => {
  assert.deepEqual(availableOs({ 'case(os)': { windows: false } }), []);
  assert.deepEqual(availableOs({ 'case(os)': { linux: true } }), ['linux']);
});

test('availableOs: complex or non-OS expressions are "any / unknown" (empty), never guessed', () => {
  for (const v of [undefined, null, true, false, 'linux', ['linux'], 7, {}, { 'case(distribution)': { debian: true, '...': false } },
    { 'case(os)': { windows: false }, 'case(distribution)': { arch: false } }, { 'case(os)': 'linux' }, { 'case(os)': ['linux'] }]) {
    assert.deepEqual(availableOs(v), [], JSON.stringify(v));
  }
});

test('availableOs: a nested expression is not interpreted (unknown) and not overwritten by the expansion; os-unknown and odd names are dropped', () => {
  assert.deepEqual(availableOs({ 'case(os)': { linux: { 'case(host-arch)': { 'x86-64': true, '...': false } }, '...': true } }), ['freebsd', 'macos', 'windows']);
  assert.deepEqual(availableOs({ 'case(os)': { linux: { 'case(host-arch)': { '...': true } }, '...': false } }), []);
  assert.deepEqual(availableOs({ 'case(os)': { 'os-unknown': true, 'a b': true, '../x': true, linux: true, '...': false } }), ['linux']);
  assert.deepEqual(availableOs({ 'case(os)': { linux: 'yes', '...': 'true' } }), []);
});

// ---- the os: qualifier, facet and doc ----
const src = (name: string, over: Record<string, unknown> = {}) => ({
  name, version: '1.0.0', description: `${name} crate`, tags: [] as string[], maintainers_logins: [], dependencies: [],
  variant: 'source' as const, executables: [], external: false, versions: [{ prerelease: false, added_on: null, origin: null }], ...over,
});

test('os: parses like target:, lowercases, degrades nothing; the doc carries sorted lowercase os', () => {
  assert.deepEqual(parseQueryFull('os:Linux os:macos foo').os, ['linux', 'macos']);
  assert.equal(parseQueryFull('os:linux foo').text, 'foo');
  assert.equal(parseQueryFull('os:').text, 'os:', 'empty value stays free text');
  assert.deepEqual(parseQueryFull('is:spark-declared').tags, ['spark'], 'legacy is:spark-declared is the tag #spark');
  assert.deepEqual(parseQueryFull('is:spark-declared').is, [], 'and no longer a flag');
  assert.deepEqual(deriveSearchDoc(src('a', { os_available: ['Windows', 'linux', 'linux'] })).os, ['linux', 'windows']);
  assert.deepEqual(deriveSearchDoc(src('a')).os, [], 'no declaration = no os');
});

test('os: filters on declared availability only; several os: terms must all match; facet counts and term', () => {
  const ds = [
    deriveSearchDoc(src('both', { os_available: ['linux', 'windows'] })),
    deriveSearchDoc(src('lin', { os_available: ['linux'] })),
    deriveSearchDoc(src('undeclared')),
  ];
  const names = (q: string) => filterDocs(ds, parseQueryFull(q)).map((d) => d.name);
  assert.deepEqual(names('os:linux'), ['both', 'lin']);
  assert.deepEqual(names('os:linux os:windows'), ['both']);
  assert.deepEqual(names('os:macos'), []);
  assert.deepEqual(computeFacets(ds).os, [{ value: 'linux', count: 2 }, { value: 'windows', count: 1 }]);
  assert.equal(facetTerm('os', 'linux'), 'os:linux');
  const ms = createIndex(ds);
  assert.deepEqual(search(ms, ds, 'os:windows').map((d) => d.name), ['both']);
  assert.deepEqual(filterDocs([{ name: 'bare', description: '', tags: [], logins: [], version: '1' } as CrateDoc], { tags: [], logins: [], os: ['linux'] }), [], 'a doc without os has none');
});

test('legacy is:spark-declared is #spark; is:embedded is a flag: counts and the visible wording on synthetic docs', () => {
  const ds = [
    deriveSearchDoc(src('s', { tags: ['spark'] })),
    deriveSearchDoc(src('e', { tags: ['Embedded'] })),
    deriveSearchDoc(src('se', { tags: ['spark', 'embedded'] })),
    deriveSearchDoc(src('none')),
  ];
  const is = Object.fromEntries(computeFacets(ds).is.map((f) => [f.value, f.count]));
  assert.equal(computeFacets(ds).tags.find((f) => f.value === 'spark')?.count, 2, 'SPARK is counted as the tag');
  assert.equal(is.embedded, 2);
  assert.deepEqual(filterDocs(ds, parseQueryFull('is:spark-declared')).map((d) => d.name), ['s', 'se']);
  assert.deepEqual(filterDocs(ds, parseQueryFull('is:spark-declared is:embedded')).map((d) => d.name), ['se']);
  assert.equal(is.spark, undefined, 'spark is not a flag any more');
  assert.equal(facetLabel('is', 'embedded'), 'embedded');
  assert.equal(facetLabel('tags', 'spark'), '#spark');
  assert.equal(facetLabel('os', 'linux'), 'linux');
});

// ---- tags: normalized once (dette/008) ----
test('normalizeTags: trim + lowercase, empties dropped, duplicates merged (first occurrence order)', () => {
  assert.deepEqual(normalizeTags(['A B', 'a b', ' spark ', 'Spark', '', '  ', 'x']), ['a b', 'spark', 'x']);
  assert.deepEqual(normalizeTags(undefined), []);
  assert.deepEqual(normalizeTags('Solo '), ['solo']);
});

test('buildCrates: a crate\'s tags share one key with facets and tagSlug (case/space variants collapse)', () => {
  const [c] = buildCrates([parseManifest('m', 'z', '1.0.0', 'name="z"\nversion="1.0.0"\ntags=[" SPARK ", "spark", "A B", "a b", "Web"]\n')]);
  assert.deepEqual(c!.tags, ['spark', 'a b', 'web']);
    const d = deriveSearchDoc(c! as never);
  const facetTags = computeFacets([d]).tags.map((f) => f.value).sort();
  assert.deepEqual(facetTags, [...c!.tags].sort(), 'facet values == model tags');
  for (const t of c!.tags) assert.equal(tagSlug(t), t === 'a b' ? null : t, 'tagSlug of a normalized tag is the tag itself (or none)');
});

test('buildCrates: os_available comes from the LATEST release only', () => {
  const [c] = buildCrates([
    parseManifest('a', 'z', '2.0.0', 'name="z"\nversion="2.0.0"\n[available.\'case(os)\']\nlinux=true\n"..."=false\n'),
    parseManifest('b', 'z', '1.0.0', 'name="z"\nversion="1.0.0"\n[available.\'case(os)\']\nwindows=true\n"..."=false\n'),
  ]);
  assert.deepEqual(c!.os_available, ['linux']);
});

// ---- collections ----
const known = new Map<string, string | null>([['alpha', 'A crate'], ['beta', null], ['gamma', 'g']]);
const toml = (s: string) => parseCollections(s, known);

test('parseCollections: a valid collection keeps its crates in file order with their descriptions', () => {
  const r = toml('[[collection]]\nid="c-1"\ntitle=" Title "\ndescription=" Why. "\ncrates=["gamma","alpha","beta"]\n');
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.collections, [{ id: 'c-1', title: 'Title', description: 'Why.', crates: [{ name: 'gamma', description: 'g' }, { name: 'alpha', description: 'A crate' }, { name: 'beta', description: null }] }]);
});

test('parseCollections: an unknown crate name is a warning and only that entry is skipped (no crash)', () => {
  const r = toml('[[collection]]\nid="c"\ntitle="T"\ncrates=["alpha","nope","beta",7]\n');
  assert.deepEqual(r.collections[0]!.crates.map((c) => c.name), ['alpha', 'beta']);
  assert.equal(r.warnings.length, 2);
  assert.match(r.warnings[0]!, /collection #1 \(c\): "nope" is not a crate of the index, entry skipped/);
  assert.match(r.warnings[1]!, /: 7 is not a crate of the index, entry skipped/);
});

test('parseCollections: a duplicate crate and the per-collection limit are warned and skipped', () => {
  const r = toml('[[collection]]\nid="c"\ntitle="T"\ncrates=["alpha","alpha"]\n');
  assert.deepEqual(r.collections[0]!.crates.map((c) => c.name), ['alpha']);
  assert.match(r.warnings[0]!, /alpha listed twice, repeat skipped/);
  const many = new Map(Array.from({ length: COLLECTION_CRATE_LIMIT + 2 }, (_, i) => [`c${i}`, null] as const));
  const big = parseCollections(`[[collection]]\nid="c"\ntitle="T"\ncrates=[${[...many.keys()].map((k) => `"${k}"`).join(',')}]\n`, many);
  assert.equal(big.collections[0]!.crates.length, COLLECTION_CRATE_LIMIT);
  assert.equal(big.warnings.length, 2);
});

const ADDR = ['someone', 'mailhost.dev'].join('@'); // synthetic, built at run time (not a reserved example domain)

test('parseCollections: a collection with no valid crate left, a bad/duplicate id, a bad title or an e-mail address is dropped with a warning', () => {
  const r = toml([
    '[[collection]]\nid="empty"\ntitle="T"\ncrates=["nope"]',
    '[[collection]]\nid="Bad Id"\ntitle="T"\ncrates=["alpha"]',
    '[[collection]]\nid="ok"\ntitle="T"\ncrates=["alpha"]',
    '[[collection]]\nid="ok"\ntitle="T2"\ncrates=["beta"]',
    '[[collection]]\nid="notitle"\ncrates=["alpha"]',
    '[[collection]]\nid="longtitle"\ntitle="' + 'x'.repeat(81) + '"\ncrates=["alpha"]',
    `[[collection]]\nid="mail"\ntitle="Ask ${ADDR}"\ncrates=["alpha"]`,
    `[[collection]]\nid="mail2"\ntitle="T"\ndescription="write to ${ADDR}"\ncrates=["alpha"]`,
    '[[collection]]\nid="nocrates"\ntitle="T"',
    '[[collection]]\nid="longdesc"\ntitle="T"\ndescription="' + 'd'.repeat(281) + '"\ncrates=["alpha"]',
  ].join('\n'));
  assert.deepEqual(r.collections.map((c) => c.id), ['ok']);
  assert.equal(r.collections[0]!.title, 'T', 'the first of two same-id collections wins');
  assert.equal(r.warnings.length, 10, "9 dropped collections, one of them (empty) also names its unknown crate");
  assert.match(r.warnings.join('\n'), /no valid crate left, collection dropped/);
  assert.match(r.warnings.join('\n'), /duplicate id, skipped/);
  assert.match(r.warnings.join('\n'), /must not contain an e-mail address/);
});

test('parseCollections: malformed TOML or a wrong top-level shape never throws and shows nothing', () => {
  const bad = toml('[[collection\nid=');
  assert.deepEqual(bad.collections, []);
  assert.match(bad.warnings[0]!, /not valid TOML/);
  assert.deepEqual(toml('collection = 3\n'), { collections: [], warnings: ['"collection" must be an array of tables ([[collection]]), no collection shown'] });
  assert.deepEqual(toml(''), { collections: [], warnings: [] }, 'an empty (comments only) file is not an error');
  assert.equal(toml('collection = [1, "x"]\n').warnings.length, 2);
});

test('the shipped data/collections.toml parses against the live index: no crash; every kept crate exists', () => {
  const live = new Map(real().crates.map((c) => [c.name, c.description] as const));
  const r = parseCollections(readFileSync(resolve(root, 'data/collections.toml'), 'utf8'), live);
  for (const c of r.collections) {
    assert.ok(c.crates.length > 0);
    for (const k of c.crates) assert.ok(live.has(k.name), `${c.id}: ${k.name}`);
  }
  assert.ok(readFileSync(resolve(root, 'data/collections.toml'), 'utf8').split('\n')[0]!.startsWith('#'), 'the file starts with its header comment');
  assert.match(readFileSync(resolve(root, 'data/collections.toml'), 'utf8').split('\n').slice(0, 12).join('\n'), /EDITABLE/);
});

// ---- homeFacts (synthetic) ----
test('homeFacts: counts, dated percentage, recent order and the migration cutoff, on synthetic crates', () => {
  const ms = [
    parseManifest('a1', 'aa', '1.0.0', 'name="aa"\nversion="1.0.0"\ntags=["spark","embedded"]\n[available."case(os)"]\nlinux=true\n"..."=false\n'),
    parseManifest('a0', 'aa', '0.9.0', 'name="aa"\nversion="0.9.0"\n'),
    parseManifest('b', 'bb', '1.0.0', 'name="bb"\nversion="1.0.0"\ntags=["embedded"]\n'),
    parseManifest('c', 'cc', '1.0.0', 'name="cc"\nversion="1.0.0"\ntags=["spark"]\n'),
    parseManifest('d', 'dd', '1.0.0', 'name="dd"\nversion="1.0.0"\n'),
  ];
  const crates = buildCrates(ms);
  applyReleaseDates(crates, new Map([['aa@1.0.0', '2026-03-02T10:00:00+01:00'], ['aa@0.9.0', '2025-01-01T00:00:00Z'], ['bb@1.0.0', '2026-03-02T09:30:00Z'], ['cc@1.0.0', '2020-01-01T00:00:00Z']]));
  const h = homeFacts(crates, { commit: 'abcdef0123456789', committed_at: '2026-03-05T12:00:00+01:00' }, []);
  assert.equal(h.as_of, '2026-03-05');
  assert.equal(h.index_commit, 'abcdef0123456789');
  assert.equal(h.crates, 4);
  assert.equal(h.releases, 5);
  assert.equal(h.spark, 2);
  assert.equal(h.spark_pct, 50);
  assert.equal(h.embedded, 2);
  assert.equal(h.spark_embedded, 1);
  assert.deepEqual(h.os, [{ value: 'linux', count: 1 }]);
  // aa 09:00Z is before bb 09:30Z; cc predates the migration cutoff and dd has no date: neither is "recent"
  assert.deepEqual(h.recent, [{ name: 'bb', version: '1.0.0', date: '2026-03-02' }, { name: 'aa', version: '1.0.0', date: '2026-03-02' }]);
  assert.equal(homeFacts([], { commit: 'x', committed_at: '2026-01-01T00:00:00Z' }, []).spark_pct, 0, 'no crates: 0, not NaN');
});

test('homeFacts: percentage rounds to one decimal; recent is capped and ties are A-Z', () => {
  const ms = Array.from({ length: RECENT_LIMIT + 3 }, (_, i) => parseManifest(`m${i}`, `k${String(i).padStart(2, '0')}`, '1.0.0', `name="k${String(i).padStart(2, '0')}"\nversion="1.0.0"\n${i === 0 ? 'tags=["spark"]\n' : ''}`));
  const crates = buildCrates(ms);
  applyReleaseDates(crates, new Map(crates.map((c) => [`${c.name}@1.0.0`, '2026-06-01T00:00:00Z'])));
  const h = homeFacts(crates, { commit: 'c', committed_at: '2026-06-02T00:00:00Z' }, []);
  assert.equal(h.spark_pct, Math.round((1 / (RECENT_LIMIT + 3)) * 1000) / 10);
  assert.equal(h.recent.length, RECENT_LIMIT);
  assert.deepEqual(h.recent.map((r) => r.name), crates.slice(0, RECENT_LIMIT).map((c) => c.name));
});

// B2-3: the two most-used blocks. Counts are the socle's (most first, ties A-Z), capped at MOST_USED_LIMIT; dependents = direct only.
test('homeFacts: most_used_tags and most_used_crates (direct dependents of the latest release), most first, ties A-Z', () => {
  const ms = [
    parseManifest('lib', 'lib', '1.0.0', 'name="lib"\nversion="1.0.0"\ntags=["spark","io"]\n'),
    parseManifest('u1', 'u1', '1.0.0', 'name="u1"\nversion="1.0.0"\ntags=["io"]\n[[depends-on]]\nlib="*"\n'),
    parseManifest('u2', 'u2', '1.0.0', 'name="u2"\nversion="1.0.0"\ntags=["io"]\n[[depends-on]]\nlib="*"\n'),
    parseManifest('top', 'top', '1.0.0', 'name="top"\nversion="1.0.0"\n[[depends-on]]\nu1="*"\n'),
  ];
  const h = homeFacts(buildCrates(ms), { commit: 'c', committed_at: '2026-06-02T00:00:00Z' }, []);
  assert.deepEqual(h.most_used_tags, [{ tag: 'io', count: 3 }, { tag: 'spark', count: 1 }]);
  // lib: u1 and u2 depend on it directly; u1: top depends on it directly; top: nothing depends on it
  assert.deepEqual(h.most_used_crates, [{ name: 'lib', version: '1.0.0', dependents: 2 }, { name: 'u1', version: '1.0.0', dependents: 1 }]);
  assert.equal(homeFacts([], { commit: 'x', committed_at: '2026-01-01T00:00:00Z' }, []).most_used_crates.length, 0);
});

// ---- live index: invariants and independent oracles ----
const api = (f: string) => JSON.parse(readFileSync(resolve(root, 'public/api/v1', f), 'utf8'));

test('live: facets.json carries os (JSON side), existing fields keep their shape, counts match a recount from the manifests', () => {
  const f = api('facets.json');
  assert.deepEqual(Object.keys(f), ['schema_version', 'total', 'tags', 'is', 'target', 'state', 'os']);
  assert.equal(f.total, real().crates.length);
  // independent oracle: explicit `true` entries of a pure case(os) table of the LATEST release's manifest
  const latest = new Map(real().crates.filter((c) => c.versions.length > 0).map((c) => [c.name, c.versions[0]!.version]));
  const explicit = new Map<string, Set<string>>();
  for (const m of real().manifests) {
    if (m.external || latest.get(m.crate) !== m.version) continue;
    const a = (m.data as Record<string, any>).available;
    const set = new Set<string>();
    if (a && typeof a === 'object' && Object.keys(a).length === 1 && a['case(os)'] && typeof a['case(os)'] === 'object') {
      for (const [k, v] of Object.entries(a['case(os)'])) if (v === true) for (const n of k.split('|')) if (n.trim().toLowerCase() !== '...' && n.trim().toLowerCase() !== 'os-unknown') set.add(n.trim().toLowerCase());
    }
    explicit.set(m.crate, set);
  }
  const counts = new Map<string, number>();
  for (const c of real().crates) {
    const mine = new Set(c.os_available);
    for (const o of explicit.get(c.name) ?? []) assert.ok(mine.has(o), `${c.name}: explicit ${o} is reported`);
    for (const o of mine) {
      if (!(explicit.get(c.name) ?? new Set()).has(o)) assert.ok(OS_UNIVERSE.includes(o), `${c.name}: ${o} only comes from the "..." expansion over OS_UNIVERSE`);
      counts.set(o, (counts.get(o) ?? 0) + 1);
    }
    if (explicit.get(c.name)?.size === 0 && c.os_available.length > 0) assert.ok(c.os_available.every((o) => OS_UNIVERSE.includes(o)));
  }
  assert.deepEqual(Object.fromEntries(f.os.map((x: { value: string; count: number }) => [x.value, x.count])), Object.fromEntries(counts));
  for (const x of f.os) assert.match(x.value, /^[a-z0-9][a-z0-9-]*$/);
  assert.ok(!f.os.some((x: { value: string }) => x.value === 'os-unknown'));
});

test('live: os: search results equal the os_available recount for every value of the facet', () => {
  const f = api('facets.json');
  const ds = real().crates.map((c) => deriveSearchDoc(c));
  for (const x of f.os as { value: string; count: number }[]) {
    assert.equal(filterDocs(ds, parseQueryFull(`os:${x.value}`)).length, x.count, x.value);
    assert.deepEqual(filterDocs(ds, parseQueryFull(`os:${x.value}`)).map((d) => d.name), real().crates.filter((c) => c.os_available.includes(x.value)).map((c) => c.name));
  }
});

test('live: a crate that declares nothing OS-specific has no os (no guess): os_available non-empty implies a case(os) table', () => {
  const latest = new Map(real().crates.filter((c) => c.versions.length > 0).map((c) => [c.name, c.versions[0]!.version]));
  for (const m of real().manifests) {
    if (m.external || latest.get(m.crate) !== m.version) continue;
    const c = real().crates.find((x) => x.name === m.crate)!;
    const a = (m.data as Record<string, any>).available;
    const pure = a && typeof a === 'object' && Object.keys(a).length === 1 && 'case(os)' in a;
    if (!pure) assert.deepEqual(c.os_available, [], c.name);
  }
});

test('live: every stored tag is normalized (trim + lowercase, no duplicate): facets, tag pages and slugs share one key (dette/008)', () => {
  const f = api('facets.json');
  for (const c of real().crates) {
    assert.equal(new Set(c.tags).size, c.tags.length, `${c.name}: duplicate tag`);
    for (const t of c.tags) assert.equal(t, t.trim().toLowerCase(), `${c.name}: ${JSON.stringify(t)}`);
  }
  for (const x of f.tags as { value: string }[]) assert.equal(x.value, x.value.trim().toLowerCase());
  const keys = new Set((f.tags as { value: string }[]).map((x) => x.value));
  assert.equal(keys.size, f.tags.length, 'one facet entry per tag');
  for (const k of keys) { const s = tagSlug(k); assert.ok(s === null || s === k, `${JSON.stringify(k)}: slug is the facet value itself`); }
});

test('live: home.json percentage and counts agree with an independent recount from facets.json; every figure is dated', () => {
  const home = JSON.parse(readFileSync(resolve(root, 'src/generated/home.json'), 'utf8'));
  const gen = JSON.parse(readFileSync(resolve(root, 'src/generated/crates.json'), 'utf8')) as { name: string; versions: { version: string; added_on: string | null }[] }[];
  const f = api('facets.json');
  const flag = (v: string) => (f.is as { value: string; count: number }[]).find((x) => x.value === v)?.count ?? 0;
  const tagCount = (v: string) => (f.tags as { value: string; count: number }[]).find((x) => x.value === v)?.count ?? 0;
  assert.equal(home.crates, f.total);
  assert.equal(home.spark, tagCount('spark'));
  assert.equal(home.embedded, flag('embedded'));
  assert.ok(Math.abs(home.spark_pct - (100 * tagCount('spark')) / f.total) <= 0.05 + 1e-9);
  assert.equal(home.spark, real().crates.filter((c) => c.tags.some((t) => t.toLowerCase() === 'spark')).length);
  assert.match(home.as_of, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(api('meta.json').index_commit, home.index_commit);
  assert.ok(home.recent.length <= RECENT_LIMIT);
  const days = home.recent.map((r: { date: string }) => r.date);
  assert.deepEqual(days, [...days].sort().reverse(), 'newest first');
  const byName = new Map(gen.map((c) => [c.name, c]));
  for (const r of home.recent) {
    assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/);
    const v = byName.get(r.name)!.versions[0]!;
    assert.equal(v.version, r.version, 'the latest release');
    assert.equal(v.added_on!.slice(0, 10), r.date);
    assert.ok(r.date <= home.as_of, 'no release is dated after the index commit date');
  }
  // nothing newer was left out: when the list is full, no unlisted crate's latest release is dated after the last listed day
  if (home.recent.length === RECENT_LIMIT) {
    const shown = new Set(home.recent.map((r: { name: string }) => r.name));
    for (const c of gen) {
      const d = c.versions[0]?.added_on?.slice(0, 10);
      if (!shown.has(c.name) && d) assert.ok(d <= days.at(-1), `${c.name}: ${d}`);
    }
  }
});

test('facet terms: a typed is: alias is the facet term (pressed state and toggling), other terms are untouched', async () => {
  const { hasTerm, toggleTerm } = await import('../../src/lib/search/facets.ts');
  assert.equal(hasTerm('json is:spark-declared', '#spark'), true);
  assert.equal(hasTerm('IS:Spark-Declared', '#spark'), true);
  assert.equal(toggleTerm('json is:spark-declared', '#spark'), 'json', 'toggling removes the alias, no duplicate is added');
  assert.equal(toggleTerm('json', '#spark'), 'json #spark');
  assert.equal(hasTerm('is:sparkle', '#spark'), false);
  assert.equal(hasTerm('is:constructor', '#spark'), false, 'an inherited member is not an alias');
  assert.equal(hasTerm('os:linux', 'target:linux'), false);
});
