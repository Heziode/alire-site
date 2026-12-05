// F1 contract: two builds of the same index revision are byte-identical in ALL of dist/ except api/v1/meta.json
// (the only file allowed to carry wall-clock values: built_at, index_synced_at). Rebuilds the site IN PLACE with a
// different, pinned build clock (BUILT_AT), diffs every file against the dist/ built by `npm run build`, then puts the
// original dist/ back. In place on purpose: Tailwind scans the whole checkout (tests/, docs/ included), so a partial
// copy of the tree would produce different CSS for reasons unrelated to the clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dist = join(root, 'dist');
const first = join(root, '.determinism-build');
const OTHER_CLOCK = '2001-02-03T04:05:06Z';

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

test('full dist determinism: a rebuild with another build clock differs ONLY in api/v1/meta.json', { timeout: 300_000 }, () => {
  assert.ok(existsSync(join(dist, 'api/v1/meta.json')), 'run `npm run build` first');
  rmSync(first, { recursive: true, force: true });
  renameSync(dist, first);
  try {
    const env = { ...process.env, BUILT_AT: OTHER_CLOCK, ALIRE_INDEX_DIR: resolve(root, process.env.ALIRE_INDEX_DIR ?? '../.cache/alire-index') };
    execFileSync('npm', ['run', 'build'], { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] });
    const a = files(first);
    const b = files(dist);
    assert.deepEqual(a, b, 'same file set');
    const differing = a.filter((f) => !readFileSync(join(first, f)).equals(readFileSync(join(dist, f))));
    assert.deepEqual(differing, ['api/v1/meta.json']);
    const ma = JSON.parse(readFileSync(join(first, 'api/v1/meta.json'), 'utf8'));
    const mb = JSON.parse(readFileSync(join(dist, 'api/v1/meta.json'), 'utf8'));
    assert.equal(mb.built_at, OTHER_CLOCK);
    assert.notEqual(ma.built_at, mb.built_at);
    assert.equal(ma.index_commit, mb.index_commit, 'same index revision');
  } finally {
    // restore the original build (and the data-step copy of its meta.json) so later gates see the real clock
    rmSync(dist, { recursive: true, force: true });
    renameSync(first, dist);
    copyFileSync(join(dist, 'api/v1/meta.json'), join(root, 'public/api/v1/meta.json'));
  }
});
