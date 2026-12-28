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

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const raw = JSON.parse(readFileSync(resolve(root, 'public/api/v1/search-index.json'), 'utf8'));
const docs: CrateDoc[] = Array.isArray(raw) ? raw : raw.docs;
const ms = createIndex(docs);
const names = (q: string, sort?: 'relevance' | 'name-asc' | 'name-desc') =>
  search(ms, docs, q, sort).map((d) => d.name);

test('real index is non-trivial', () => {
  assert.ok(docs.length > 100);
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

// The same AND semantics on the live index, for a tag pair it carries now (the pair is chosen at test time; the
// test skips only when no two of the most common tags share a crate, which the index is not expected to do).
test('tags AND on the live index: for a tag pair present in it, the result is exactly the intersection', (t) => {
  const count = new Map<string, number>();
  for (const d of docs) for (const x of new Set(d.tags.map((y) => y.toLowerCase()))) count.set(x, (count.get(x) ?? 0) + 1);
  const top = [...count].sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1)).slice(0, 25).map(([x]) => x);
  let pair: [string, string] | undefined;
  for (const a of top) for (const b of top) {
    if (pair || a >= b) continue;
    const B = new Set(names(`#${b}`));
    if (names(`#${a}`).some((x) => B.has(x))) pair = [a, b];
  }
  if (!pair) { t.skip('no two of the most common live tags share a crate'); return; }
  const [a, b] = pair;
  const A = new Set(names(`#${a}`));
  const B = new Set(names(`#${b}`));
  assert.deepEqual(names(`#${a} #${b}`).sort(), [...A].filter((x) => B.has(x)).sort(), `${a} ${b}`);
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

test('live index: @login finds every crate listing that login; @a @b is the union of @a and @b', (t) => {
  // only logins a query can name as ONE @term (manifest text may hold anything, e.g. "H. ROMANO" with a space)
  const logins = [...new Set(docs.flatMap((d) => d.logins))].filter((l) => /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(l)).sort().slice(0, 40);
  if (logins.length === 0) { t.diagnostic('live index has no query-shaped maintainer login: synthetic cases only'); return; }
  const byLogin = new Map(logins.map((l) => [l, new Set(names(`@${l}`))] as const));
  for (const l of logins) {
    const owners = docs.filter((d) => d.logins.some((x) => x.toLowerCase() === l.toLowerCase())).map((d) => d.name);
    for (const n of owners) assert.ok(byLogin.get(l)!.has(n), `@${l} finds ${n}`);
  }
  for (let i = 0; i + 1 < logins.length; i++) {
    const [a, b] = [logins[i]!, logins[i + 1]!];
    assert.deepEqual(new Set(names(`@${a} @${b}`)), new Set([...byLogin.get(a)!, ...byLogin.get(b)!]), `@${a} @${b}`);
  }
});

test('filterDocs direct', () => {
  assert.equal(filterDocs(docs, { tags: [], logins: [] }).length, docs.length);
});

test('name boost: an exact crate name ranks first', () => {
  for (const d of docs.slice(0, 40)) assert.equal(names(d.name)[0], d.name, d.name);
});

test('fuzzy: a one-letter typo still finds the crate', () => {
  const d = docs.find((x) => x.name.length >= 4)!;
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
