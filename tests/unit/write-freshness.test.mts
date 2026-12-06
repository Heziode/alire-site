// D-J44: the footer freshness is a placeholder at render time, filled after astro build from meta.json (scripts/write-freshness.mjs).
// The filled footer must be what Base.astro rendered before (D15 markup, tests/support/volatile.mjs), exactly once per footer page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FRESHNESS_PLACEHOLDER, fillFreshness, freshnessParagraph, writeFreshness } from '../../scripts/write-freshness.mjs';
import { normalizeVolatile } from '../support/volatile.mjs';

const META = { built_at: '2026-12-06T19:18:48Z', index_synced_at: '2026-12-06T17:51:59Z', index_commit: 'a690a2df10ef1a5bd8bc613eeb768e65873bac97' };
const LINK = 'inline-block py-0.5 underline hover:underline hover:decoration-primary hover:decoration-2';
// The footer paragraph of a page built before D-J44 (dist/crates/hal.html of build e33d981), byte for byte.
const BEFORE = `<p data-freshness>Index synced <time datetime="2026-12-06T17:51:59Z" data-volatile="synced">2026-12-06T17:51:59Z</time> (<a class="${LINK}" href="https://github.com/alire-project/alire-index/commit/a690a2df10ef1a5bd8bc613eeb768e65873bac97">a690a2d</a>) · built <time datetime="2026-12-06T19:18:48Z" data-volatile="built">2026-12-06T19:18:48Z</time></p>`;
const page = (p: string) => `<!DOCTYPE html><html><head></head><body><main>x</main><footer class="f"><div>${p}<p><a href="../status.html">Status</a></p></div></footer></body></html>`;
const PLACEHOLDER_PAGE = page(`<p data-freshness>${FRESHNESS_PLACEHOLDER}</p>`);

test('freshnessParagraph: byte-identical to the pre-D-J44 footer; "Index sync time unknown" without a sync time', () => {
  assert.equal(freshnessParagraph(META), BEFORE);
  const unknown = freshnessParagraph({ ...META, index_synced_at: null });
  assert.ok(unknown.startsWith('<p data-freshness>Index sync time unknown (<a '));
  const n = normalizeVolatile(page(unknown));
  assert.deepEqual([n.built, n.synced], [1, 0]);
});

test('freshnessParagraph: refuses malformed meta values (nothing is escaped, so nothing unexpected is written)', () => {
  for (const bad of [{ built_at: undefined }, { built_at: '2026-12-06 19:18:48' }, { built_at: '<b>' }, { index_synced_at: '' }, { index_synced_at: 'x"' },
    { index_commit: null }, { index_commit: 'ABC' }, { index_commit: 'a6"><script>' }, { index_commit: 'abc' }]) {
    assert.throws(() => freshnessParagraph({ ...META, ...bad }), /meta\.json/, JSON.stringify(bad));
  }
  assert.throws(() => freshnessParagraph(null), /built_at/);
});

test('fillFreshness: exactly one placeholder per footer page is replaced; the result passes the strict D15 normalizer', () => {
  const out = fillFreshness(PLACEHOLDER_PAGE, freshnessParagraph(META));
  assert.equal(out, page(BEFORE));
  assert.ok(!out.includes(FRESHNESS_PLACEHOLDER));
  const n = normalizeVolatile(out);
  assert.deepEqual([n.footer, n.built, n.synced], [true, 1, 1]);
});

test('fillFreshness: idempotent (a second run over the same build is a no-op), but another build\'s values are refused', () => {
  const p = freshnessParagraph(META);
  const once = fillFreshness(PLACEHOLDER_PAGE, p);
  assert.equal(fillFreshness(once, p), once);
  assert.throws(() => fillFreshness(once, freshnessParagraph({ ...META, built_at: '2026-12-07T00:00:00Z' })), /no freshness placeholder/);
});

test('fillFreshness: pages without a footer are left alone; every anomaly fails loudly', () => {
  const p = freshnessParagraph(META);
  const stub = '<!doctype html><html><head><meta http-equiv="refresh" content="0; url=../x.html"></head><body></body></html>';
  assert.equal(fillFreshness(stub, p), stub);
  const cases: [string, RegExp][] = [
    [stub.replace('<body>', `<body>${FRESHNESS_PLACEHOLDER}`), /without <footer>/],
    [page('<p data-freshness>Index synced</p>'), /no freshness placeholder/],
    [page(`<p data-freshness>${FRESHNESS_PLACEHOLDER}</p><p data-freshness>${FRESHNESS_PLACEHOLDER}</p>`), /found 2 placeholder/],
    [page(`<p>${FRESHNESS_PLACEHOLDER}</p>`), /exactly once/],
    [PLACEHOLDER_PAGE.replace('<main>x</main>', `<main>${FRESHNESS_PLACEHOLDER}</main>`), /found 2 placeholder/],
    [PLACEHOLDER_PAGE.replace('<main>x</main>', `<main><p data-freshness>${FRESHNESS_PLACEHOLDER}</p></main>`).replace(`<p data-freshness>${FRESHNESS_PLACEHOLDER}</p><p><a`, '<p><a'), /exactly once/],
    [PLACEHOLDER_PAGE + '<footer></footer>', /2 <footer>/],
    [PLACEHOLDER_PAGE.replace('</footer>', ''), /unterminated/],
  ];
  for (const [html, re] of cases) assert.throws(() => fillFreshness(html, p), re, html);
});

test('writeFreshness: fills every footer page of a dist from its meta.json, fails naming the page, refuses a dist without footer', async () => {
  const dist = mkdtempSync(join(tmpdir(), 'freshness-'));
  try {
    mkdirSync(join(dist, 'api/v1'), { recursive: true });
    mkdirSync(join(dist, 'crates/x'), { recursive: true });
    writeFileSync(join(dist, 'api/v1/meta.json'), JSON.stringify(META));
    writeFileSync(join(dist, 'index.html'), PLACEHOLDER_PAGE);
    writeFileSync(join(dist, 'crates/x.html'), PLACEHOLDER_PAGE);
    writeFileSync(join(dist, 'crates/x/index.html'), '<!doctype html><title>stub</title>');
    assert.deepEqual(await writeFreshness(dist), { pages: 2, filled: 2 });
    assert.equal(readFileSync(join(dist, 'crates/x.html'), 'utf8'), page(BEFORE));
    assert.deepEqual(await writeFreshness(dist), { pages: 2, filled: 0 }, 'second run: no-op');
    writeFileSync(join(dist, 'crates/y.html'), page('<p data-freshness>stale</p>'));
    await assert.rejects(writeFreshness(dist), /crates\/y\.html: footer has no freshness placeholder/);
    rmSync(join(dist, 'crates/y.html'));
    writeFileSync(join(dist, 'api/v1/meta.json'), JSON.stringify({ ...META, built_at: null }));
    await assert.rejects(writeFreshness(dist), /built_at/);
    const empty = mkdtempSync(join(tmpdir(), 'freshness-'));
    mkdirSync(join(empty, 'api/v1'), { recursive: true });
    writeFileSync(join(empty, 'api/v1/meta.json'), JSON.stringify(META));
    await assert.rejects(writeFreshness(empty), /no page with a <footer>/);
    rmSync(empty, { recursive: true, force: true });
  } finally { rmSync(dist, { recursive: true, force: true }); }
});

test('Base.astro renders the placeholder, never a clock or the index commit (D-J44: render output independent of the clocks)', () => {
  const base = readFileSync(new URL('../../src/layouts/Base.astro', import.meta.url), 'utf8');
  assert.match(base, /<p data-freshness>\{FRESHNESS_PLACEHOLDER\}<\/p>/);
  assert.ok(!/generated\/(freshness|index)\.json/.test(base), 'Base.astro reads no generated clock or commit');
});
