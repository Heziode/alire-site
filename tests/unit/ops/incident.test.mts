// Criterion 22: a fixture index with a deletion AND an unparseable manifest fails validation; the incident site serves
// the dated status page at every former crate URL (no crate list, search, install command or badge copy); restoring needs
// the other operator's ACK.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIncident, parseNames } from '../../../scripts/ops/build-incident.mjs';
import { checkAck } from '../../../scripts/ops/ack.mjs';
import { incidentAcknowledged, planBuild } from '../../../scripts/ops/decisions.mjs';
import { probeIndex } from '../../../scripts/ops/index-probe.mjs';
import { lint as dates } from '../../../tools/check-dates.mjs';
import { lint as claims } from '../../../tools/lint-claims.mjs';
import { lint as third } from '../../../tools/check-third-party.mjs';
import { cfg, mockGithub } from './mock-github.mts';
import { fixtureIndex, git, writeManifest } from './fixtures.mts';

const T0 = Date.parse('2026-12-05T12:00:00Z');
const SCRIPT = fileURLToPath(new URL('../../../scripts/ops/build-incident.mjs', import.meta.url));

test('criterion 22: deletion + unparseable manifest => validation fails (no deploy, L2 alert, incident suggested)', () => {
  const idx = fixtureIndex(['aaa', 'bbb', 'ccc']);
  try {
    const before = git(idx, 'rev-parse', 'HEAD');
    git(idx, 'rm', '-q', 'index/bb/bbb/bbb-1.0.0.toml');                          // deletion
    writeManifest(idx, 'ccc', '2.0.0', 'name = "ccc"\nversion = = broken\n');       // unparseable manifest
    git(idx, 'add', '-A'); git(idx, 'commit', '-q', '-m', 'bad day');

    const probe = probeIndex(idx, { since: before });
    assert.deepEqual(probe.deletions, ['index/bb/bbb/bbb-1.0.0.toml']);
    assert.equal(probe.parseOk, false);
    assert.deepEqual(probe.parseErrors.map((e: any) => e.file), ['index/cc/ccc/ccc-2.0.0.toml']);

    const plan = planBuild({ state: { index_branch: 'stable-1.4.0', crate_count: 3, upstream: {} }, index: { probe }, announced: null, candidate: null, now: T0, cfg, upstream: {} });
    assert.equal(plan.deploy, false);
    assert.equal(plan.incidentSuggested, true);
    assert.deepEqual(plan.alerts[0].labels, ['alert', 'site-build-failing']);
    assert.match(plan.alerts[0].body, /unparseable.*ccc-2\.0\.0\.toml.*1 deleted manifest.*incident site/s);
  } finally { rmSync(idx, { recursive: true, force: true }); }
});

test('deletion alone is NOT a validation failure (tombstone path); an unparseable manifest alone fails without suggesting the incident site', () => {
  const idx = fixtureIndex(['aaa', 'bbb']);
  try {
    const first = git(idx, 'rev-parse', 'HEAD');
    git(idx, 'rm', '-q', 'index/bb/bbb/bbb-1.0.0.toml'); git(idx, 'commit', '-q', '-m', 'del');
    const del = probeIndex(idx, { since: first });
    const p1 = planBuild({ state: { index_branch: 'stable-1.4.0', crate_count: 2, upstream: {} }, index: { probe: del }, announced: null, candidate: null, now: T0, cfg, upstream: {} });
    assert.deepEqual([p1.deploy, del.deletions.length], [true, 1]);
    writeManifest(idx, 'aaa', '2.0.0', 'not toml = = =');
    const bad = probeIndex(idx);
    const p2 = planBuild({ state: { index_branch: 'stable-1.4.0', crate_count: 2, upstream: {} }, index: { probe: bad }, announced: null, candidate: null, now: T0, cfg, upstream: {} });
    assert.deepEqual([p2.deploy, p2.incidentSuggested], [false, false]);
  } finally { rmSync(idx, { recursive: true, force: true }); }
});

test('index probe: a manifest without name/version is reported; externals need no version; a git failure on `since` is thrown', () => {
  const idx = fixtureIndex(['aaa']);
  try {
    writeManifest(idx, 'aaa', '3.0.0', 'description = "no name"\n');
    writeManifest(idx, 'aaa', 'external', 'name = "aaa"\n');
    const p = probeIndex(idx);
    assert.deepEqual(p.parseErrors.map((e: any) => [e.file, e.error]), [['index/aa/aaa/aaa-3.0.0.toml', 'missing string `name`']]);
    assert.throws(() => probeIndex(idx, { since: 'f'.repeat(40) }), /unknown revision|bad revision|Invalid revision range/);
  } finally { rmSync(idx, { recursive: true, force: true }); }
});

function assembled(names: string[]) {
  const out = mkdtempSync(join(tmpdir(), 'incident-'));
  buildIncident({ names, since: '2026-12-05T10:00:00Z', issueUrl: 'https://github.com/o/r/issues/7', out });
  return out;
}

test('criterion 22: every former crate URL answers with the SAME dated status page; no crate list, search, install command or badge copy', () => {
  const names = ['aaa', 'bbb_ccc', 'hal'];
  const out = assembled(names);
  try {
    const status = readFileSync(join(out, 'crates/aaa.html'), 'utf8');
    for (const n of names) for (const p of [`crates/${n}.html`, `crates/${n}/index.html`]) assert.equal(readFileSync(join(out, p), 'utf8'), status, p);
    for (const p of ['index.html', 'crates.html', 'tags.html', '404.html', 'search/index.html']) assert.equal(readFileSync(join(out, p), 'utf8'), status, p);
    assert.match(status, /<time datetime="2026-12-05T10:00:00Z">2026-12-05T10:00:00Z<\/time>/);
    assert.ok(status.includes('href="https://github.com/o/r/issues/7"'));
    assert.ok(!status.includes('@@'), 'placeholders all stamped');
    assert.ok(!/<form|<input|<script|<img|<iframe|alr (with|install|get)|\.json|shields\.io|!\[/i.test(status), 'no search form, install command, badge markup or crate list');
    assert.ok(!names.some((n) => status.includes(n)), 'no crate name on the page');
    // the only generated files are copies of the hand-written page (+ .nojekyll)
    const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
    for (const f of files) assert.ok(f.endsWith('.nojekyll') || readFileSync(f, 'utf8') === status, f);
    assert.deepEqual([dates([out]), claims([out]), third([out])], [[], [], []], 'passes the dist linters');
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('incident template: hand-written source has the placeholders and no script', () => {
  const src = readFileSync(new URL('../../../incident/status.html', import.meta.url), 'utf8');
  assert.ok(src.includes('@@SINCE@@') && src.includes('@@ISSUE_URL@@'));
  assert.ok(!/<script/i.test(src));
});

test('build-incident: invalid input is an error (no partial output): bad date, bad issue URL, bad crate name, empty list', () => {
  const out = join(tmpdir(), 'incident-never');
  const ok = { names: ['aaa'], since: '2026-12-05T10:00:00Z', issueUrl: 'https://github.com/o/r/issues/7', out };
  assert.throws(() => buildIncident({ ...ok, since: 'yesterday' }), /--since must be RFC 3339/);
  assert.throws(() => buildIncident({ ...ok, since: '2026-12-05T10:00:00Z"><script>' }), /--since/);
  assert.throws(() => buildIncident({ ...ok, issueUrl: 'javascript:alert(1)' }), /--issue-url/);
  assert.throws(() => buildIncident({ ...ok, issueUrl: 'https://evil.example/o/r/issues/7' }), /--issue-url/);
  assert.throws(() => parseNames('Bad-Name\n'), /invalid crate name/);
  assert.throws(() => parseNames('../x\n'), /invalid crate name/);
  assert.throws(() => parseNames('\n'), /empty/);
  assert.deepEqual(parseNames('{"crates":[{"name":"b"},{"name":"a"}]}'), ['a', 'b']);
  assert.equal(existsSync(out), false);
});

test('build-incident CLI: missing crate list -> exit 2; success -> exit 0', () => {
  const w = mkdtempSync(join(tmpdir(), 'incident-cli-'));
  try {
    const args = (crates: string) => [SCRIPT, '--crates', crates, '--since', '2026-12-05T10:00:00Z', '--issue-url', 'https://github.com/o/r/issues/7', '--out', join(w, 'out')];
    const bad = spawnSync(process.execPath, args(join(w, 'missing.txt')), { encoding: 'utf8' });
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /crates\.txt/);
    writeFileSync(join(w, 'crates.txt'), 'aaa\nbbb\n');
    assert.equal(spawnSync(process.execPath, args(join(w, 'crates.txt')), { encoding: 'utf8' }).status, 0);
    assert.ok(existsSync(join(w, 'out', 'crates', 'bbb', 'index.html')));
  } finally { rmSync(w, { recursive: true, force: true }); }
});

// ------------------------------------------------------------- restore needs the OTHER operator's ACK
test('criterion 22: restore requires an ACK from the other operator (PO or BO), not the actor, not a stranger, not lowercase', async () => {
  const ops = ['po-login', 'bo-login'];
  const c = (login: string, body: string) => ({ user: { login }, body });
  assert.equal(incidentAcknowledged({ comments: [], actor: 'bo-login', operators: ops }), false);
  assert.equal(incidentAcknowledged({ comments: [c('bo-login', 'ACK')], actor: 'bo-login', operators: ops }), false, 'own ACK');
  assert.equal(incidentAcknowledged({ comments: [c('mallory', 'ACK')], actor: 'bo-login', operators: ops }), false, 'stranger');
  assert.equal(incidentAcknowledged({ comments: [c('po-login', 'ack')], actor: 'bo-login', operators: ops }), false, 'lowercase');
  assert.equal(incidentAcknowledged({ comments: [c('po-login', 'I do not ACK this')], actor: 'bo-login', operators: ops }), false, 'ACK not first word');
  assert.equal(incidentAcknowledged({ comments: [c('po-login', 'ACK: data verified')], actor: 'bo-login', operators: ops }), true);
  const gh = mockGithub([{ labels: ['incident'] as never }]);
  assert.equal(await checkAck({ client: gh.client as never, cfg: cfg as never, issue: 1, actor: 'bo-login' }), false);
  gh.issues[0].comments.push({ user: { login: 'po-login' }, body: 'ACK' });
  assert.equal(await checkAck({ client: gh.client as never, cfg: cfg as never, issue: 1, actor: 'bo-login' }), true);
});
