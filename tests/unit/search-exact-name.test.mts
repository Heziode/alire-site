// An exact crate-name match ranks first in relevance order (home box, header autocomplete and /search all call search()).
// Synthetic docs only: a short exact name that MiniSearch scores BELOW names repeating the term (precondition asserted).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEARCH_OPTIONS, createIndex, exactNameFirst, search, type CrateDoc } from '../../src/lib/search/grammar.ts';

const doc = (name: string, description: string): CrateDoc => ({ id: name, name, description, tags: [], logins: [], version: '1.0.0' }) as CrateDoc;
const docs = [
  doc('zzx', 'Bindings'),
  doc('zzx_zzx_tools', 'zzx zzx zzx helpers for zzx and zzx users'),
  doc('zzx_extra', 'More zzx zzx zzx zzx'),
  doc('other', 'Unrelated'),
];
const ms = createIndex(docs);

test('precondition: raw MiniSearch relevance does not put the exact name first', () => {
  assert.notEqual(ms.search('zzx', SEARCH_OPTIONS)[0]!.id, 'zzx');
});

test('search(): the exact name comes first in relevance order (default and explicit), the rest keeps its relative order', () => {
  const raw = ms.search('zzx', SEARCH_OPTIONS).map((h) => String(h.id));
  for (const sort of [undefined, 'relevance'] as const) {
    const names = search(ms, docs, 'zzx', sort).map((d) => d.name);
    assert.equal(names[0], 'zzx', String(sort));
    assert.deepEqual(names.slice(1), raw.filter((n) => n !== 'zzx'), String(sort));
  }
});

test('search(): the match is case-insensitive and ignores surrounding blanks', () => {
  assert.equal(search(ms, docs, '  ZZX ', 'relevance')[0]!.name, 'zzx');
});

test('search(): explicit name and update sorts are not affected', () => {
  assert.deepEqual(search(ms, docs, 'zzx', 'name-desc').map((d) => d.name), ['zzx_zzx_tools', 'zzx_extra', 'zzx']);
  assert.deepEqual(search(ms, docs, 'zzx sort:name-asc').map((d) => d.name), ['zzx', 'zzx_extra', 'zzx_zzx_tools']);
});

test('exactNameFirst: no exact match or already first leaves the list unchanged', () => {
  const list = docs.slice(1);
  assert.equal(exactNameFirst(list, 'zzx'), list);
  assert.equal(exactNameFirst(docs, 'zzx'), docs);
  assert.deepEqual(exactNameFirst([docs[1]!, docs[0]!], 'zzx').map((d) => d.name), ['zzx', 'zzx_zzx_tools']);
});
