// Extended search grammar (-#tag, depends:, target:, is:, state:, sort:), prebuilt index and facets, asserted on the
// REAL index, without depending on its exact contents (the cron build runs these after syncing the live index):
// result sets are compared with an oracle computed straight from the data-model records (not through derive.ts),
// plus structural invariants. Literal values appear only on synthetic docs. Observed counts: docs/data-model.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SEARCH_OPTIONS,
  SORT_KEYS,
  allDocs,
  createIndex,
  effectiveSort,
  filterDocs,
  loadIndex,
  parseQuery,
  parseQueryFull,
  readQueryParam,
  readSortParam,
  search,
  withoutSortQualifier,
  writeQueryParam,
  type CrateDoc,
} from '../../src/lib/search/grammar.ts';
import { computeFacets, facetTerm, hasTerm, toggleTerm } from '../../src/lib/search/facets.ts';
import { deriveSearchDoc } from '../../src/lib/search/derive.ts';
import { buildOutputs } from '../../scripts/lib/emit.mts';
import { readIndexGit } from '../../scripts/lib/git.mts';
import { readHistory } from '../../scripts/lib/history.mts';
import { checkLiveTags, rawCrates } from '../support/live-index.mts';
import { cloneDir, real, root } from './helpers.mts';

const read = (f: string) => readFileSync(resolve(root, 'public/api/v1', f), 'utf8');
const indexText = read('search-minisearch.json');
const ms = loadIndex(indexText);
const docs = allDocs(ms);
const names = (q: string, sort?: Parameters<typeof search>[3]) => search(ms, docs, q, sort).map((d) => d.name);
const sorted = (q: string) => names(q).sort();
const crates = real().crates;
const oracle = (pred: (c: (typeof crates)[number]) => boolean) => crates.filter(pred).map((c) => c.name).sort();
const hasDep = (c: (typeof crates)[number], n: string) => c.dependencies.some((d) => d.name === n);
const hasTag = (c: (typeof crates)[number], t: string) => c.tags.map((x) => x.toLowerCase()).includes(t);

// Synthetic docs: copies of a real doc (so every extended attribute has the emitted shape) with their own name and tags.
const syn = (name: string, tags: string[]): CrateDoc => ({ ...docs[0]!, id: name, name, description: name, tags, logins: [] } as CrateDoc);
const synSet = [syn('both', ['spark', 'embedded']), syn('spark_only', ['spark']), syn('emb_only', ['embedded']), syn('other', ['other'])];
const synMs = createIndex(synSet);
const synNames = (q: string) => search(synMs, synSet, q).map((d) => d.name).sort();
// Independent view of the index FILES (tests/support/live-index.mts). Live eligibility (is there a tag pair to query?) comes
// from it, never from the docs under test; checkLiveTags also FAILS when the docs lost tags the files carry.
const files = rawCrates(real().manifests);
/** A common tag pair sharing a crate, from the index files (undefined only when the FILES have none), after the docs-vs-files check. */
const liveTagPair = (): [string, string] | undefined => checkLiveTags(docs, (q) => names(q), files).pair;

test('prebuilt index holds every live crate, with the extended attributes', () => {
  assert.equal(docs.length, crates.length);
  assert.deepEqual(docs.map((d) => d.name), crates.map((c) => c.name).sort());
  assert.deepEqual(docs.map((d) => d.name), files.map((r) => r.name), 'docs = crates of the index files');
  for (const d of docs) assert.deepEqual(Object.keys(d).sort(), ['depends', 'description', 'flags', 'id', 'logins', 'name', 'os', 'state', 'tags', 'targets', 'updated', 'used', 'version'], d.name);
});

// Lot F1-3: `used` = direct dependents of the latest release, recomputed here from the records (not through dependents.mts),
// exact for EVERY document (no count of the live index is assumed: an index where nothing depends on anything gives all 0).
const directOf = (n: string) => crates.filter((c) => c.name !== n && c.dependencies.some((d) => d.name === n)).length;
test('F1-3 every document carries `used`, its number of direct dependents (oracle from the records)', () => {
  for (const d of docs) assert.equal(d.used, directOf(d.name), d.name);
});

// ---- S2: loadJSON == freshly built index ----
test('loadJSON index is byte-identical to a fresh build from the same docs', () => {
  const fresh = createIndex(docs);
  assert.equal(JSON.stringify(fresh) + '\n', indexText);
});

test('loadJSON results (order, scores, matches) equal a fresh index for 25 queries', () => {
  const fresh = createIndex(docs);
  const qs = ['hal', 'hall', 'gnat', 'json', 'json parser', 'spark', 'a', 'zzzz', 'ada 2022', 'stm32', 'gpio i2c', 'unicode', 'xml', 'sql',
    '#spark #embedded', '-#embedded', 'depends:hal', 'target:arm', 'is:library', 'state:prerelease', 'json is:library', 'hal sort:name-desc',
    '@fabien-chouteau', 'sort:new', ''];
  assert.equal(qs.length, 25);
  for (const q of qs) {
    assert.deepEqual(search(ms, docs, q), search(fresh, docs, q), q);
    const p = parseQueryFull(q);
    if (p.text) assert.deepEqual(ms.search(p.text, SEARCH_OPTIONS).map((h) => [h.id, h.score.toFixed(9)]).sort(), fresh.search(p.text, SEARCH_OPTIONS).map((h) => [h.id, h.score.toFixed(9)]).sort(), q);
  }
});

test('emit: buildOutputs serialises exactly createIndex(derived docs) and the facets file', () => {
  const git = { commit: 'c'.repeat(40), committed_at: '2026-01-01T00:00:00Z', branch: 'stable-1.4.0' };
  const o = buildOutputs(crates, git);
  const derived = crates.map((c) => ({ ...deriveSearchDoc(c), used: directOf(c.name) }));
  assert.equal(o.api.get('search-minisearch.json'), JSON.stringify(createIndex(derived)) + '\n');
  const f = JSON.parse(o.api.get('facets.json')!);
  assert.deepEqual(Object.keys(f), ['schema_version', 'total', 'tags', 'is', 'target', 'state', 'os']);
  assert.equal(f.total, crates.length);
  assert.equal(o.api.get('search-minisearch.json'), buildOutputs(crates, git).api.get('search-minisearch.json'), 'deterministic');
  // tombstones never enter the index
  assert.ok(!o.api.get('search-minisearch.json')!.includes('gnat_arm_elf_tombstone'));
});

// ---- S1: each qualifier, exact sets ----
test('-#tag excludes: complement of #tag, exact', () => {
  assert.deepEqual(sorted('-#embedded'), oracle((c) => !hasTag(c, 'embedded')));
  const inc = names('#embedded');
  const exc = names('-#embedded');
  assert.equal(inc.length + exc.length, docs.length);
  assert.equal(new Set([...inc, ...exc]).size, docs.length, '#x and -#x are disjoint and cover everything');
  assert.deepEqual(sorted('-#EMBEDDED'), sorted('-#embedded'));
  assert.equal(names('#spark -#embedded').length + names('#spark #embedded').length, names('#spark').length);
  assert.deepEqual(sorted('#spark -#embedded'), oracle((c) => hasTag(c, 'spark') && !hasTag(c, 'embedded')));
  assert.equal(names('#spark -#spark').length, 0);
});

test('#spark #embedded equals the home-page stat (same predicate as src/pages/index.astro)', () => {
  assert.deepEqual(sorted('#spark #embedded'), oracle((c) => hasTag(c, 'spark') && hasTag(c, 'embedded')));
});

test('depends: direct dependency of the latest release', () => {
  assert.deepEqual(sorted('depends:hal'), oracle((c) => hasDep(c, 'hal')));
  assert.deepEqual(sorted('DEPENDS:HAL'), sorted('depends:hal'));
  assert.deepEqual(sorted('depends:gnat_arm_elf'), oracle((c) => hasDep(c, 'gnat_arm_elf')));
  assert.deepEqual(sorted('depends:hal depends:gnat'), oracle((c) => hasDep(c, 'hal') && hasDep(c, 'gnat')));
  assert.equal(names('depends:no_such_crate').length, 0);
});

test('target: tag-named targets plus gnat_<arch>_elf dependencies', () => {
  const t = (arch: string, tag: string = arch) => oracle((c) => hasTag(c, tag) || hasDep(c, `gnat_${arch}_elf`));
  assert.deepEqual(sorted('target:arm'), t('arm'));
  assert.deepEqual(sorted('target:avr'), t('avr'));
  assert.deepEqual(sorted('target:aarch64'), t('aarch64'));
  assert.deepEqual(sorted('target:riscv'), oracle((c) => hasTag(c, 'riscv')));
  for (const v of ['nostd', 'linux', 'windows', 'macos', 'freebsd']) {
    assert.deepEqual(sorted(`target:${v}`), oracle((c) => hasTag(c, v)), v);
  }
  assert.deepEqual(sorted('target:arm target:nostd'), oracle((c) => (hasTag(c, 'arm') || hasDep(c, 'gnat_arm_elf')) && hasTag(c, 'nostd'))); // several = all of them
  assert.equal(names('target:sparc').length, 0);
});

test('is: flags', () => {
  const lib = (c: (typeof crates)[number]) => c.variant === 'source' && c.executables.length === 0;
  const cases: [string, (c: (typeof crates)[number]) => boolean][] = [
    ['spark', (c) => hasTag(c, 'spark')],
    ['embedded', (c) => hasTag(c, 'embedded')],
    ['library', lib],
    ['executable', (c) => c.executables.length > 0],
    ['binary', (c) => c.versions[0]?.origin?.binary === true],
    ['external', (c) => c.external],
    ['system', (c) => c.variant === 'system'],
    ['toolchain', (c) => c.variant === 'toolchain'],
  ];
  for (const [f, pred] of cases) {
    assert.deepEqual(sorted(`is:${f}`), oracle(pred), f);
  }
  assert.deepEqual(sorted('is:spark-declared'), sorted('is:spark'), 'alias');
  assert.deepEqual(sorted('is:spark is:embedded'), sorted('#spark #embedded')); // several = all of them
});

test('state: stable / prerelease / unreleased / active', () => {
  assert.deepEqual(sorted('state:stable'), oracle((c) => c.versions.length > 0 && !c.versions[0]!.prerelease));
  assert.deepEqual(sorted('state:prerelease'), oracle((c) => c.versions.length > 0 && c.versions[0]!.prerelease));
  assert.deepEqual(sorted('state:unreleased'), oracle((c) => c.versions.length === 0));
  assert.deepEqual(sorted('state:active'), oracle((c) => c.versions.length > 0));
  assert.equal(names('state:stable').length + names('state:prerelease').length + names('state:unreleased').length, docs.length);
  assert.deepEqual(sorted('state:stable state:prerelease'), sorted('state:active')); // several = any of them
});

test('state: removed crates are not in the index, so state:removed is free text (finds nothing)', () => {
  assert.deepEqual(parseQueryFull('state:removed').states, []);
  assert.equal(parseQueryFull('state:removed').text, 'state:removed');
  assert.equal(names('state:removed').length, 0);
});

test('sort: name / name-desc / new / relevance, query beats the argument', () => {
  const a = names('#spark sort:name');
  assert.deepEqual(a, [...a].sort());
  assert.deepEqual(names('#spark sort:name-desc'), [...a].reverse());
  assert.deepEqual(names('#spark sort:name', 'name-desc'), a, 'sort: in the query wins');
  const byNew = search(ms, docs, 'sort:new');
  assert.equal(byNew.length, docs.length);
  const dated = byNew.filter((d) => d.updated);
  // which docs are dated is not assumed: it is exactly the crates whose latest release has a first-add commit in the clone's
  // git history (read straight from git, independently of the emitted docs); an all-undated index makes this check []=[]
  const adds = readHistory(cloneDir, readIndexGit(cloneDir).shallow).adds;
  assert.deepEqual(Object.fromEntries(docs.map((d) => [d.name, d.updated])), Object.fromEntries(files.map((r) => [r.name, r.versions[0] ? adds.get(`${r.name}@${r.versions[0]}`) ?? null : null])), 'doc.updated = first-add date of the latest release');
  assert.equal(byNew.slice(0, dated.length).every((d) => d.updated), true);
  for (let i = 1; i < dated.length; i++) assert.ok(dated[i - 1]!.updated! >= dated[i]!.updated!, 'newest first');
  assert.ok(byNew.slice(dated.length).every((d) => d.updated === null), 'undated crates last');
  assert.deepEqual(names('#spark', 'updated'), search(ms, docs, '#spark sort:updated').map((d) => d.name));
  // relevance with text keeps MiniSearch order; sort:relevance without text is A-Z
  assert.deepEqual(names('gnat sort:relevance'), names('gnat'));
  assert.deepEqual(names('sort:relevance'), docs.map((d) => d.name));
  // text + sort:name re-orders the same set
  assert.deepEqual(names('gnat sort:name'), [...names('gnat')].sort());
});

test('sort:new on synthetic docs: dated newest first, then the undated ones', () => {
  const set = [{ ...syn('old', []), updated: '2020-01-01T00:00:00Z' }, { ...syn('undated_b', []), updated: null }, { ...syn('new', []), updated: '2026-01-01T00:00:00Z' }, { ...syn('undated_a', []), updated: null }] as CrateDoc[];
  const got = search(createIndex(set), set, 'sort:new').map((d) => d.name);
  assert.deepEqual(got.slice(0, 2), ['new', 'old']);
  assert.deepEqual(got.slice(2).sort(), ['undated_a', 'undated_b']);
});

test('invalid sort value degrades to free text; last valid sort: wins', () => {
  const p = parseQueryFull('hal sort:popular');
  assert.equal(p.sort, undefined);
  assert.equal(p.text, 'hal sort:popular');
  assert.equal(names('sort:popular').length, 0);
  assert.equal(parseQueryFull('sort:name sort:new').sort, 'updated');
  assert.equal(parseQueryFull('sort:name sort:bogus').sort, 'name-asc');
  assert.equal(readSortParam('?sort=updated'), 'updated');
  assert.equal(readSortParam('?sort=popular'), undefined);
  assert.ok(SORT_KEYS.includes('updated'));
});

// ---- degradation, never a throw ----
test('unknown qualifiers, empty values and bad flags degrade to free text', () => {
  for (const [q, text] of [
    ['foo:bar', 'foo:bar'],
    ['depends:', 'depends:'],
    ['target:', 'target:'],
    ['is:bogus', 'is:bogus'],
    ['is:', 'is:'],
    ['state:', 'state:'],
    ['-#', '-#'],
    ['-', '-'],
    [':x', ':x'],
    ['depends*:hal', 'depends*:hal'],
    ['platform:windows', 'platform:windows'],
    ['hal is:bogus', 'hal is:bogus'],
  ] as const) {
    const p = parseQueryFull(q);
    assert.equal(p.text, text, q);
    assert.deepEqual([p.notTags, p.depends, p.targets, p.is, p.states, p.sort], [[], [], [], [], [], undefined], q);
    assert.doesNotThrow(() => search(ms, docs, q), q);
  }
  assert.equal(names('is:bogus').length, 0);
  assert.equal(names('hal is:bogus').length, 0, 'free text is ANDed, not ignored');
});

test('legacy parseQuery shape is unchanged; extended terms are consumed, not left in text', () => {
  assert.deepEqual(parseQuery('foo #Spark @Bob bar #'), { text: 'foo bar', tags: ['spark'], logins: ['bob'] });
  assert.deepEqual(parseQuery('-#x depends:hal is:spark json'), { text: 'json', tags: ['spark'], logins: [] }, 'is:spark is the tag #spark');
  assert.deepEqual(parseQueryFull('-#X depends:HAL target:ARM is:Spark-Declared state:Active sort:NEW json'), {
    text: 'json', tags: ['spark'], logins: [], notTags: ['x'], depends: ['hal'], targets: ['arm'], os: [], is: [], states: ['stable', 'prerelease'], sort: 'updated',
  });
});

test('filterDocs: legacy two-field filter still valid, missing attributes mean none', () => {
  const bare: CrateDoc[] = [{ name: 'a', description: '', tags: ['x'], logins: [], version: '1' }];
  assert.equal(filterDocs(bare, { tags: [], logins: [] }).length, 1);
  assert.equal(filterDocs(bare, { tags: [], logins: [], depends: ['hal'] }).length, 0);
  assert.equal(filterDocs(bare, { tags: [], logins: [], is: ['embedded'] }).length, 0);
  assert.equal(filterDocs(bare, { tags: [], logins: [], states: ['stable'] }).length, 0);
});

// ---- combinations ----
test('combinations narrow monotonically and match the oracle', () => {
  assert.deepEqual(sorted('@fabien-chouteau depends:hal'), oracle((c) => hasDep(c, 'hal') && c.maintainers_logins.some((l) => l.toLowerCase().includes('fabien-chouteau'))));
  assert.deepEqual(sorted('target:arm -#nostd'), oracle((c) => (hasTag(c, 'arm') || hasDep(c, 'gnat_arm_elf')) && !hasTag(c, 'nostd')));
  assert.ok(names('json is:library').every((n) => names('is:library').includes(n) && names('json').includes(n)));
  assert.deepEqual(names('depends:hal #spark').sort(), oracle((c) => hasDep(c, 'hal') && hasTag(c, 'spark')));
  assert.equal(names('#spark @fabien-chouteau @godunko is:library state:stable depends:gnat sort:new -#embedded').every((n) => n.length > 0), true);
  assert.deepEqual(names('depends:hal is:spark sort:name'), oracle((c) => hasDep(c, 'hal') && hasTag(c, 'spark')));
});

test('empty result: exact empty array, no throw', () => {
  assert.deepEqual(names('#spark -#spark'), []);
  assert.deepEqual(names('depends:no_such_crate is:spark'), []);
  assert.deepEqual(names('zzzzzzzzzz'), []);
});

test('sort select vs query: effectiveSort and withoutSortQualifier', () => {
  assert.equal(effectiveSort('#spark sort:new', 'name-desc'), 'updated');
  assert.equal(effectiveSort('hal sort:relevance', 'name-desc'), 'relevance');
  assert.equal(effectiveSort('sort:relevance', 'relevance'), 'name-asc');
  assert.equal(effectiveSort('hal', 'updated'), 'updated');
  assert.equal(withoutSortQualifier('hal sort:new #spark SORT:name'), 'hal #spark');
  assert.equal(withoutSortQualifier('hal sort:bogus'), 'hal sort:bogus', 'an invalid sort: is text, kept');
});

test('URL round trip of every qualifier', () => {
  const q = '-#embedded depends:hal target:arm is:spark state:active sort:new @bob json';
  const w = writeQueryParam('', q);
  assert.equal(w, '?q=-%23embedded+depends%3Ahal+target%3Aarm+is%3Aspark+state%3Aactive+sort%3Anew+%40bob+json');
  assert.equal(new URLSearchParams(w).get('q'), q);
});

// ---- S3: facets ----
test('facets over all docs equal the emitted facets.json and an oracle', () => {
  const f = computeFacets(docs);
  const file = JSON.parse(read('facets.json'));
  assert.deepEqual({ tags: f.tags, is: f.is, target: f.target, state: f.state }, { tags: file.tags, is: file.is, target: file.target, state: file.state });
  assert.equal(file.total, docs.length);
  // a value no crate has is absent from the facet list: its count is 0
  const count = (arr: { value: string; count: number }[], v: string) => arr.find((x) => x.value === v)?.count ?? 0;
  assert.equal(count(f.is, 'library'), oracle((c) => c.variant === 'source' && c.executables.length === 0).length);
  assert.equal(count(f.target, 'arm'), oracle((c) => hasTag(c, 'arm') || hasDep(c, 'gnat_arm_elf')).length);
  assert.equal(count(f.state, 'unreleased'), oracle((c) => c.versions.length === 0).length);
  for (const t of f.tags) assert.equal(t.count, oracle((c) => hasTag(c, t.value)).length, t.value);
  // the tag facet list itself is checked against the index FILES (an emptied list would satisfy the loop above vacuously)
  const fileCount = new Map<string, number>();
  for (const r of files) for (const t of r.tags) fileCount.set(t, (fileCount.get(t) ?? 0) + 1);
  assert.deepEqual(Object.fromEntries(f.tags.map((x) => [x.value, x.count])), Object.fromEntries([...fileCount].sort()), 'tag facets = tag counts of the latest manifests');
  assert.ok(f.tags.every((x, i, a) => i === 0 || a[i - 1]!.count >= x.count), 'most frequent first');
});

// Facets over a result set: exact counts on synthetic docs; on the live index, the same relation for a tag pair chosen at
// test time (skipped only when no two common live tags share a crate; the synthetic case keeps the coverage).
const facetsFollow = (r: CrateDoc[], a: string, b: string, where: string) => {
  const n = r.length;
  assert.ok(n > 0, where);
  const f = computeFacets(r);
  assert.equal(f.tags.find((x) => x.value === a)?.count, n, `${where}: ${a}`);
  assert.equal(f.tags.find((x) => x.value === b)?.count, n, `${where}: ${b}`);
  assert.ok(f.tags.every((x) => x.count <= n), where);
  assert.equal(f.state.reduce((m, x) => m + x.count, 0), n, where);
};
test('facets follow the query: counts are over the current result set', (t) => {
  const r = search(synMs, synSet, '#spark #embedded');
  assert.deepEqual(r.map((d) => d.name), ['both']);
  facetsFollow(r, 'spark', 'embedded', 'synthetic');
  assert.deepEqual(computeFacets(synSet).tags.map((x) => [x.value, x.count]).sort(), [['embedded', 2], ['other', 1], ['spark', 2]]);
  // spark is a tag facet only, whatever the docs
  assert.equal(computeFacets(synSet).is.find((x) => x.value === 'spark'), undefined, 'spark is a tag facet only');
  assert.equal(computeFacets(docs).is.find((x) => x.value === 'spark'), undefined, 'spark is a tag facet only (live)');
  assert.deepEqual(computeFacets([]), { tags: [], is: [], target: [], state: [], os: [] });
  const pair = liveTagPair();
  // decided by the index FILES (after checking the docs carry their tags), never by the docs under test
  if (!pair) { t.diagnostic('live: in the index files no two common tags share a crate; synthetic case only'); return; }
  facetsFollow(search(ms, docs, `#${pair[0]} #${pair[1]}`), pair[0], pair[1], `live #${pair[0]} #${pair[1]}`);
});

test('clicking a facet = editing the query (grammar is the source of truth)', () => {
  assert.equal(facetTerm('tags', 'spark'), '#spark');
  assert.equal(facetTerm('is', 'library'), 'is:library');
  assert.equal(facetTerm('target', 'arm'), 'target:arm');
  assert.equal(facetTerm('state', 'stable'), 'state:stable');
  assert.equal(toggleTerm('', '#spark'), '#spark');
  assert.equal(toggleTerm('json', '#spark'), 'json #spark');
  assert.equal(toggleTerm('json #spark', '#spark'), 'json');
  assert.equal(toggleTerm('#SPARK json', '#spark'), 'json');
  assert.equal(toggleTerm('#spark', '#spark'), '');
  assert.equal(hasTerm('a  #spark', '#spark'), true);
  assert.equal(hasTerm('a #sparkle', '#spark'), false);
  // the edited query yields exactly the facet's count: synthetic (exact, and strictly narrower), then a live tag pair
  const sf = computeFacets(search(synMs, synSet, '#embedded')).tags.find((x) => x.value === 'spark')!;
  assert.equal(sf.count, 1);
  assert.deepEqual(synNames(toggleTerm('#embedded', facetTerm('tags', 'spark'))), ['both']);
  assert.ok(sf.count < synNames('#embedded').length);
  const pair = liveTagPair(); // from the index files (see liveTagPair); undefined only when the files have no such pair
  if (pair) {
    const [a, b] = pair;
    const f = computeFacets(search(ms, docs, `#${a}`)).tags.find((x) => x.value === b)!;
    assert.equal(names(toggleTerm(`#${a}`, facetTerm('tags', b))).length, f.count, `${a} ${b}`);
    assert.ok(f.count <= names(`#${a}`).length);
  }
});

// ---- inherited Object.prototype members must never be vocabulary ----
test('constructor / __proto__ / toString / hasOwnProperty / valueOf degrade to free text for every qualifier', () => {
  for (const name of ['is', 'state', 'sort']) {
    for (const v of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) {
      const q = `${name}:${v}`;
      let p!: ReturnType<typeof parseQueryFull>;
      assert.doesNotThrow(() => { p = parseQueryFull(q); }, q);
      assert.deepEqual(p, { text: q, tags: [], logins: [], notTags: [], depends: [], targets: [], os: [], is: [], states: [] }, q);
      assert.equal(Object.hasOwn(p, 'sort'), false, q);
      assert.deepEqual(names(q), [], q); // free text matching nothing, no throw, no filter applied
    }
  }
  // depends:/target: take any value; the inherited names are plain strings there
  for (const v of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) {
    assert.deepEqual(parseQueryFull(`depends:${v}`).depends, [v.toLowerCase()]);
    assert.deepEqual(parseQueryFull(`target:${v}`).targets, [v.toLowerCase()]);
    assert.deepEqual(names(`depends:${v}`), []);
    assert.deepEqual(names(`target:${v}`), []);
  }
  // legitimate values next to them still work
  assert.deepEqual(parseQueryFull('state:constructor state:active sort:valueOf sort:new').states, ['stable', 'prerelease']);
  assert.equal(parseQueryFull('sort:__proto__ sort:new').sort, 'updated');
});

test('the same values arriving from a URL (?q= / ?sort=) do not throw or select anything', () => {
  for (const v of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) {
    assert.equal(readSortParam(`?sort=${v}`), undefined, v);
    for (const name of ['is', 'state', 'sort']) {
      const q = readQueryParam(`?q=${name}%3A${v}`);
      assert.equal(q, `${name}:${v}`);
      assert.equal(parseQueryFull(q).text, q);
      assert.doesNotThrow(() => search(ms, docs, q, readSortParam(`?sort=${v}`)));
      assert.equal(effectiveSort(q, 'relevance'), 'relevance');
    }
  }
});
