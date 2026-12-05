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

test('tags AND: #spark #embedded', () => {
  const both = search(ms, docs, '#spark #embedded');
  const a = names('#spark');
  const b = names('#embedded');
  assert.ok(both.length > 0);
  assert.ok(both.length < a.length && both.length < b.length);
  for (const d of both) {
    const t = d.tags.map((x) => x.toLowerCase());
    assert.ok(t.includes('spark') && t.includes('embedded'));
  }
});

test('#SPARK equals #spark', () => {
  assert.deepEqual(names('#SPARK'), names('#spark'));
});

test('login substring finds hal', () => {
  assert.ok(names('@fabien-chouteau').includes('hal'));
});

test('logins OR = union', () => {
  const a = names('@fabien-chouteau');
  const b = names('@godunko');
  const both = names('@fabien-chouteau @godunko');
  assert.deepEqual(new Set(both), new Set([...a, ...b]));
  assert.ok(both.length > a.length && both.length > b.length);
});

test('filterDocs direct', () => {
  assert.equal(filterDocs(docs, { tags: [], logins: [] }).length, docs.length);
});

test('name boost: "hal" first', () => {
  assert.equal(names('hal')[0], 'hal');
});

test('fuzzy: "hall" still finds hal', () => {
  assert.ok(names('hall').includes('hal'));
});

test('text query order is relevance order (dropdown == page)', () => {
  const a = names('gnat');
  const b = names('gnat', 'relevance');
  assert.deepEqual(a, b);
  assert.ok(a.length > 1);
  assert.notDeepEqual(a, [...a].sort()); // not silently alphabetical
  assert.deepEqual(names('gnat', 'name-asc'), [...a].sort());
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
