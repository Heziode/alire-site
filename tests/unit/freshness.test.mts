// meta.json, determinism, thresholds mirror, pagination helpers, release-date labels, page param.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { buildOutputs, META_TTL_HOURS, snapshotEligibility, type MetaInput } from '../../scripts/lib/emit.mts';
import { readIndexSync, SYNC_MARKER } from '../../scripts/lib/git.mts';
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
  // no sync evidence -> index_synced_at null, method "unknown" (D15), never the build time
  const m3 = JSON.parse(buildOutputs(crates, git, { meta: { ...metaIn('2026-12-05T10:00:00Z'), indexSyncedAt: null, indexSyncedMethod: 'unknown' } }).api.get('meta.json')!);
  assert.deepEqual([m3.index_synced_at, m3.methods.index_synced_at, m3.built_at], [null, 'unknown', '2026-12-05T10:00:00Z']);
  // degraded: exact {feature, reason, since} entries from the build (install/pending), in order, nothing else
  const deg = [{ feature: 'install', reason: 'releases API unavailable: HTTP 503; state stale', since: '2026-12-04T10:00:00Z' }, { feature: 'pending', reason: 'rate limited; source cache', since: '2026-12-05T09:00:00Z' }];
  const m4 = JSON.parse(buildOutputs(crates, git, { meta: { ...metaIn('2026-12-05T10:00:00Z'), degraded: deg } }).api.get('meta.json')!);
  assert.deepEqual(m4.degraded, deg);
  assert.deepEqual(Object.keys(m4), Object.keys(m), 'field order unchanged with a degraded list');
});

test('snapshotEligibility: unverified without a check; current strictly before check + 48 h; expired from then on', () => {
  assert.deepEqual(snapshotEligibility(null, '2026-12-05T10:00:00Z'), { expires_at: null, eligibility: 'unverified' });
  assert.deepEqual(snapshotEligibility('2026-12-01T00:00:00Z', '2026-12-02T23:59:59Z'), { expires_at: '2026-12-03T00:00:00Z', eligibility: 'current' });
  assert.deepEqual(snapshotEligibility('2026-12-01T00:00:00Z', '2026-12-03T00:00:00Z'), { expires_at: '2026-12-03T00:00:00Z', eligibility: 'expired' });
  assert.deepEqual(snapshotEligibility('2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z'), { expires_at: '2026-12-03T00:00:00Z', eligibility: 'expired' });
  assert.throws(() => snapshotEligibility('yesterday', '2026-12-10T00:00:00Z'), /last_matching_check_at is not a date/);
});

/** Temp git repo with one commit (and therefore a HEAD reflog). Never the real index clone. */
function tempRepo(prefix: string) {
  const repo = mkdtempSync(join(tmpdir(), prefix));
  const g = (...args: string[]) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_DATE: '2020-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2020-01-01T00:00:00Z' } });
  g('init', '-q', '-b', 'main');
  g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'x');
  return { repo, g };
}

test('readIndexSync (D15, evidence only): no marker and no FETCH_HEAD -> null/unknown, even with a HEAD reflog', () => {
  const { repo } = tempRepo('sync-none-');
  try {
    assert.ok(existsSync(join(repo, '.git/logs/HEAD')), 'reflog present: it must NOT be used as evidence');
    assert.deepEqual(readIndexSync(repo), { at: null, method: 'unknown' });
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('readIndexSync: FETCH_HEAD present, no marker -> FETCH_HEAD mtime', () => {
  const { repo } = tempRepo('sync-fh-');
  try {
    const fh = join(repo, '.git/FETCH_HEAD');
    writeFileSync(fh, '');
    const t = new Date('2026-12-04T12:34:56.789Z');
    utimesSync(fh, t, t);
    assert.deepEqual(readIndexSync(repo), { at: '2026-12-04T12:34:56Z', method: 'fetch-head-mtime' });
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('readIndexSync: the .alire-synced-at marker wins over FETCH_HEAD; a malformed marker is an error', () => {
  const { repo } = tempRepo('sync-marker-');
  try {
    const fh = join(repo, '.git/FETCH_HEAD');
    writeFileSync(fh, '');
    utimesSync(fh, new Date('2026-12-04T12:34:56Z'), new Date('2026-12-04T12:34:56Z'));
    writeFileSync(join(repo, SYNC_MARKER), '2026-12-05T01:02:03Z\n');
    assert.deepEqual(readIndexSync(repo), { at: '2026-12-05T01:02:03Z', method: 'marker' });
    for (const bad of ['', 'yesterday', '2026-12-05T01:02:03+01:00', '2026-12-05T01:02:03.5Z', '2026-13-45T01:02:03Z']) {
      writeFileSync(join(repo, SYNC_MARKER), bad);
      assert.throws(() => readIndexSync(repo), /\.alire-synced-at must hold one RFC 3339 UTC timestamp/, JSON.stringify(bad));
    }
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('scripts/sync-index.sh: full-history clone then fetch write the marker; a failed sync keeps the previous marker; bad args exit 2', () => {
  const { repo: src, g } = tempRepo('sync-src-');
  for (const n of [2, 3, 4, 5, 6]) g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', `c${n}`);
  const work = mkdtempSync(join(tmpdir(), 'sync-dst-'));
  const dst = join(work, 'clone');
  const script = join(root, 'scripts/sync-index.sh');
  const run = (...args: string[]) => spawnSync(script, args, { encoding: 'utf8' });
  const commits = (d: string) => Number(execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: d, encoding: 'utf8' }));
  const shallow = (d: string) => execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd: d, encoding: 'utf8' }).trim();
  try {
    const before = Date.now() - 1000;
    const r1 = run(dst, 'main', `file://${src}`);
    assert.equal(r1.status, 0, r1.stderr);
    assert.equal(commits(dst), 6, 'full history, not a depth-limited clone');
    assert.equal(shallow(dst), 'false');
    const s1 = readIndexSync(dst);
    assert.equal(s1.method, 'marker');
    assert.ok(Date.parse(s1.at!) >= Math.floor(before / 1000) * 1000 && Date.parse(s1.at!) <= Date.now(), s1.at!);
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: dst, encoding: 'utf8' }), '', 'marker excluded from the clone status');
    // an existing SHALLOW clone (the old depth-50 cache) is deepened to full history by the fetch path
    const shallowDst = join(work, 'shallow');
    execFileSync('git', ['clone', '--quiet', '--depth', '2', '--branch', 'main', `file://${src}`, shallowDst]);
    assert.equal(shallow(shallowDst), 'true');
    assert.equal(commits(shallowDst), 2);
    const r4 = run(shallowDst, 'main', `file://${src}`);
    assert.equal(r4.status, 0, r4.stderr);
    assert.equal(shallow(shallowDst), 'false');
    assert.equal(commits(shallowDst), 6);
    // existing clone: fetch path, marker rewritten
    writeFileSync(join(dst, SYNC_MARKER), '2001-01-01T00:00:00Z\n');
    const r2 = run(dst, 'main', `file://${src}`);
    assert.equal(r2.status, 0, r2.stderr);
    assert.notEqual(readIndexSync(dst).at, '2001-01-01T00:00:00Z');
    // failed fetch (unknown branch): non-zero exit, previous marker untouched (never claims a sync that failed)
    writeFileSync(join(dst, SYNC_MARKER), '2001-01-01T00:00:00Z\n');
    const r3 = run(dst, 'no-such-branch', `file://${src}`);
    assert.notEqual(r3.status, 0);
    assert.deepEqual(readIndexSync(dst), { at: '2001-01-01T00:00:00Z', method: 'marker' });
    // usage errors: exit 2 with the usage line (the removed <depth> argument is no longer accepted as a 4th word)
    for (const args of [[dst], [dst, 'main', `file://${src}`, 'extra'], []]) {
      const r = run(...args);
      assert.equal(r.status, 2, args.join(' '));
      assert.match(r.stderr, /usage: .*<dir> <branch> \[url\]/);
    }
  } finally {
    rmSync(src, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test('light theme --primary #9A5E00: WCAG contrast >= 4.5:1 on every light surface and under --primary-foreground (measured, not asserted by hand)', () => {
  // the colour tokens are the default theme's (docs/themes.md): its light :root block is the one declaring color-scheme: light
  const css = readFileSync(join(root, 'src/themes/00-base/tokens.css'), 'utf8');
  const light = /:root\s*\{([^}]*color-scheme:\s*light[^}]*)\}/.exec(css)![1];
  const tok = (name: string) => new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(light)![1];
  const lum = (h: string) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  assert.equal(tok('--primary').toUpperCase(), '#9A5E00');
  assert.equal(tok('--ring').toUpperCase(), '#9A5E00');
  for (const surface of ['--background', '--card', '--code-bg']) assert.ok(ratio(tok('--primary'), tok(surface)) >= 4.5, `${surface}: ${ratio(tok('--primary'), tok(surface))}`);
  assert.ok(ratio(tok('--primary-foreground'), tok('--primary')) >= 4.5, 'text on a primary-filled button');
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
  assert.deepEqual([t.banner_amber_hours, t.banner_red_days, t.active_window_days, t.size_budget_mb], [36, 7, 365, 900]);
  const js = readFileSync(join(root, 'public/assets/site.js'), 'utf8');
  assert.equal(Number(/var BANNER_AMBER_HOURS = (\d+);/.exec(js)?.[1]), t.banner_amber_hours);
  assert.equal(Number(/var BANNER_RED_DAYS = (\d+);/.exec(js)?.[1]), t.banner_red_days);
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
  assert.ok(dated.every((v) => Date.parse(v.added_on!) <= Date.parse(info.committed_at)), 'no date after the index head');
  if (info.shallow.size > 0) {
    // depth-limited cache: only the clone window can carry dates
    const window = Date.parse(info.committed_at) - 400 * 24 * 3600_000;
    assert.ok(dated.every((v) => Date.parse(v.added_on!) >= window), 'no date from before the clone window');
    assert.ok(dated.length < all.length / 2, 'shallow clone: most releases predate the window and must be null');
  } else {
    // full history (scripts/sync-index.sh): a crate lacks a dated release EXACTLY when it has no release at all,
    // and those are external-only (system package / toolchain) crates, which have no release commit to date.
    const undated = crates.filter((c) => !c.versions.some((v) => v.added_on !== null)).map((c) => c.name);
    const releaseless = crates.filter((c) => c.versions.length === 0);
    assert.deepEqual(undated, releaseless.map((c) => c.name));
    assert.ok(releaseless.every((c) => c.external), 'every release-less crate is external-only');
    // which crates are release-less is read from the index files (only an external manifest), not assumed to be non-empty
    const files = real().manifests;
    assert.deepEqual(releaseless.map((c) => c.name), [...new Set(files.map((m) => m.crate))].filter((n) => files.every((m) => m.crate !== n || m.external)).sort());
  }
  // withdrawn releases: exactly the manifests the index files mark `available = false` (none is a valid index too)
  assert.deepEqual(crates.flatMap((c) => c.versions.filter((v) => !v.available).map((v) => `${c.name}@${v.version}`)).sort(),
    real().manifests.filter((m) => !m.external && m.data.available === false).map((m) => `${m.crate}@${m.version}`).sort(), 'withdrawn releases = available = false in the files');
});
