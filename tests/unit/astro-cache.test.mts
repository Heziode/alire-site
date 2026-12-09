// D-J44: the Astro incremental cache is checked against the manifest written after the last successful build
// (scripts/astro-cache.mjs); any doubt discards Astro's entries (full render), never a partial restore. The script only ever removes
// dist/, incremental-build.json and the manifest inside the cache directory, never follows a symlink, and refuses (deleting
// nothing) a cache directory that would hold the project, its dist/ or public/, the home directory or the filesystem root, checked
// on the real path even before the directory exists. It writes or deletes only in a directory it owns: one holding the
// .alire-astro-cache marker, a new or empty one (marker written first), or this project's node_modules/.astro (adopted).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { CACHE_MARKER, CACHE_MARKER_CONTENT, MANIFEST, cacheDirProblem, sealCache, verifyCache } from '../../scripts/astro-cache.mjs';

type T = { after: (fn: () => void) => void };
/** <base>/project (with dist/ and public/) and a sealed cache <base>/cache like Astro leaves it, plus files that are not Astro's. */
function setup(t: T) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'astro-cache-test-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, 'project');
  for (const d of ['dist', 'public', 'src']) mkdirSync(join(root, d), { recursive: true });
  writeFileSync(join(root, 'dist/index.html'), 'site');
  const dir = join(base, 'cache');
  assert.equal(verifyCache(dir, root), null); // a new directory: created, with the marker
  mkdirSync(join(dir, 'dist/crates'), { recursive: true });
  mkdirSync(join(dir, 'vite-sync'));
  writeFileSync(join(dir, 'incremental-build.json'), '{"version":1}');
  writeFileSync(join(dir, 'dist/crates/a.html'), '<!DOCTYPE html><p>a</p>');
  writeFileSync(join(dir, 'dist/index.html'), '<!DOCTYPE html><p>i</p>');
  writeFileSync(join(dir, 'vite-sync/x.json'), '{}');
  writeFileSync(join(dir, 'keep.txt'), 'not an Astro entry');
  assert.equal(sealCache(dir, root), 3);
  return { base, root, dir };
}
/** Discarded: Astro's entries and the manifest are gone, the directory and everything else in it are still there. */
function discarded(dir: string) {
  for (const e of ['dist', 'incremental-build.json', MANIFEST]) assert.equal(existsSync(join(dir, e)), false, `${e} left behind`);
  assert.equal(readFileSync(join(dir, 'keep.txt'), 'utf8'), 'not an Astro entry');
  assert.ok(existsSync(join(dir, 'vite-sync/x.json')));
  owned(dir);
}
const owned = (dir: string) => assert.equal(readFileSync(join(dir, CACHE_MARKER), 'utf8'), CACHE_MARKER_CONTENT);

test('verify: an intact cache is kept (files outside dist/ and the state file are not covered)', (t) => {
  const { root, dir } = setup(t);
  writeFileSync(join(dir, 'vite-sync/x.json'), '{"changed":true}');
  assert.equal(verifyCache(dir, root), null);
  assert.ok(existsSync(join(dir, 'dist/crates/a.html')));
});

test('verify: a changed or truncated page, or a changed state file, discards the cache entries (only them)', (t) => {
  for (const [f, body] of [['dist/crates/a.html', '<!DOCTYPE html><p>'], ['incremental-build.json', '{"version":2}']] as const) {
    const { root, dir } = setup(t);
    writeFileSync(join(dir, f), body);
    assert.match(verifyCache(dir, root) ?? '', new RegExp(`${f} does not match the manifest`));
    discarded(dir);
  }
});

test('verify: a missing or unreadable manifest discards the cache', (t) => {
  const { root, dir } = setup(t);
  unlinkSync(join(dir, MANIFEST));
  assert.match(verifyCache(dir, root) ?? '', /manifest missing/);
  discarded(dir);
  const bad = setup(t);
  writeFileSync(join(bad.dir, MANIFEST), '{"version":1,"fi');
  assert.match(verifyCache(bad.dir, bad.root) ?? '', /manifest unreadable/);
  discarded(bad.dir);
});

test('ownership: a new directory is created with the marker, an empty one adopted, node_modules/.astro of the project adopted', (t) => {
  const { base, root } = setup(t);
  assert.equal(verifyCache(join(base, 'new/nested/cache'), root), null);
  owned(join(base, 'new/nested/cache'));
  mkdirSync(join(base, 'empty'));
  assert.equal(verifyCache(join(base, 'empty'), root), null);
  owned(join(base, 'empty'));
  // Astro's own default, used before this check existed: adopted, then the normal rules apply (no manifest: discarded)
  const astro = join(root, 'node_modules/.astro');
  mkdirSync(join(astro, 'dist'), { recursive: true });
  writeFileSync(join(astro, 'dist/index.html'), 'old');
  writeFileSync(join(astro, 'data-store.json'), '{}');
  assert.match(verifyCache(astro, root) ?? '', /manifest missing/);
  owned(astro);
  assert.equal(existsSync(join(astro, 'dist')), false);
  assert.ok(existsSync(join(astro, 'data-store.json')));
  // seal keeps the marker (it travels in the actions/cache payload) and the manifest does not cover it
  assert.equal(sealCache(astro, root), 0);
  owned(astro);
  assert.equal(verifyCache(astro, root), null);
});

test('ownership: another directory without the marker is refused, its dist/ untouched; a symlinked or wrong marker is refused', (t) => {
  const { base, root, dir } = setup(t);
  const other = join(base, 'other-project');
  mkdirSync(join(other, 'dist'), { recursive: true });
  writeFileSync(join(other, 'dist/index.html'), 'theirs');
  assert.throws(() => verifyCache(other, root), /not empty and has no \.alire-astro-cache marker.*empty or new directory/);
  assert.throws(() => sealCache(other, root), /no \.alire-astro-cache marker/);
  assert.equal(readFileSync(join(other, 'dist/index.html'), 'utf8'), 'theirs');
  assert.equal(existsSync(join(other, CACHE_MARKER)), false);
  assert.equal(existsSync(join(other, MANIFEST)), false);
  writeFileSync(join(base, 'marker'), CACHE_MARKER_CONTENT);
  for (const bad of ['link', 'content']) {
    const c = setup(t);
    unlinkSync(join(c.dir, CACHE_MARKER));
    if (bad === 'link') symlinkSync(join(base, 'marker'), join(c.dir, CACHE_MARKER));
    else writeFileSync(join(c.dir, CACHE_MARKER), 'something else\n');
    writeFileSync(join(c.dir, 'dist/index.html'), 'altered'); // would be discarded if the directory were accepted
    assert.throws(() => verifyCache(c.dir, c.root), /is not a regular file with the expected content/, bad);
    assert.throws(() => sealCache(c.dir, c.root), /is not a regular file with the expected content/, bad);
    assert.equal(readFileSync(join(c.dir, 'dist/index.html'), 'utf8'), 'altered');
  }
  assert.equal(verifyCache(dir, root), null);
});

test('refused before it exists, nothing created: public/new-cache, dist/x/y, a new path under a symlink into public/', (t) => {
  const { base, root } = setup(t);
  symlinkSync(join(root, 'public'), join(base, 'pub-link'));
  for (const d of [join(root, 'public/new-cache'), join(root, 'dist/x/y'), join(base, 'pub-link/new-cache'), join(base, 'pub-link/a/b')]) {
    assert.throws(() => verifyCache(d, root), /refusing .* is inside/, d);
    assert.throws(() => sealCache(d, root), /refusing .* is inside/, d);
  }
  assert.equal(existsSync(join(root, 'public/new-cache')), false);
  assert.equal(existsSync(join(root, 'public/a')), false);
  assert.equal(existsSync(join(root, 'dist/x')), false);
});

test('verify: an extra file, or a symlinked file, under dist/ discards the cache', (t) => {
  const { root, dir } = setup(t);
  writeFileSync(join(dir, 'dist/crates/b.html'), '<!DOCTYPE html><p>b</p>');
  assert.match(verifyCache(dir, root) ?? '', /unexpected dist\/crates\/b\.html/);
  discarded(dir);
  const linked = setup(t);
  writeFileSync(join(linked.base, 'same.html'), '<!DOCTYPE html><p>i</p>');
  rmSync(join(linked.dir, 'dist/index.html'));
  symlinkSync(join(linked.base, 'same.html'), join(linked.dir, 'dist/index.html'));
  assert.match(verifyCache(linked.dir, linked.root) ?? '', /dist\/index\.html/);
  discarded(linked.dir);
  assert.ok(existsSync(join(linked.base, 'same.html')), 'the symlink target was touched');
});

test('verify: a missing file discards the cache', (t) => {
  const { root, dir } = setup(t);
  unlinkSync(join(dir, 'dist/index.html'));
  assert.match(verifyCache(dir, root) ?? '', /dist\/index\.html missing/);
  discarded(dir);
});

test('verify: a symlinked dist/, state file or manifest is discarded (the link removed, its matching target untouched)', (t) => {
  for (const name of ['dist', 'incremental-build.json', MANIFEST]) {
    const { base, root, dir } = setup(t);
    const target = join(base, `moved-${name}`);
    renameSync(join(dir, name), target); // the very tree the manifest describes: following the link would verify
    symlinkSync(target, join(dir, name));
    assert.match(verifyCache(dir, root) ?? '', new RegExp(`${name.replace('.', '\\.')} is a link`));
    discarded(dir);
    assert.ok(existsSync(target), `${name}: the symlink target was removed`);
  }
});

test('refused, nothing deleted: a symlinked cache directory', (t) => {
  const { base, root, dir } = setup(t);
  symlinkSync(dir, join(base, 'link'));
  assert.throws(() => verifyCache(join(base, 'link'), root), /refusing .* is a symlink/);
  assert.throws(() => sealCache(join(base, 'link'), root), /refusing .* is a symlink/);
  assert.equal(verifyCache(dir, root), null); // the real cache is intact (and still verifies)
});

test('refused, nothing deleted: the project root, a parent of it, its dist/ or public/ or a directory inside them', (t) => {
  const { base, root } = setup(t);
  // like ALIRE_ASTRO_CACHE_DIR=. after a build: a dist/ and no manifest would otherwise be "discarded"
  for (const d of [root, base, join(root, 'dist'), join(root, 'public'), join(root, 'dist/cache')]) {
    mkdirSync(d, { recursive: true });
    assert.throws(() => verifyCache(d, root), /refusing/, d);
    assert.throws(() => sealCache(d, root), /refusing/, d);
    assert.equal(readFileSync(join(root, 'dist/index.html'), 'utf8'), 'site');
    assert.equal(existsSync(join(d, MANIFEST)), false);
  }
  assert.equal(cacheDirProblem(join(root, 'node_modules/.astro'), root), null); // the default stays allowed
  assert.equal(cacheDirProblem(join(base, 'cache'), root), null);
});

test('refused: the filesystem root and the home directory', (t) => {
  const { root } = setup(t);
  assert.match(cacheDirProblem('/', root) ?? '', /filesystem root/);
  assert.match(cacheDirProblem(homedir(), root) ?? '', /home directory/);
  // through verify too, where that cannot delete anything even if the refusal were broken (no Astro entry there)
  for (const d of ['/', homedir()]) {
    if (['dist', 'incremental-build.json', MANIFEST].some((e) => existsSync(join(d, e)))) continue;
    assert.throws(() => verifyCache(d, root), /refusing/);
  }
  // a home directory given as a symlink is still recognized
  const home = join(root, '..', 'home-link');
  mkdirSync(join(root, 'src2'));
  symlinkSync(join(root, 'src2'), home);
  assert.match(cacheDirProblem(join(root, 'src2'), root, home) ?? '', /home directory/);
});

test('verify: the manifest records the palette-preview flag; a cache sealed with the other flag value is discarded', (t) => {
  for (const preview of [false, true]) {
    const { root, dir } = setup(t);
    sealCache(dir, root, preview);
    assert.equal(JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8')).preview, preview);
    assert.equal(verifyCache(dir, root, preview), null);
    assert.ok(existsSync(join(dir, 'dist/crates/a.html')));
    assert.match(verifyCache(dir, root, !preview) ?? '', /PUBLIC_PALETTE_PREVIEW/);
    discarded(dir);
  }
});

test('verify: a manifest without the flag (format version 1, before the flag was in the cache identity) is discarded', (t) => {
  for (const preview of [false, true]) {
    const { root, dir } = setup(t);
    const { files } = JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8'));
    writeFileSync(join(dir, MANIFEST), JSON.stringify({ version: 1, files }) + '\n'); // intact files, old format
    assert.match(verifyCache(dir, root, preview) ?? '', /no palette-preview flag/);
    discarded(dir);
  }
});

// R3-1: SITE_URL decides the badges and which absolute links are external on every page, and is in no page cacheKey: it is part of
// the cache identity like the palette-preview flag.
test('verify: the manifest records SITE_URL; a cache sealed with another SITE_URL (or set vs unset) is discarded', (t) => {
  const A = 'https://a.example/alire/';
  const B = 'https://b.example/';
  for (const [sealed, now] of [[A, B], [null, A], [A, null]] as const) {
    const { root, dir } = setup(t);
    sealCache(dir, root, false, sealed);
    assert.equal(JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8')).site, sealed);
    assert.equal(verifyCache(dir, root, false, sealed), null);
    assert.ok(existsSync(join(dir, 'dist/crates/a.html')));
    assert.match(verifyCache(dir, root, false, now) ?? '', /SITE_URL/);
    discarded(dir);
  }
});

test('verify: a manifest without SITE_URL (format version 2, before it was in the cache identity) is discarded', (t) => {
  const { root, dir } = setup(t);
  const { files } = JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8'));
  writeFileSync(join(dir, MANIFEST), JSON.stringify({ version: 2, preview: false, files }) + '\n'); // intact files, old format
  assert.match(verifyCache(dir, root, false, null) ?? '', /no SITE_URL/);
  discarded(dir);
});
