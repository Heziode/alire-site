import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createIndex,
  filterDocs,
  parseQuery,
  readQueryParam,
  search,
  writeQueryParam,
  type CrateDoc,
} from '../../src/lib/search/grammar.ts';
import { checkLiveLogins, checkLiveTags, rawCrates } from '../support/live-index.mts';
import { real } from './helpers.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const raw = JSON.parse(readFileSync(resolve(root, 'public/api/v1/search-index.json'), 'utf8'));
const docs: CrateDoc[] = Array.isArray(raw) ? raw : raw.docs;
const ms = createIndex(docs);
const names = (q: string, sort?: 'relevance' | 'name-asc' | 'name-desc') =>
  search(ms, docs, q, sort).map((d) => d.name);

// Independent view of the index files (tests/support/live-index.mts): what the docs under test must carry.
const files = rawCrates(real().manifests);

test('real index: one search doc per crate of the index files (no size pinned)', () => {
  assert.deepEqual(docs.map((d) => d.name).sort(), files.map((r) => r.name));
  assert.ok(files.length > 0, 'the index files hold crates');
});

test('parseQuery splits terms', () => {
  assert.deepEqual(parseQuery('foo #Spark @Bob bar #'), { text: 'foo bar', tags: ['spark'], logins: ['bob'] });
  assert.deepEqual(parseQuery(''), { text: '', tags: [], logins: [] });
});

// AND semantics: exact sets on synthetic docs (no dependence on which tags the live index carries today).
const withTags = (name: string, tags: string[]): CrateDoc => ({ ...docs[0]!, id: name, name, description: name, tags, logins: [] } as CrateDoc);
test('tags AND: #a #b keeps exactly the crates that carry both tags (synthetic docs)', () => {
  const set = [withTags('both', ['spark', 'embedded']), withTags('spark-only', ['spark']), withTags('emb-only', ['embedded']), withTags('other', ['other'])];
  const sms = createIndex(set);
  const q = (x: string) => search(sms, set, x).map((d) => d.name).sort();
  assert.deepEqual(q('#spark'), ['both', 'spark-only']);
  assert.deepEqual(q('#embedded'), ['both', 'emb-only']);
  assert.deepEqual(q('#spark #embedded'), ['both']);
  assert.deepEqual(q('#spark -#embedded'), ['spark-only']);
});

// The same semantics on the live index. Eligibility comes from the index FILES, not from these docs: every doc must carry
// exactly its manifest's tags, and #a / #a #b are checked for tags the files carry. Skipped only when no manifest has a tag.
test('tags on the live index: docs carry the manifests\' tags; #a and #a #b are exact', (t) => {
  const r = checkLiveTags(docs, (q) => names(q), files);
  if (r.status === 'index-has-no-tags') t.skip('the index files carry no tag (docs checked to carry none)');
});

test('#SPARK equals #spark', () => {
  assert.deepEqual(names('#SPARK'), names('#spark'));
});

// Login semantics: exact sets on synthetic docs (substring, case-insensitive, several @ = OR). The live checks below assert the
// same relations on whatever logins the index holds (none, one shared by every crate, or nested sets are all valid indexes):
// they never require a particular distribution of logins, and they are vacuous only when the index has no login at all.
const withLogins = (name: string, logins: string[]): CrateDoc => ({ ...docs[0]!, id: name, name, description: name, tags: [], logins } as CrateDoc);
const loginSet = [withLogins('a1', ['Alice-Dev']), withLogins('a2', ['alice-dev', 'bob']), withLogins('b1', ['bob']), withLogins('c1', ['carol']), withLogins('n1', [])];
const loginNames = (q: string) => { const sms = createIndex(loginSet); return search(sms, loginSet, q).map((d) => d.name).sort(); };
test('login substring finds the crates a login maintains (synthetic docs, exact sets)', () => {
  assert.deepEqual(loginNames('@alice-dev'), ['a1', 'a2']);
  assert.deepEqual(loginNames('@ALICE'), ['a1', 'a2'], 'case-insensitive substring');
  assert.deepEqual(loginNames('@bob'), ['a2', 'b1']);
  assert.deepEqual(loginNames('@zed'), []);
});

test('logins OR = union (synthetic docs, exact sets; non-nested, so the union is strictly larger than each)', () => {
  assert.deepEqual(loginNames('@alice @bob'), ['a1', 'a2', 'b1']);
  assert.deepEqual(loginNames('@bob @carol'), ['a2', 'b1', 'c1']);
  assert.deepEqual(loginNames('@carol @zed'), ['c1'], 'an unknown login adds nothing');
});

// Eligibility from the index FILES: every doc must carry exactly its manifest's maintainers-logins, and @login / @a @b are exact
// (oracle over the files) for query-safe logins. Skipped only when no manifest lists a login.
test('live index: docs carry the manifests\' logins; @login and @a @b are exact', (t) => {
  const r = checkLiveLogins(docs, (q) => names(q), files);
  if (r.status === 'index-has-no-logins') t.skip('the index files list no login (docs checked to carry none)');
});

test('filterDocs direct', () => {
  assert.equal(filterDocs(docs, { tags: [], logins: [] }).length, docs.length);
});

test('name boost: an exact crate name ranks first', () => {
  for (const d of docs.slice(0, 40)) assert.equal(names(d.name)[0], d.name, d.name);
});

test('fuzzy: a one-letter typo still finds the crate', (t) => {
  // eligibility from the index files: a crate name long enough for fuzzy matching (the docs must then hold it)
  const want = files.find((r) => r.name.length >= 4);
  if (!want) { t.skip('the index files hold no crate name of 4+ characters'); return; }
  const d = docs.find((x) => x.name === want.name)!;
  assert.ok(d, want.name);
  assert.ok(names(d.name + d.name.slice(-1)).includes(d.name));
});

// Synthetic docs (copies of a real doc with other names and descriptions): the order of a text query is checked on them.
const synDoc = (name: string, description: string): CrateDoc => ({ ...docs[0]!, id: name, name, description, tags: [], logins: [] } as CrateDoc);
test('text query order is relevance order (dropdown == page)', () => {
  const syn = [synDoc('zeta-gnat-tool', 'tools for gnat'), synDoc('alpha-gnat', 'a library'), synDoc('gnat', 'the compiler front'), synDoc('beta', 'other')];
  const sms = createIndex(syn);
  const q = (sort?: 'relevance' | 'name-asc' | 'name-desc') => search(sms, syn, 'gnat', sort).map((d) => d.name);
  const a = q();
  const b = q('relevance');
  assert.deepEqual(a, b);
  assert.ok(a.length > 1);
  assert.notDeepEqual(a, [...a].sort()); // not silently alphabetical
  assert.deepEqual(q('name-asc'), [...a].sort());
});

test('filter-only and empty default to name ascending', () => {
  const e = names('');
  assert.equal(e.length, docs.length);
  assert.deepEqual(e, [...e].sort());
  const f = names('#embedded');
  assert.deepEqual(f, [...f].sort());
  assert.deepEqual(names('', 'name-desc'), [...e].reverse());
});

test('malformed percent-encoding does not throw', () => {
  assert.equal(readQueryParam('?q=100%'), '100%');
  assert.equal(readQueryParam(new URL('https://x.test/crates.html?q=100%')), '100%');
  assert.doesNotThrow(() => readQueryParam('?s=%E0%A4%A'));
  assert.doesNotThrow(() => search(ms, docs, '100%'));
});

test('?q= preferred over ?s= alias; hash/space encoding round trips', () => {
  assert.equal(readQueryParam('?s=abc'), 'abc');
  assert.equal(readQueryParam('?q=x&s=abc'), 'x');
  const w = writeQueryParam('', '#spark @bob 100%');
  assert.equal(w, '?q=%23spark+%40bob+100%25');
  assert.equal(readQueryParam(w), '#spark @bob 100%');
  assert.equal(writeQueryParam('?q=x&sort=name-asc', ''), '');
  assert.equal(writeQueryParam('?x=1', 'a', 'name-desc'), '?x=1&q=a&sort=name-desc');
});

test('unicode and odd queries do not throw', () => {
  for (const q of ['日本語', 'héllo wörld', '😀', '#é', '@ü', ' ', '   a   b ', '-', '*', '\u0000'])
    assert.doesNotThrow(() => search(ms, docs, q), q);
});

test('effectiveSort: relevance is name-asc unless the query has text', async () => {
  const { effectiveSort } = await import('../../src/lib/search/grammar.ts');
  assert.equal(effectiveSort('', 'relevance'), 'name-asc');
  assert.equal(effectiveSort('#spark @hal', 'relevance'), 'name-asc');
  assert.equal(effectiveSort('hal', 'relevance'), 'relevance');
  assert.equal(effectiveSort('', 'name-desc'), 'name-desc');
  assert.equal(effectiveSort('#spark', 'name-desc'), 'name-desc');
});
