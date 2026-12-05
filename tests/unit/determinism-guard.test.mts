// scripts/check-determinism.mjs (D15) without building: the scratch guard (real paths, symlinks, marker), the
// byte-level meta.json normalizer, and exit code 2 for usage/operational errors (exit 1 is reserved for differences).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MARKER, META_PLACEHOLDER, OperationalError, SCRATCH_NAME, compareMeta, markerContent, normalizeMeta, resolveScratch,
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
    symlinkSync(elsewhere, join(tmp, SCRATCH_NAME));
    refused(() => resolveScratch(s.root, tmp), /is a symlink/);
  } finally {
    s.done();
  }
});

test('guard: existing scratch without marker, with a symlinked marker or with a wrong marker is refused', () => {
  const s = sandbox();
  try {
    const tmp = join(s.base, 'tmp');
    const scratch = join(tmp, SCRATCH_NAME);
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
    assert.deepEqual(fresh, { root: s.root, scratch: join(tmp, SCRATCH_NAME), exists: false });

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
    mkdirSync(join(tmp, SCRATCH_NAME));
    writeFileSync(join(tmp, SCRATCH_NAME, MARKER), markerContent(root));
    const r = runScript(['--compare-only'], { TMPDIR: tmp });
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /missing .*meta\.json/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
