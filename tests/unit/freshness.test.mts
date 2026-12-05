// meta.json, determinism, thresholds mirror, pagination helpers, release-date labels, page param.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { buildOutputs, META_TTL_HOURS } from '../../scripts/lib/emit.mts';
import { clampPage, pageItems, PAGE_SIZE, totalPages } from '../../src/lib/pagination.ts';
import { releaseDate, MIGRATION_CUTOFF } from '../../src/lib/dates.ts';
import { readPageParam, writeQueryParam, readQueryParam } from '../../src/lib/search/grammar.ts';
import { real, root } from './helpers.mts';

const git = { commit: 'b'.repeat(40), committed_at: '2026-12-04T01:13:55Z', branch: 'stable-1.4.0' };

test('meta.json: exact field names/order (criterion 21), served_revision = index commit, expires = built + 48 h, check null', () => {
  const o = buildOutputs(real().crates, git, { builtAt: '2026-12-05T10:00:00Z' });
  const raw = o.api.get('meta.json')!;
  assert.ok(raw.endsWith('}\n') && !raw.includes('\n  '));
  const m = JSON.parse(raw);
  assert.deepEqual(Object.keys(m), ['schema_version', 'served_revision', 'index_branch', 'index_commit_date', 'built_at', 'last_matching_check_at', 'expires_at']);
  assert.deepEqual(m, {
    schema_version: '1.0', served_revision: git.commit, index_branch: 'stable-1.4.0', index_commit_date: git.committed_at,
    built_at: '2026-12-05T10:00:00Z', last_matching_check_at: null, expires_at: '2026-12-07T10:00:00Z',
  });
  assert.equal(META_TTL_HOURS, 48);
  assert.equal(buildOutputs(real().crates, git).api.has('meta.json'), false, 'no build time, no meta.json (never a made-up clock value)');
});

test('determinism: two builds with different built_at differ ONLY in meta.json', () => {
  const a = buildOutputs(real().crates, git, { builtAt: '2026-12-05T10:00:00Z' });
  const b = buildOutputs(real().crates, git, { builtAt: '2027-01-01T00:00:00Z' });
  assert.deepEqual([...a.api.keys()], [...b.api.keys()]);
  const differing = [...a.api.keys()].filter((k) => a.api.get(k) !== b.api.get(k));
  assert.deepEqual(differing, ['meta.json']);
  assert.deepEqual([...a.badges.entries()], [...b.badges.entries()]);
  assert.equal(JSON.stringify(a.indexJson), JSON.stringify(b.indexJson));
  // the wall-clock value appears nowhere else
  for (const [k, v] of a.api) if (k !== 'meta.json') assert.ok(!v.includes('2026-12-05T10:00:00Z'), k);
});

test('thresholds.toml has the contract keys; site.js constants mirror banner_amber_hours / banner_red_days', () => {
  const t = parse(readFileSync(join(root, 'config/thresholds.toml'), 'utf8')) as Record<string, unknown>;
  assert.deepEqual(Object.keys(t), [
    'active_window_days', 'ci_fresh_days', 'ci_aging_days', 'banner_amber_hours', 'banner_red_days', 'ci_banner_days', 'pending_banner_hours',
    'size_budget_mb', 'index_branch_count_tolerance', 'chips_enabled', 'list_state7_chip', 'home_state7_share', 'readme_render', 'readme_link_only',
  ]);
  assert.deepEqual([t.banner_amber_hours, t.banner_red_days, t.active_window_days, t.size_budget_mb], [36, 7, 365, 700]);
  const js = readFileSync(join(root, 'public/assets/site.js'), 'utf8');
  assert.equal(Number(/var BANNER_AMBER_HOURS = (\d+);/.exec(js)?.[1]), t.banner_amber_hours);
  assert.equal(Number(/var BANNER_RED_DAYS = (\d+);/.exec(js)?.[1]), t.banner_red_days);
});

test('pagination: 50 per page, windowing, clamping', () => {
  assert.equal(PAGE_SIZE, 50);
  assert.deepEqual([0, 1, 50, 51, 870].map(totalPages), [1, 1, 1, 2, 18]);
  assert.deepEqual([NaN, -3, 0, 1.5, 2, 99].map((p) => clampPage(p, 18)), [1, 1, 1, 1, 2, 18]);
  const flat = (c: number, t: number) => pageItems(c, t).map((i) => (i.kind === 'gap' ? '…' : i.n)).join(' ');
  assert.equal(flat(1, 1), '1');
  assert.equal(flat(1, 3), '1 2 3');
  assert.equal(flat(1, 18), '1 2 … 18');
  assert.equal(flat(9, 18), '1 … 8 9 10 … 18');
  assert.equal(flat(3, 18), '1 2 3 4 … 18');
  assert.equal(flat(18, 18), '1 … 17 18');
});

test('?page param: strict integer >= 1; written only when > 1; other params preserved', () => {
  for (const [s, n] of [['', 1], ['?page=2', 2], ['?q=x&page=17', 17], ['?page=0', 1], ['?page=-1', 1], ['?page=2.5', 1], ['?page=abc', 1], ['?page=', 1], ['?page=%0A3', 1]] as const) {
    assert.equal(readPageParam(s), n, s);
  }
  assert.equal(writeQueryParam('', 'hal', 'relevance', 2), '?q=hal&page=2');
  assert.equal(writeQueryParam('?q=hal&page=2', 'hal', 'relevance', 1), '?q=hal');
  assert.equal(writeQueryParam('?page=3&x=1', '', 'name-desc', 3), '?page=3&x=1&sort=name-desc');
  assert.equal(writeQueryParam('?page=3', 'a', undefined), '?page=3&q=a', 'page untouched when not passed');
  assert.equal(readQueryParam('?page=2&q=%23spark'), '#spark');
});

test('release date labels: unknown / migration (< 2020-09-01) / real date', () => {
  assert.equal(MIGRATION_CUTOFF, '2020-09-01');
  assert.deepEqual(releaseDate(null), { kind: 'unknown', text: 'date unknown (before indexed history)', iso: null });
  assert.deepEqual(releaseDate('2019-04-05T12:00:00Z'), { kind: 'migration', text: 'before Sep 2020 (index migration)', iso: '2019-04-05T12:00:00Z' });
  assert.equal(releaseDate('2020-08-31T23:59:59Z').kind, 'migration');
  assert.deepEqual(releaseDate('2020-09-01T00:00:00Z'), { kind: 'date', text: '2020-09-01', iso: '2020-09-01T00:00:00Z' });
  assert.equal(releaseDate('2026-11-25T08:00:00+01:00').text, '2026-11-25');
});

test('real index: dates only inside the window, null elsewhere; withdrawn flag from available=false', async () => {
  const { applyReleaseDates } = await import('../../scripts/lib/model.mts');
  const { readHistory } = await import('../../scripts/lib/history.mts');
  const { readIndexGit } = await import('../../scripts/lib/git.mts');
  const { cloneDir } = await import('./helpers.mts');
  const info = readIndexGit(cloneDir);
  const crates = structuredClone(real().crates);
  applyReleaseDates(crates, readHistory(cloneDir, info.shallow).adds);
  const all = crates.flatMap((c) => c.versions);
  const dated = all.filter((v) => v.added_on !== null);
  const window = Date.parse(info.committed_at) - 400 * 24 * 3600_000;
  assert.ok(dated.every((v) => Date.parse(v.added_on!) <= Date.parse(info.committed_at) && Date.parse(v.added_on!) >= window), 'no date from before the clone window');
  if (info.shallow.size > 0) assert.ok(dated.length < all.length / 2, 'shallow clone: most releases predate the window and must be null');
  assert.ok(all.some((v) => !v.available), 'the index contains withdrawn releases');
});
