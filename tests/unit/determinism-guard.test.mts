// scripts/check-determinism.mjs (D15) without building: the scratch guard (real paths, symlinks, marker), the
// byte-level meta.json normalizer, and exit code 2 for usage/operational errors (exit 1 is reserved for differences).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MARKER, META_PLACEHOLDER, OperationalError, SCRATCH_NAME, compareMeta, markerContent, normalizeMeta, removeScratch, resolveScratch, scratchName,
  INPUT_TIMESTAMPS, PENDING_JSON, PENDING_PAGE, checkInputTimestamps,
} from '../../scripts/check-determinism.mjs';

const SCRIPT = fileURLToPath(new URL('../../scripts/check-determinism.mjs', import.meta.url));

function sandbox() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'determinism-guard-')));
  const root = join(base, 'checkout');
  mkdirSync(join(root, 'scripts'), { recursive: true });
  return { base, root, done: () => rmSync(base, { recursive: true, force: true }) };
}

const refused = (fn: () => unknown, re: RegExp) => assert.throws(fn, (e: unknown) => e instanceof OperationalError && re.test((e as Error).message));

test('guard: TMPDIR symlinked into the checkout is refused (real-path overlap)', () => {
  const s = sandbox();
  try {
    mkdirSync(join(s.root, 'tmp'));
    const link = join(s.base, 'tmplink');
    symlinkSync(join(s.root, 'tmp'), link);
    refused(() => resolveScratch(s.root, link), /overlaps the checkout/);
    // a TMPDIR that contains the checkout is refused too
    refused(() => resolveScratch(s.root, s.base), /overlaps the checkout/);
  } finally {
    s.done();
  }
});

test('guard: scratch directory that is a symlink is refused', () => {
  const s = sandbox();
  try {
    const tmp = join(s.base, 'tmp');
    const elsewhere = join(s.base, 'elsewhere');
    mkdirSync(tmp);
    mkdirSync(elsewhere);
    writeFileSync(join(elsewhere, MARKER), markerContent(s.root));
    symlinkSync(elsewhere, join(tmp, scratchName(s.root)));
    refused(() => resolveScratch(s.root, tmp), /is a symlink/);
  } finally {
    s.done();
  }
});

test('guard: existing scratch without marker, with a symlinked marker or with a wrong marker is refused', () => {
  const s = sandbox();
  try {
    const tmp = join(s.base, 'tmp');
    const scratch = join(tmp, scratchName(s.root));
    mkdirSync(scratch, { recursive: true });
    refused(() => resolveScratch(s.root, tmp), /has no .* marker/);

    const real = join(s.base, 'real-marker');
    writeFileSync(real, markerContent(s.root));
    symlinkSync(real, join(scratch, MARKER));
    refused(() => resolveScratch(s.root, tmp), /not a regular file/);

    rmSync(join(scratch, MARKER));
    writeFileSync(join(scratch, MARKER), `${markerContent(s.root)}x`);
    refused(() => resolveScratch(s.root, tmp), /expected content/);
  } finally {
    s.done();
  }
});

test('guard: normal cases are allowed (parent created if missing; existing scratch with a valid marker)', () => {
  const s = sandbox();
  try {
    const tmp = join(s.base, 'new', 'tmp');
    const fresh = resolveScratch(s.root, tmp);
    assert.deepEqual(fresh, { root: s.root, scratch: join(tmp, scratchName(s.root)), exists: false });

    mkdirSync(fresh.scratch);
    writeFileSync(join(fresh.scratch, MARKER), markerContent(s.root));
    assert.deepEqual(resolveScratch(s.root, tmp), { ...fresh, exists: true });
  } finally {
    s.done();
  }
});

const A = '2026-12-05T10:00:00Z';
const B = '2027-01-02T03:04:05Z';
const meta = (builtAt: string) => `{"schema_version":"1.0","index_commit":"abc","built_at":"${builtAt}","counts":{"crates":1}}`;

test('normalizeMeta: exactly one compact "built_at":"<ISO>" is replaced, nothing else', () => {
  const n = normalizeMeta(meta(A));
  assert.equal(n.builtAt, A);
  assert.equal(n.text, `{"schema_version":"1.0","index_commit":"abc",${META_PLACEHOLDER},"counts":{"crates":1}}`);
  assert.throws(() => normalizeMeta('{"schema_version":"1.0"}'), /exactly one/);
  assert.throws(() => normalizeMeta(`{"built_at":"${A}","x":{"built_at":"${B}"}}`), /exactly one/);
  assert.throws(() => normalizeMeta(`{"built_at": "${A}"}`), /exactly one/);
  assert.throws(() => normalizeMeta('{"built_at":"2026-02-30T00:00:00Z"}'), /real UTC instant/);
});

test('compareMeta: only the built_at value may differ, byte for byte', () => {
  assert.deepEqual(compareMeta(meta(A), meta(B)), []);
  // same clock => the clock did not reach the build
  assert.match(compareMeta(meta(A), meta(A)).join('\n'), /built_at is the same/);
  // zero / two occurrences
  assert.match(compareMeta(meta(A), '{"schema_version":"1.0"}').join('\n'), /exactly one/);
  assert.match(compareMeta(meta(A), meta(B).replace('}}', `},"built_at":"${B}"}`)).join('\n'), /exactly one/);
  // key-order change with identical values
  const reordered = `{"index_commit":"abc","schema_version":"1.0","built_at":"${B}","counts":{"crates":1}}`;
  assert.match(compareMeta(meta(A), reordered).join('\n'), /differs outside the built_at value/);
  // whitespace change outside built_at
  assert.match(compareMeta(meta(A), meta(B).replace('"counts":', '"counts": ')).join('\n'), /differs outside the built_at value/);
  // trailing newline difference
  assert.match(compareMeta(meta(A), `${meta(B)}\n`).join('\n'), /differs outside the built_at value/);
  // value change outside built_at
  assert.match(compareMeta(meta(A), meta(B).replace('abc', 'abd')).join('\n'), /differs outside the built_at value/);
});

function runScript(args: string[], env: Record<string, string> = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
}

test('exit 2: unknown argument', () => {
  const r = runScript(['--bogus']);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /unknown argument --bogus/);
});

test('exit 2: --compare-only with no scratch builds (fresh TMPDIR)', () => {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'determinism-empty-')));
  try {
    const r = runScript(['--compare-only'], { TMPDIR: tmp });
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /no scratch build/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('exit 2: --compare-only with a valid scratch but missing build output', () => {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'determinism-nobuild-')));
  try {
    const root = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));
    mkdirSync(join(tmp, scratchName(root)));
    writeFileSync(join(tmp, scratchName(root), MARKER), markerContent(root));
    const r = runScript(['--compare-only'], { TMPDIR: tmp });
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /missing .*meta\.json/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// ---- round-6 findings -------------------------------------------------------------------------------------------

test('P1: a not-yet-existing TMPDIR inside the checkout (also below a symlink into it) is refused and NOT created', () => {
  const s = sandbox();
  try {
    const inside = join(s.root, 'newtmp', 'deeper');
    refused(() => resolveScratch(s.root, inside), /overlaps the checkout/);
    assert.equal(existsSync(join(s.root, 'newtmp')), false, 'nothing created inside the checkout');
    // same through a symlink whose target is the checkout
    const link = join(s.base, 'rootlink');
    symlinkSync(s.root, link);
    refused(() => resolveScratch(s.root, join(link, 'x', 'y')), /overlaps the checkout/);
    assert.equal(existsSync(join(s.root, 'x')), false, 'nothing created through the symlink');
  } finally {
    s.done();
  }
});

test('P2: meta.json is compared byte for byte (distinct invalid UTF-8 bytes never compare equal)', () => {
  const mk = (byte: number) => Buffer.concat([Buffer.from(`{"a":"`), Buffer.from([byte]), Buffer.from(`","built_at":"${B}"}`)]);
  const a = Buffer.concat([Buffer.from(`{"a":"`), Buffer.from([0xff]), Buffer.from(`","built_at":"${A}"}`)]);
  assert.deepEqual(compareMeta(a, mk(0xff)), [], 'same invalid byte, only built_at differs');
  const problems = compareMeta(a, mk(0xfe));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /differs outside the built_at value/);
});

test('P2: the scratch directory is per checkout (hash of the real path); same checkout => same name', () => {
  assert.equal(scratchName('/a/site'), scratchName('/a/site'));
  assert.notEqual(scratchName('/a/site'), scratchName('/b/site'));
  assert.match(scratchName('/a/site'), new RegExp(`^${SCRATCH_NAME}-[0-9a-f]{12}$`));
  const s = sandbox();
  try {
    const tmp = join(s.base, 'tmp');
    const other = join(s.base, 'other');
    mkdirSync(join(other, 'scripts'), { recursive: true });
    const r1 = resolveScratch(s.root, tmp);
    const r2 = resolveScratch(other, tmp);
    assert.notEqual(r1.scratch, r2.scratch);
    // a scratch of checkout 1 does not block checkout 2
    mkdirSync(r1.scratch);
    writeFileSync(join(r1.scratch, MARKER), markerContent(s.root));
    assert.equal(resolveScratch(other, tmp).exists, false);
  } finally {
    s.done();
  }
});

test('P2: removeScratch deletes a valid scratch, and leaves no ".deleting-" sibling', () => {
  const s = sandbox();
  try {
    const scratch = join(s.base, 'scratch');
    mkdirSync(join(scratch, 'sub'), { recursive: true });
    writeFileSync(join(scratch, MARKER), markerContent(s.root));
    writeFileSync(join(scratch, 'sub', 'f'), 'x');
    removeScratch(scratch, s.root);
    assert.equal(existsSync(scratch), false);
    assert.deepEqual(readdirSync(s.base).filter((n) => n.includes('.deleting-')), []);
  } finally {
    s.done();
  }
});

test('P2: removeScratch re-validates after the rename: a symlink swapped in (to a dir with a valid marker) is refused, target and link untouched', () => {
  const s = sandbox();
  try {
    const victim = join(s.base, 'victim');
    mkdirSync(victim);
    writeFileSync(join(victim, MARKER), markerContent(s.root));
    writeFileSync(join(victim, 'precious'), 'keep');
    const scratch = join(s.base, 'scratch');
    symlinkSync(victim, scratch);
    refused(() => removeScratch(scratch, s.root), /not a plain directory/);
    assert.equal(readFileSync(join(victim, 'precious'), 'utf8'), 'keep');
    assert.equal(lstatSync(scratch).isSymbolicLink(), true, 'renamed back');
    assert.deepEqual(readdirSync(s.base).filter((n) => n.includes('.deleting-')), []);
  } finally {
    s.done();
  }
});

test('P2: removeScratch with a bad marker after the rename refuses, restores the directory and deletes nothing', () => {
  const s = sandbox();
  try {
    const scratch = join(s.base, 'scratch');
    mkdirSync(scratch);
    writeFileSync(join(scratch, MARKER), 'someone else\n');
    writeFileSync(join(scratch, 'precious'), 'keep');
    refused(() => removeScratch(scratch, s.root), /expected content/);
    assert.equal(readFileSync(join(scratch, 'precious'), 'utf8'), 'keep');
    assert.deepEqual(readdirSync(s.base).filter((n) => n.includes('.deleting-')), []);
  } finally {
    s.done();
  }
});

test('declared input timestamp: PENDING_FETCHED_AT must be the single pending.json snapshot_at and the single page <time id="pending-snapshot">', () => {
  const v = INPUT_TIMESTAMPS.PENDING_FETCHED_AT;
  assert.equal(v, '2026-02-15T00:00:00Z');
  const json = (at: string, extra = '') => `{\n  "schema_version": 1,\n  "snapshot_at": "${at}",${extra}\n  "rows": [],\n  "other_open_count": 0\n}\n`;
  const page = (at: string, n = 1) => `<main>${`<p>Snapshot <time id="pending-snapshot" datetime="${at}">x</time></p>`.repeat(n)}</main>`;
  const files = (j: string | null, p: string | null) => (rel: string) => (rel === PENDING_JSON ? j : rel === PENDING_PAGE ? p : null);
  assert.deepEqual(checkInputTimestamps(files(json(v), page(v)), v), []);
  // the shared <Time> component adds the absolute UTC tooltip after datetime: still the one element, same value
  const titled = (at: string) => `<main><p>Snapshot <time id="pending-snapshot" datetime="${at}" title="x UTC">x</time></p></main>`;
  assert.deepEqual(checkInputTimestamps(files(json(v), titled(v)), v), []);
  assert.ok(checkInputTimestamps(files(json(v), titled('2026-12-05T10:00:00Z')), v).some((x) => /pending-snapshot/.test(x)), 'a titled element with another value still fails');
  const bad: [string, string | null, string | null, RegExp][] = [
    ['json missing', null, page(v), /pending\.json: missing/],
    ['page missing', json(v), null, /pending\.html: missing/],
    ['json built clock', json('2026-12-05T10:00:00Z'), page(v), /exactly one "snapshot_at"/],
    ['json twice', json(v, ` "snapshot_at": "${v}",`), page(v), /found 2 key/],
    ['json invalid', '{', page(v), /invalid JSON/],
    // R3-P2: exactly one snapshot_at, but nested => the root member is missing (was a vacuous pass)
    ['json nested only', `{"schema_version":1,"rows":[{"snapshot_at":"${v}"}],"other_open_count":0}\n`, page(v), /root member missing/],
    ['json root not an object', `[{"snapshot_at":"${v}"}]\n`, page(v), /root member missing/],
    ['json root null value', json(v).replace(`"${v}"`, 'null'), page(v), /root value null/],
    ['page built clock', json(v), page('2026-12-05T10:00:00Z'), /pending-snapshot/],
    ['page twice', json(v), page(v, 2), /pending-snapshot/],
  ];
  for (const [why, j, p, re] of bad) {
    const problems = checkInputTimestamps(files(j, p), v, 'build A: ');
    assert.ok(problems.length > 0 && problems.every((x) => x.startsWith('build A: ')) && problems.some((x) => re.test(x)), `${why}: ${JSON.stringify(problems)}`);
  }
});
