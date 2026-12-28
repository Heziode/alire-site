// Lot F1 (search "à la GitHub"): the serializer (state -> query), the terms of the coloured box, sort:dependents, the term suggestions,
// the maintainer facet, the build-time facets of the list page and the help as data. Exact values on synthetic data; on the real index,
// results are compared with oracles computed from the records (not through the code under test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  QUALIFIER_NAMES,
  SORT_KEYS,
  SORT_LABELS,
  SORT_QUALIFIER,
  SORT_TOKEN,
  VIEW_KEYS,
  allDocs,
  defaultSort,
  effectiveSort,
  loadIndex,
  parseQueryFull,
  queryTerms,
  readQueryParam,
  search,
  serializeQuery,
  type CrateDoc,
} from '../../src/lib/search/grammar.ts';
import { TERM_SUGGESTIONS_MAX, acceptTerm, loginVocabulary, suggestValues, termAt } from '../../src/lib/search/suggest.ts';
import { LIST_FACET_GROUPS, computeFacets, decodeFacets, encodeFacets, facetLabel, facetTerm, loginFacets, type FirstFacets } from '../../src/lib/search/facets.ts';
import { querySyntax } from '../../src/lib/search/syntax.ts';
import { real, root } from './helpers.mts';
import { rawCrates } from '../support/live-index.mts';

const ms = loadIndex(readFileSync(resolve(root, 'public/api/v1/search-minisearch.json'), 'utf8'));
const docs = allDocs(ms);
const crates = real().crates;
const names = (q: string) => search(ms, docs, q).map((d) => d.name);
const directOf = (n: string) => crates.filter((c) => c.name !== n && c.dependencies.some((d) => d.name === n)).length;
const byUsedThenName = (xs: string[]) => [...xs].sort((a, b) => directOf(b) - directOf(a) || (a < b ? -1 : a > b ? 1 : 0));

// ---- F1-1 serializer ------------------------------------------------------------------------------------------------------------------

const ROUND_TRIP = [
  '', 'hal', 'json parser', '"quoted text" #spark', '"a b" @x', '#Spark #spark #SPARK', '-#embedded -#embedded', '@Fabien @fabien',
  'IS:LIBRARY', 'state:active', 'state:active state:stable', 'sort:name sort:new', 'view:table view:cards', 'foo:bar #x', 'is:nope',
  'depends:hal target:arm os:linux is:embedded state:prerelease sort:dependents view:table', 'is:spark', 'is:spark-declared #spark',
  '#', '@', '-#', 'a  b', '  lead trail  ', 'üñí #ü', 'sort:', 'view:list', 'hal sort:relevance', 'x -#a #a',
];

test('F1-1 serializeQuery: parseQueryFull(serializeQuery(p)) deep-equals p, and the canonical form is stable', () => {
  for (const q of ROUND_TRIP) {
    const p = parseQueryFull(q);
    const s = serializeQuery(p);
    assert.deepEqual(parseQueryFull(s), p, `round trip of ${JSON.stringify(q)} via ${JSON.stringify(s)}`);
    assert.equal(serializeQuery(parseQueryFull(s)), s, `canonical form of ${JSON.stringify(q)} is a fixed point`);
  }
});

test('F1-1 serializeQuery: canonical order, one spelling per sort, aliases expanded, duplicates once, case folded, text kept', () => {
  const c = (q: string) => serializeQuery(parseQueryFull(q));
  assert.equal(c('#b hal #a sort:name-desc'), 'hal #b #a sort:name-desc');
  assert.equal(c('view:table -#x @Me depends:hal target:arm os:linux is:library state:stable sort:new json #t'), 'json #t -#x @me depends:hal target:arm os:linux is:library state:stable sort:new view:table');
  assert.equal(c('state:active'), 'state:stable state:prerelease');
  assert.equal(c('is:spark'), '#spark');
  assert.equal(c('sort:updated'), 'sort:new');
  assert.equal(c('sort:name-asc'), 'sort:name');
  assert.equal(c('#Spark #spark'), '#spark');
  assert.equal(c('"quoted text" foo:bar is:nope'), '"quoted text" foo:bar is:nope', 'free text and invalid terms are kept as typed');
  assert.equal(c('sort:name sort:dependents'), 'sort:dependents', 'the last valid sort: wins');
  assert.equal(c('view:table view:cards'), 'view:cards', 'the last valid view: wins');
  assert.equal(c('VIEW:TABLE'), 'view:table');
  assert.equal(c(''), '');
});

// Review r1, F1: a control (filter, sort, view) rewrites the query through serializeQuery; what the reader is typing must survive it,
// bare sigils and incomplete qualifiers included (only case, aliases and repeated terms are normalised).
test('F1-1 a control rewriting the query keeps every typed term: #, @, #sp, sort:, view:, -#', () => {
  for (const q of ['#', '@', '#sp', 'sort:', 'hal #', 'json @ is:', '-#', 'view:', '# @', 'x #a @']) {
    const p = parseQueryFull(q);
    p.view = 'table';
    const s = serializeQuery(p);
    for (const t of q.split(' ').filter(Boolean)) assert.ok(s.split(' ').includes(t), `${JSON.stringify(t)} of ${JSON.stringify(q)} kept in ${JSON.stringify(s)}`);
    assert.ok(s.split(' ').includes('view:table'), s);
    assert.deepEqual(parseQueryFull(s), p, `round trip of ${JSON.stringify(s)}`);
  }
  assert.equal(serializeQuery(Object.assign(parseQueryFull('#'), { view: 'table' as const })), 'view:table #', 'the sigil comes last, where typing goes on');
  assert.equal(parseQueryFull('# @').partial?.join(' '), '# @');
  assert.equal(parseQueryFull('hal').partial, undefined, 'no partial key when there is none');
  assert.deepEqual(names('#'), names(''), 'a bare sigil does not filter');
});

test('F1-1 view: parses cards and table only; another value is free text', () => {
  assert.deepEqual(VIEW_KEYS, ['cards', 'table']);
  assert.equal(parseQueryFull('view:table').view, 'table');
  assert.equal(parseQueryFull('view:cards').view, 'cards');
  assert.equal(parseQueryFull('view:list').view, undefined);
  assert.equal(parseQueryFull('view:list').text, 'view:list');
  assert.deepEqual(names('view:table'), names(''), 'the view does not filter');
});

test('F1-1 defaultSort: A-Z without text, relevance with text', () => {
  assert.equal(defaultSort(parseQueryFull('#spark')), 'name-asc');
  assert.equal(defaultSort(parseQueryFull('hal #spark')), 'relevance');
});

// ---- F1-4 terms of the box -------------------------------------------------------------------------------------------------------------

test('F1-4 queryTerms: offsets and kinds of every term, as the grammar reads them', () => {
  const q = '#spark -#embedded @fab is:library sort:dependents view:table is:nope foo:bar json #  state:';
  const t = queryTerms(q);
  for (const x of t) assert.equal(q.slice(x.start, x.end), x.text);
  assert.deepEqual(t.map((x) => [x.text, x.kind]), [
    ['#spark', 'tag'], ['-#embedded', 'not-tag'], ['@fab', 'login'], ['is:library', 'filter'], ['sort:dependents', 'order'],
    ['view:table', 'order'], ['is:nope', 'invalid'], ['foo:bar', 'invalid'], ['json', 'text'], ['#', 'partial'], ['state:', 'partial'],
  ]);
  assert.equal(t[6]!.message, '“is:nope”: is: takes binary, embedded, executable, external, library, system, toolchain, spark, spark-declared; read as free text.');
  assert.equal(t[7]!.message, '“foo:bar”: foo: is not a qualifier (depends: target: os: is: state: sort: view:); read as free text.');
  assert.deepEqual(queryTerms('state:active depends:anything target:zz os:qq').map((x) => x.kind), ['filter', 'filter', 'filter', 'filter'], 'open vocabularies are never invalid');
  assert.deepEqual(queryTerms('12:30 :x a:').map((x) => x.kind), ['text', 'text', 'invalid'], 'a word followed by a colon is an unknown qualifier');
  assert.deepEqual(queryTerms(''), []);
  // every invalid term is free text for the search, as the help says
  assert.equal(parseQueryFull('is:nope foo:bar').text, 'is:nope foo:bar');
});

// ---- F1-3 sort:dependents --------------------------------------------------------------------------------------------------------------

test('F1-3 sort:dependents orders by direct dependents (oracle from the records), ties A-Z, with and without filters and text', () => {
  assert.ok(SORT_KEYS.includes('dependents'));
  assert.equal(SORT_QUALIFIER.dependents, 'dependents');
  assert.equal(effectiveSort('sort:dependents'), 'dependents');
  // the list page asks without a fallback: the query's own sort, else A-Z without text, relevance with text
  assert.equal(effectiveSort(''), 'name-asc');
  assert.equal(effectiveSort('#spark'), 'name-asc');
  assert.equal(effectiveSort('hal'), 'relevance');
  assert.equal(effectiveSort('hal sort:new'), 'updated');
  const all = names('sort:dependents');
  assert.deepEqual(all, byUsedThenName(crates.map((c) => c.name)));
  const emb = names('#embedded sort:dependents');
  assert.deepEqual(emb, byUsedThenName(crates.filter((c) => c.tags.map((x) => x.toLowerCase()).includes('embedded')).map((c) => c.name)));
  const text = names('hal sort:dependents');
  assert.deepEqual([...text].sort(), [...names('hal')].sort(), 'same set as relevance');
  assert.deepEqual(text, byUsedThenName(text));
  assert.deepEqual(search(ms, docs, '', 'dependents').map((d) => d.name), all, 'the sort argument gives the same order');
  // a document without `used` (an index older than lot F1) counts as 0
  const d = (name: string, used?: number): CrateDoc => ({ name, description: '', tags: [], logins: [], version: null, ...(used === undefined ? {} : { used }) });
  assert.deepEqual(search(ms, [d('b'), d('a', 2), d('c', 0)], 'sort:dependents').map((x) => x.name), ['a', 'b', 'c']);
});

test('F1-3 every sort has a label and one canonical spelling that reads back to it', () => {
  for (const k of SORT_KEYS) {
    assert.ok(SORT_LABELS[k], k);
    assert.equal(SORT_QUALIFIER[SORT_TOKEN[k]], k, k);
  }
  assert.equal(SORT_LABELS.dependents, 'Most used (dependents)');
});

// ---- F1-5 term suggestions -------------------------------------------------------------------------------------------------------------

test('F1-5 termAt: the #, -# or @ term under the caret, the typed prefix up to the caret', () => {
  assert.deepEqual(termAt('#sp', 3), { start: 0, end: 3, sigil: '#', prefix: 'sp' });
  assert.deepEqual(termAt('hal #sp json', 7), { start: 4, end: 7, sigil: '#', prefix: 'sp' });
  assert.deepEqual(termAt('hal #spark json', 6), { start: 4, end: 10, sigil: '#', prefix: 's' }, 'caret inside the term: prefix up to it');
  assert.deepEqual(termAt('-#Emb', 5), { start: 0, end: 5, sigil: '-#', prefix: 'emb' });
  assert.deepEqual(termAt('@Fab', 4), { start: 0, end: 4, sigil: '@', prefix: 'fab' });
  assert.deepEqual(termAt('x #', 3), { start: 2, end: 3, sigil: '#', prefix: '' });
  assert.equal(termAt('hal', 3), null);
  assert.equal(termAt('#sp', 0), null, 'caret before the sigil');
  assert.equal(termAt('#sp ', 4), null, 'caret after the space: a new, empty term');
  assert.equal(termAt('is:lib', 6), null);
  assert.equal(termAt('#sp', 9), null);
});

test('F1-5 suggestValues: prefix matches first, then substring matches, each in frequency order, at most 8', () => {
  const v = [{ value: 'spark', count: 58 }, { value: 'esp', count: 19 }, { value: 'sparkling', count: 3 }, { value: 'aspen', count: 2 }, { value: 'zzz', count: 1 }];
  assert.deepEqual(suggestValues(v, 'sp').map((f) => f.value), ['spark', 'sparkling', 'esp', 'aspen']);
  assert.deepEqual(suggestValues(v, '').map((f) => f.value), ['spark', 'esp', 'sparkling', 'aspen', 'zzz']);
  assert.deepEqual(suggestValues(v, 'qq'), []);
  const many = Array.from({ length: 30 }, (_, i) => ({ value: `t${i}`, count: 30 - i }));
  assert.equal(suggestValues(many, 't').length, TERM_SUGGESTIONS_MAX);
  assert.equal(TERM_SUGGESTIONS_MAX, 8);
  // real data: for the most common tag of the index FILES (no tag pinned), "#" + its first two letters suggests first the most used
  // tag of the files starting with them (oracle from the files, not from the docs under test); an index without tags suggests nothing
  const tagCount = new Map<string, number>();
  for (const r of rawCrates(real().manifests)) for (const t of r.tags) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
  const ranked = [...tagCount].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const facetTags = computeFacets(docs).tags;
  if (ranked.length === 0) { assert.deepEqual(suggestValues(facetTags, ''), [], 'no tag in the files: no suggestion'); return; }
  const prefix = ranked[0]![0].slice(0, 2);
  const best = ranked.filter(([t]) => t.startsWith(prefix))[0]!;
  const got = suggestValues(facetTags, prefix)[0];
  assert.deepEqual(got && [got.value, got.count], best, `#${prefix}`);
});

test('F1-5 acceptTerm: replaces the whole term, one space after, caret after the space', () => {
  const q = 'hal #sp json';
  assert.deepEqual(acceptTerm(q, termAt(q, 7)!, 'spark'), { query: 'hal #spark json', caret: 11 });
  assert.deepEqual(acceptTerm('#sp', termAt('#sp', 3)!, 'spark'), { query: '#spark ', caret: 7 });
  assert.deepEqual(acceptTerm('a -#em', termAt('a -#em', 6)!, 'embedded'), { query: 'a -#embedded ', caret: 13 });
  assert.deepEqual(acceptTerm('@fa x', termAt('@fa x', 3)!, 'fabien'), { query: '@fabien x', caret: 8 });
});

test('F1-5 loginVocabulary: lower-case logins with their number of crates, most first, ties A-Z', () => {
  const d = (logins: string[]): CrateDoc => ({ name: logins.join(), description: '', tags: [], logins, version: null });
  assert.deepEqual(loginVocabulary([d(['Bob', 'ann']), d(['bob']), d(['bob', 'BOB'])]), [{ value: 'bob', count: 3 }, { value: 'ann', count: 1 }]);
});

// ---- F1-1 maintainer facet ----------------------------------------------------------------------------------------------------------------

test('F1-1 loginFacets: the count of a login is what the query @login keeps (substring rule of the grammar)', () => {
  const d = (logins: string[]): CrateDoc => ({ name: logins.join(), description: '', tags: [], logins, version: null });
  assert.deepEqual(loginFacets([d(['fab']), d(['Fabien']), d(['zed'])], ['fab', 'fabien', 'zed']), [
    { value: 'fab', count: 2 }, { value: 'fabien', count: 1 }, { value: 'zed', count: 1 },
  ]);
  assert.deepEqual(loginFacets([], ['x']), []);
  // real index: for the 25 most frequent logins, the facet count equals the size of the search @login
  const vocab = loginVocabulary(docs).map((l) => l.value);
  const f = new Map(loginFacets(docs, vocab).map((x) => [x.value, x.count]));
  for (const l of vocab.slice(0, 25)) assert.equal(f.get(l), names(`@${l}`).length, l);
  assert.equal(facetTerm('logins', 'bob'), '@bob');
  assert.equal(facetLabel('logins', 'bob'), '@bob');
});

// ---- F1-7 build-time facets ---------------------------------------------------------------------------------------------------------------

test('F1-7 encodeFacets / decodeFacets round trip; malformed text gives null', () => {
  const f = Object.fromEntries(LIST_FACET_GROUPS.map((g, i) => [g, { values: [{ value: `v${i}`, count: i + 1 }, { value: 'a-b_c', count: 7 }], total: 10 + i }])) as FirstFacets;
  assert.deepEqual(decodeFacets(encodeFacets(f)), f);
  const empty = Object.fromEntries(LIST_FACET_GROUPS.map((g) => [g, { values: [], total: 0 }])) as FirstFacets;
  assert.deepEqual(decodeFacets(encodeFacets(empty)), empty);
  assert.equal(decodeFacets(''), null);
  assert.equal(decodeFacets('garbage'), null);
  assert.equal(decodeFacets('tags x a:1'), null, 'total not a number');
  assert.equal(decodeFacets('tags 1 a:b'), null, 'count not a number');
  assert.equal(decodeFacets('tags 1 a:1'), null, 'a group is missing');
});

// ---- F1-6 help as data -----------------------------------------------------------------------------------------------------------------

test('F1-6 querySyntax: every term of the grammar, each with an example that the grammar reads as that term, linked as ?q=', () => {
  const s = querySyntax({ tag: 'spark', login: 'fabien', crate: 'hal' });
  const terms = s.map((e) => e.term).join(' ');
  for (const t of ['#tag', '-#tag', '@login', ...QUALIFIER_NAMES.map((n) => `${n}:`)]) assert.ok(terms.includes(t), t);
  for (const e of s) {
    assert.equal(readQueryParam(e.href), e.example, e.term);
    assert.ok(e.text.length > 10, e.term);
    const p = parseQueryFull(e.example);
    if (e.term === 'text') assert.equal(p.text, e.example);
    else assert.equal(p.text, '', `${e.example} is a term, not free text`);
  }
  assert.equal(s.find((e) => e.term === '-#tag')!.href, '?q=-%23spark');
});
