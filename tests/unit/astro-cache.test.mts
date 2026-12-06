// D-J44: the Astro incremental cache is checked against the manifest written after the last successful build
// (scripts/astro-cache.mjs); any doubt deletes the whole cache directory (full render), never a partial restore.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MANIFEST, sealCache, verifyCache } from '../../scripts/astro-cache.mjs';

/** A sealed cache directory like Astro leaves it: state file, cached pages, an unrelated subdirectory. */
function sealed(t: { after: (fn: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), 'astro-cache-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'dist/crates'), { recursive: true });
  mkdirSync(join(dir, 'vite-sync'));
  writeFileSync(join(dir, 'incremental-build.json'), '{"version":1}');
  writeFileSync(join(dir, 'dist/crates/a.html'), '<!DOCTYPE html><p>a</p>');
  writeFileSync(join(dir, 'dist/index.html'), '<!DOCTYPE html><p>i</p>');
  writeFileSync(join(dir, 'vite-sync/x.json'), '{}');
  assert.equal(sealCache(dir), 3);
  return dir;
}

test('verify: an intact cache is kept (files outside dist/ and the state file are not covered)', (t) => {
  const dir = sealed(t);
  writeFileSync(join(dir, 'vite-sync/x.json'), '{"changed":true}');
  assert.equal(verifyCache(dir), null);
  assert.ok(existsSync(join(dir, 'dist/crates/a.html')));
});

test('verify: a changed or truncated page, or a changed state file, deletes the whole cache', (t) => {
  for (const [f, body] of [['dist/crates/a.html', '<!DOCTYPE html><p>'], ['incremental-build.json', '{"version":2}']] as const) {
    const dir = sealed(t);
    writeFileSync(join(dir, f), body);
    assert.match(verifyCache(dir) ?? '', new RegExp(`${f} does not match the manifest`));
    assert.equal(existsSync(dir), false);
  }
});

test('verify: a missing or unreadable manifest deletes the cache; no cache or an empty one is fine', (t) => {
  const dir = sealed(t);
  unlinkSync(join(dir, MANIFEST));
  assert.match(verifyCache(dir) ?? '', /manifest missing/);
  assert.equal(existsSync(dir), false);
  const bad = sealed(t);
  writeFileSync(join(bad, MANIFEST), '{"version":1,"fi');
  assert.match(verifyCache(bad) ?? '', /manifest unreadable/);
  assert.equal(existsSync(bad), false);
  assert.equal(verifyCache(join(tmpdir(), 'astro-cache-test-absent')), null);
  const empty = mkdtempSync(join(tmpdir(), 'astro-cache-test-'));
  t.after(() => rmSync(empty, { recursive: true, force: true }));
  assert.equal(verifyCache(empty), null);
  assert.ok(existsSync(empty));
});

test('verify: an extra file (or a symlink) under dist/ deletes the cache', (t) => {
  const dir = sealed(t);
  writeFileSync(join(dir, 'dist/crates/b.html'), '<!DOCTYPE html><p>b</p>');
  assert.match(verifyCache(dir) ?? '', /unexpected dist\/crates\/b\.html/);
  assert.equal(existsSync(dir), false);
  const linked = sealed(t);
  rmSync(join(linked, 'dist/index.html'));
  symlinkSync(join(linked, 'dist/crates/a.html'), join(linked, 'dist/index.html'));
  assert.match(verifyCache(linked) ?? '', /dist\/index\.html/);
  assert.equal(existsSync(linked), false);
});

test('verify: a missing file deletes the cache', (t) => {
  const dir = sealed(t);
  unlinkSync(join(dir, 'dist/index.html'));
  assert.match(verifyCache(dir) ?? '', /dist\/index\.html missing/);
  assert.equal(existsSync(dir), false);
});
