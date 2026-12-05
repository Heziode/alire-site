// Determinism contract (D15): two builds of the same index revision with different build clocks are byte-identical
// in ALL of dist/ except (a) api/v1/meta.json and (b) in HTML, the footer's <time data-volatile> elements (the no-JS
// absolute sync/build times, doc 11:235), normalized strictly by tests/support/volatile.mjs (a differing number of
// volatile elements fails).
// The second build writes to an isolated output directory (ALIRE_OUT_DIR=.determinism-build/dist, honoured by
// astro.config.mjs, write-stubs and write-headers); dist/ is never moved, written or deleted, so an interrupted run
// cannot lose it. It builds in place on purpose: Astro's island uid hashes the component's absolute source path, so
// a copy of the tree elsewhere would differ for reasons unrelated to the clock. The data step's outputs (public/api,
// public/badges, src/generated: inputs of the next astro build) are then regenerated with dist's own BUILT_AT, and
// the test checks they again match dist (an interruption before that point is repaired by the next `npm run build`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { equalModuloVolatile } from '../support/volatile.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dist = join(root, 'dist');
const work = join(root, '.determinism-build');
const other = join(work, 'dist');

function files(dir: string): string[] {
  const acc: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p);
      else acc.push(relative(dir, p));
    }
  };
  walk(dir);
  return acc.sort();
}

test('full dist determinism: an isolated rebuild with another build clock differs only in meta.json and the HTML footer <time data-volatile>', { timeout: 300_000 }, () => {
  assert.ok(existsSync(join(dist, 'api/v1/meta.json')), 'run `npm run build` first');
  const metaA = readFileSync(join(dist, 'api/v1/meta.json'));
  const ma = JSON.parse(metaA.toString('utf8'));
  const clock = ma.built_at === '2001-02-03T04:05:06Z' ? '2002-03-04T05:06:07Z' : '2001-02-03T04:05:06Z';
  const env = { ...process.env, ALIRE_INDEX_DIR: resolve(root, process.env.ALIRE_INDEX_DIR ?? '../.cache/alire-index') };
  rmSync(work, { recursive: true, force: true });
  try {
    execFileSync('npm', ['run', 'build'], { cwd: root, env: { ...env, BUILT_AT: clock, ALIRE_OUT_DIR: other }, stdio: ['ignore', 'ignore', 'inherit'] });

    const a = files(dist);
    assert.deepEqual(files(other), a, 'same file set');
    const rawDiff: string[] = [];
    const realDiff: string[] = [];
    for (const f of a) {
      const x = readFileSync(join(dist, f));
      const y = readFileSync(join(other, f));
      if (x.equals(y)) continue;
      rawDiff.push(f);
      if (f === 'api/v1/meta.json') continue;
      if (f.endsWith('.html') && equalModuloVolatile(x.toString('utf8'), y.toString('utf8'))) continue;
      realDiff.push(f);
    }
    assert.deepEqual(realDiff, [], 'differences outside meta.json and <time data-volatile>');
    assert.ok(rawDiff.includes('api/v1/meta.json'));
    assert.ok(rawDiff.includes('crates/hal.html'), 'the footer really carries the build time (otherwise this test proves nothing)');
    const mb = JSON.parse(readFileSync(join(other, 'api/v1/meta.json'), 'utf8'));
    assert.equal(mb.built_at, clock);
    assert.notEqual(ma.built_at, mb.built_at);
    assert.equal(ma.index_commit, mb.index_commit, 'same index revision');
  } finally {
    rmSync(work, { recursive: true, force: true }); // only the isolated output; dist/ is never touched
    // data-step outputs back to dist's clock, so public/ and src/generated agree with dist/ again
    execFileSync('npm', ['run', 'data'], { cwd: root, env: { ...env, BUILT_AT: ma.built_at }, stdio: ['ignore', 'ignore', 'inherit'] });
  }
  assert.ok(readFileSync(join(root, 'public/api/v1/meta.json')).equals(metaA), 'public/api/v1/meta.json restored to dist/');
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'src/generated/freshness.json'), 'utf8')),
    { built_at: ma.built_at, index_synced_at: ma.index_synced_at }, 'src/generated/freshness.json restored to dist/');
});
