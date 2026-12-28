// The live tag / login checks (tests/support/live-index.mts) must not disable themselves: a regression that drops tags or
// logins from the SEARCH DOCUMENTS while the index files carry them has to FAIL the check, not turn it into a skip. Proven
// here on synthetic manifests run through the production path (parseManifest -> buildCrates -> deriveSearchDoc ->
// createIndex/search), and on the live build (its emitted docs, stripped).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseManifest } from '../../scripts/lib/manifest.mts';
import { buildCrates } from '../../scripts/lib/model.mts';
import { deriveSearchDoc } from '../../src/lib/search/derive.ts';
import { allDocs, createIndex, loadIndex, search, type CrateDoc } from '../../src/lib/search/grammar.ts';
import { checkLiveLogins, checkLiveTags, rawCrates } from '../support/live-index.mts';
import { real, root } from './helpers.mts';

const m = (name: string, version: string, extra: string) => parseManifest(`${name}-${version}.toml`, name, version, `name = "${name}"\nversion = "${version}"\n${extra}`, name.slice(0, 2));
const synthetic = (withTags: boolean, withLogins: boolean) => [
  m('aa_one', '1.0.0', `${withTags ? 'tags = ["Spark", "embedded"]\n' : ''}${withLogins ? 'maintainers-logins = ["alice"]\n' : ''}`),
  m('aa_one', '0.9.0', 'tags = ["old-only"]\nmaintainers-logins = ["old-login"]\n'), // an older release: never what the latest carries
  m('bb_two', '2.0.0', `${withTags ? 'tags = ["spark"]\n' : ''}${withLogins ? 'maintainers-logins = ["bob", "alice"]\n' : ''}`),
  m('cc_three', '1.0.0', `${withTags ? 'tags = ["embedded"]\n' : ''}`),
];
const run = (manifests: ReturnType<typeof synthetic>, mutate: (d: CrateDoc) => CrateDoc = (d) => d) => {
  const docs = buildCrates(manifests).map(deriveSearchDoc).map(mutate);
  const ms = createIndex(docs);
  const names = (q: string) => search(ms, docs, q).map((d) => d.name);
  const files = rawCrates(manifests);
  return { tags: () => checkLiveTags(docs, names, files), logins: () => checkLiveLogins(docs, names, files) };
};
const stripTags = (d: CrateDoc) => ({ ...d, tags: [] });
const stripLogins = (d: CrateDoc) => ({ ...d, logins: [] });

test('synthetic: intact docs pass and the live checks RUN (eligibility from the index files)', () => {
  const r = run(synthetic(true, true));
  assert.deepEqual(r.tags(), { status: 'checked', pair: ['embedded', 'spark'] });
  assert.deepEqual(r.logins(), { status: 'checked' });
});

test('synthetic: docs stripped of tags / logins while the index files carry them FAIL (no skip)', () => {
  assert.throws(() => run(synthetic(true, true), stripTags).tags(), assert.AssertionError);
  assert.throws(() => run(synthetic(true, true), stripLogins).logins(), assert.AssertionError);
  // a single lost tag or login is enough
  assert.throws(() => run(synthetic(true, true), (d) => (d.name === 'bb_two' ? { ...d, tags: [] } : d)).tags(), assert.AssertionError);
  assert.throws(() => run(synthetic(true, true), (d) => (d.name === 'bb_two' ? { ...d, logins: ['bob'] } : d)).logins(), assert.AssertionError);
  // docs carrying an older release's tags instead of the latest's
  assert.throws(() => run(synthetic(true, true), (d) => (d.name === 'aa_one' ? { ...d, tags: ['old-only'] } : d)).tags(), assert.AssertionError);
});

test('synthetic: a wrong query result FAILS even when the docs carry the right tags / logins', () => {
  const manifests = synthetic(true, true);
  const docs = buildCrates(manifests).map(deriveSearchDoc);
  const files = rawCrates(manifests);
  const broken = () => ['aa_one']; // a search that ignores the filter
  assert.throws(() => checkLiveTags(docs, broken, files), assert.AssertionError);
  assert.throws(() => checkLiveLogins(docs, broken, files), assert.AssertionError);
});

test('synthetic: the checks stand down ONLY when the index files themselves carry no tag / login', () => {
  const r = run(synthetic(false, false));
  assert.deepEqual(r.tags(), { status: 'index-has-no-tags' });
  // the older release of aa_one has a login, but the latest manifest lists none: still "no login in the index (latest)"
  assert.deepEqual(r.logins(), { status: 'index-has-no-logins' });
  // ...and docs that INVENT a tag or login there fail too
  assert.throws(() => run(synthetic(false, false), (d) => ({ ...d, tags: ['x'] })).tags(), assert.AssertionError);
  assert.throws(() => run(synthetic(false, false), (d) => ({ ...d, logins: ['x'] })).logins(), assert.AssertionError);
});

test('live build: its emitted docs pass; stripped of tags / logins they FAIL whenever the index files carry any', () => {
  const docs = allDocs(loadIndex(readFileSync(resolve(root, 'public/api/v1/search-minisearch.json'), 'utf8')));
  const files = rawCrates(real().manifests);
  const check = (ds: CrateDoc[]) => {
    const ms = createIndex(ds);
    const names = (q: string) => search(ms, ds, q).map((d) => d.name);
    return { tags: () => checkLiveTags(ds, names, files), logins: () => checkLiveLogins(ds, names, files) };
  };
  const intact = check(docs);
  const tagStatus = intact.tags().status;
  const loginStatus = intact.logins().status;
  assert.equal(tagStatus === 'checked', files.some((r) => r.tags.length > 0), 'tags: runs exactly when the index files carry a tag');
  assert.equal(loginStatus === 'checked', files.some((r) => r.logins.length > 0), 'logins: runs exactly when the index files list a login');
  if (tagStatus === 'checked') assert.throws(() => check(docs.map(stripTags)).tags(), assert.AssertionError);
  if (loginStatus === 'checked') assert.throws(() => check(docs.map(stripLogins)).logins(), assert.AssertionError);
});
