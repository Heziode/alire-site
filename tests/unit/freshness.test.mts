// meta.json, determinism, thresholds mirror, pagination helpers, release-date labels, page param.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { buildOutputs, META_TTL_HOURS, snapshotEligibility, type MetaInput } from '../../scripts/lib/emit.mts';
import { readIndexSync } from '../../scripts/lib/git.mts';
import { clampPage, pageItems, PAGE_SIZE, totalPages } from '../../src/lib/pagination.ts';
import { releaseDate, MIGRATION_CUTOFF } from '../../src/lib/dates.ts';
import { readPageParam, writeQueryParam, readQueryParam } from '../../src/lib/search/grammar.ts';
import { real, root } from './helpers.mts';

const git = { commit: 'b'.repeat(40), committed_at: '2026-12-04T01:13:55Z', branch: 'stable-1.4.0' };

const metaIn = (builtAt: string, indexSyncedAt = '2026-12-05T09:30:00Z'): MetaInput =>
  ({ builtAt, indexSyncedAt, indexSyncedMethod: 'fetch-head-mtime', generatorCommit: 'c'.repeat(40) });

test('meta.json = doc 11 BuildMeta (11:228-232): field order, types, nullability, relationships', () => {
  const crates = real().crates;
  const o = buildOutputs(crates, git, { meta: metaIn('2026-12-05T10:00:00Z') });
  const raw = o.api.get('meta.json')!;
  assert.ok(raw.endsWith('}\n') && !raw.includes('\n  '));
  const m = JSON.parse(raw);
  assert.deepEqual(Object.keys(m), [
    'schema_version', 'index_branch', 'index_commit', 'index_synced_at', 'alr_release', 'alr_release_at', 'docs_coverage_at', 'pr_list_at',
    'built_at', 'generator_commit', 'counts', 'degraded', 'methods', 'served_revision', 'last_matching_check_at', 'expires_at', 'eligibility',
  ]);
  assert.deepEqual(m, {
    schema_version: '1.0',
    index_branch: 'stable-1.4.0',
    index_commit: git.commit,
    index_synced_at: '2026-12-05T09:30:00Z', // the SYNC time, not the index commit date (F4)
    alr_release: null, alr_release_at: null, docs_coverage_at: null, pr_list_at: null, // sources not wired in 1a: null, never invented
    built_at: '2026-12-05T10:00:00Z',
    generator_commit: 'c'.repeat(40),
    counts: { crates: crates.length, releases: crates.reduce((n, c) => n + c.versions.length, 0), tombstones: 0 },
    degraded: [],
    methods: { index_synced_at: 'fetch-head-mtime', release_dates: 'index-first-add', dependents: 'latest-release-direct' },
    served_revision: git.commit,
    last_matching_check_at: null,
    expires_at: null, // = check + 48 h; no check -> null, NOT built_at + 48 h
    eligibility: 'unverified',
  });
  assert.notEqual(m.index_synced_at, git.committed_at);
  assert.equal(META_TTL_HOURS, 48);
  assert.equal(buildOutputs(crates, git).api.has('meta.json'), false, 'no meta input, no meta.json (never a made-up clock value)');
  // generator commit unknown -> null; a matching check feeds expires_at/eligibility
  const m2 = JSON.parse(buildOutputs(crates, git, { meta: { ...metaIn('2026-12-05T10:00:00Z'), generatorCommit: null, lastMatchingCheckAt: '2026-12-05T08:00:00Z' } }).api.get('meta.json')!);
  assert.deepEqual([m2.generator_commit, m2.last_matching_check_at, m2.expires_at, m2.eligibility], [null, '2026-12-05T08:00:00Z', '2026-12-07T08:00:00Z', 'current']);
});

test('snapshotEligibility: unverified without a check; current strictly before check + 48 h; expired from then on', () => {
  assert.deepEqual(snapshotEligibility(null, '2026-12-05T10:00:00Z'), { expires_at: null, eligibility: 'unverified' });
  assert.deepEqual(snapshotEligibility('2026-12-01T00:00:00Z', '2026-12-02T23:59:59Z'), { expires_at: '2026-12-03T00:00:00Z', eligibility: 'current' });
  assert.deepEqual(snapshotEligibility('2026-12-01T00:00:00Z', '2026-12-03T00:00:00Z'), { expires_at: '2026-12-03T00:00:00Z', eligibility: 'expired' });
  assert.deepEqual(snapshotEligibility('2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z'), { expires_at: '2026-12-03T00:00:00Z', eligibility: 'expired' });
  assert.throws(() => snapshotEligibility('yesterday', '2026-12-10T00:00:00Z'), /last_matching_check_at is not a date/);
});

test('readIndexSync: FETCH_HEAD mtime, else newest HEAD reflog entry, else the data-step clock', () => {
  const repo = mkdtempSync(join(tmpdir(), 'sync-'));
  const g = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_DATE: '2020-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2020-01-01T00:00:00Z' } });
  try {
    g('init', '-q', '-b', 'main');
    g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'x');
    const fallback = '2030-01-01T00:00:00Z';
    // 2. reflog only (as after `git clone`): the reflog timestamp is the committer date given above
    assert.deepEqual(readIndexSync(repo, fallback), { at: '2020-01-01T00:00:00Z', method: 'head-reflog' });
    // 1. FETCH_HEAD present (any fetch, even an empty one): its mtime wins over the reflog
    const fh = join(repo, '.git/FETCH_HEAD');
    writeFileSync(fh, '');
    const t = new Date('2026-12-04T12:34:56Z');
    utimesSync(fh, t, t);
    assert.deepEqual(readIndexSync(repo, fallback), { at: '2026-12-04T12:34:56Z', method: 'fetch-head-mtime' });
    // 3. neither: the data step's own clock
    rmSync(fh);
    rmSync(join(repo, '.git/logs'), { recursive: true, force: true });
    assert.deepEqual(readIndexSync(repo, fallback), { at: fallback, method: 'build-clock' });
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('determinism (data step): two builds with different built_at / index_synced_at differ ONLY in meta.json', () => {
  const a = buildOutputs(real().crates, git, { meta: metaIn('2026-12-05T10:00:00Z', '2026-12-05T09:00:00Z') });
  const b = buildOutputs(real().crates, git, { meta: metaIn('2027-01-01T00:00:00Z', '2026-12-31T23:00:00Z') });
  assert.deepEqual([...a.api.keys()], [...b.api.keys()]);
  const differing = [...a.api.keys()].filter((k) => a.api.get(k) !== b.api.get(k));
  assert.deepEqual(differing, ['meta.json']);
  assert.deepEqual([...a.badges.entries()], [...b.badges.entries()]);
  assert.equal(JSON.stringify(a.indexJson), JSON.stringify(b.indexJson));
  // the wall-clock values appear nowhere else
  for (const [k, v] of a.api) if (k !== 'meta.json') for (const w of ['2026-12-05T10:00:00Z', '2026-12-05T09:00:00Z']) assert.ok(!v.includes(w), k);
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
