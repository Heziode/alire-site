// Strict volatile normalizer (tests/support/volatile.mjs) used by scripts/check-determinism.mjs, scripts/check-incremental.mjs and
// the legacy wall-clock test (D15, D-J45): only status.html's <section data-freshness> may hold
// <time datetime="ISO" data-volatile="synced|built">ISO</time>; every other page holds no volatile element at all.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATUS_PAGE, UNKNOWN_SYNC, UNKNOWN_SYNC_ELEMENT, equalModuloVolatile, isIsoUtc, normalizeVolatile } from '../support/volatile.mjs';

const A = '2026-12-05T10:00:00Z';
const B = '2027-01-02T03:04:05Z';
const S = { status: true };
const t = (kind: string, iso: string) => `<time datetime="${iso}" data-volatile="${kind}">${iso}</time>`;
const section = (inner: string) => `<section data-freshness aria-labelledby="st-build"><h2 id="st-build">This build</h2><dl>${inner}</dl></section>`;
const synced = (s: string, b: string) => `<dt>Built</dt><dd>${t('built', b)}</dd><dt>Index synced</dt><dd>${t('synced', s)}</dd>`;
const unknown = (b: string) => `<dt>Built</dt><dd>${t('built', b)}</dd><dt>Index synced</dt><dd><span ${UNKNOWN_SYNC}>unknown</span></dd>`;
const footer = '<footer><p>Data freshness and build information: <a href="status.html">Site status</a></p></footer>';
const page = (main: string, foot = footer) => `<!doctype html><html><body><main>${main}</main>${foot}</body></html>`;

test('isIsoUtc: YYYY-MM-DDTHH:MM:SSZ real instants only', () => {
  for (const s of [A, B, '2000-02-29T23:59:59Z']) assert.ok(isIsoUtc(s), s);
  for (const s of ['2026-13-01T00:00:00Z', '2026-02-30T00:00:00Z', '2026-12-05T25:00:00Z', '2026-12-05T10:00:00.000Z',
    '2026-12-05T10:00:00+00:00', '2026-12-05 10:00:00Z', '2026-12-05', 'unknown', '']) assert.ok(!isIsoUtc(s), s);
});

test('positive: synced + built in the status section are normalized (kind kept); everything else compared byte for byte', () => {
  assert.equal(STATUS_PAGE, 'status.html');
  const n = normalizeVolatile(page(section(synced(A, A))), S);
  assert.deepEqual([n.count, n.built, n.synced], [2, 1, 1]);
  assert.ok(!n.html.includes(A));
  assert.ok(n.html.includes('<time data-volatile="synced"></time>') && n.html.includes('<time data-volatile="built"></time>'));
  assert.ok(equalModuloVolatile(page(section(synced(A, A))), page(section(synced(B, B))), S));
  assert.ok(equalModuloVolatile(page(section(unknown(A))), page(section(unknown(B))), S), '"unknown" sync form');
  assert.ok(!equalModuloVolatile(page(section(synced(A, A))), page(section(synced(A, A)) + '<p>!</p>'), S), 'body byte');
  assert.ok(!equalModuloVolatile(page(section(synced(A, A))), page(section(unknown(A))), S), 'losing the synced element is a difference');
  assert.ok(!equalModuloVolatile(page(section(synced(A, A) + ` ${A}`)), page(section(synced(B, B) + ` ${B}`)), S), 'a bare ISO is not volatile');
});

test('every other page: no volatile element at all (footer included), compared byte for byte', () => {
  const plain = page(`<h1>hal</h1><time datetime="${A}">${A}</time>`);
  assert.deepEqual(normalizeVolatile(plain), { html: plain, count: 0, built: 0, synced: 0 }, 'untouched');
  assert.ok(!equalModuloVolatile(plain, plain.replaceAll(A, B)), 'unmarked <time> is not normalized');
  assert.throws(() => normalizeVolatile(page('<h1>hal</h1>', `<footer><p data-freshness>built ${t('built', A)}</p></footer>`)), /data-volatile outside status\.html/);
  assert.throws(() => normalizeVolatile(page(section(synced(A, A)))), /data-volatile outside status\.html/, 'the status section on another page');
  assert.throws(() => normalizeVolatile(page('<div data-volatile="x"></div>')), /data-volatile outside status\.html/);
});

test('negative: extra, reordered or missing attribute', () => {
  assert.throws(() => normalizeVolatile(page(section(unknown(A).replace('data-volatile="built"', 'data-volatile="built" title="x"'))), S), /malformed data-volatile element in <section data-freshness>/);
  assert.throws(() => normalizeVolatile(page(section(unknown(A).replace('<time datetime', '<time class="x" datetime'))), S), /malformed data-volatile element/);
  assert.throws(() => normalizeVolatile(page(section(`<span ${UNKNOWN_SYNC}></span><time data-volatile="built" datetime="${A}">${A}</time>`)), S), /malformed data-volatile element/);
  assert.throws(() => normalizeVolatile(page(section(`<span ${UNKNOWN_SYNC}></span><time data-volatile="built">${A}</time>`)), S), /malformed data-volatile element/);
  assert.throws(() => normalizeVolatile(page(section(unknown(A).replace(`>${A}</time>`, `><b>${A}</b></time>`))), S), /malformed data-volatile element/);
});

test('negative: on status.html, a volatile element outside the section, no section, two sections', () => {
  assert.throws(() => normalizeVolatile(page(section(unknown(A)) + `<p>${t('built', A)}</p>`), S), /data-volatile outside <section data-freshness> of status\.html/);
  assert.throws(() => normalizeVolatile(page(section(unknown(A)), `<footer>${t('built', A)}</footer>`), S), /data-volatile outside <section data-freshness>/);
  assert.throws(() => normalizeVolatile(page(`<p>${t('built', A)}</p>`), S), /0 <section data-freshness> elements/);
  assert.throws(() => normalizeVolatile(page(section(unknown(A)) + section('x')), S), /2 <section data-freshness> elements/);
});

test('negative: counts — two "built", no "built", two "synced", no synced and no unknown marker, both', () => {
  assert.throws(() => normalizeVolatile(page(section(`${unknown(A)} ${t('built', A)}`)), S), /exactly one data-volatile="built".*found 2/);
  assert.throws(() => normalizeVolatile(page(section(t('synced', A))), S), /exactly one data-volatile="built".*found 0/);
  assert.throws(() => normalizeVolatile(page(section(`${synced(A, A)} ${t('synced', A)}`)), S), /at most one data-volatile="synced".*found 2/);
  assert.throws(() => normalizeVolatile(page(section(t('built', A))), S), /no data-volatile="synced" and no data-sync-unknown/);
  assert.throws(() => normalizeVolatile(page(section(`${synced(A, A)}<span ${UNKNOWN_SYNC}>unknown</span>`)), S), /both a data-volatile="synced" and a data-sync-unknown/);
  // the unknown marker counts only as the exact visible element, once: a comment, an empty or reworded span, or two of them fail
  const built = t('built', A);
  assert.throws(() => normalizeVolatile(page(section(`${built}<!-- ${UNKNOWN_SYNC} -->`)), S), /exactly one <span data-sync-unknown>unknown<\/span>.*found 0 element/);
  assert.throws(() => normalizeVolatile(page(section(`${built}<span ${UNKNOWN_SYNC}></span>`)), S), /exactly one <span data-sync-unknown>unknown<\/span>/);
  assert.throws(() => normalizeVolatile(page(section(`${built}<span ${UNKNOWN_SYNC}>never</span>`)), S), /exactly one <span data-sync-unknown>unknown<\/span>/);
  assert.throws(() => normalizeVolatile(page(section(`${built}${UNKNOWN_SYNC_ELEMENT}${UNKNOWN_SYNC_ELEMENT}`)), S), /found 2 element\(s\) and 2 marker\(s\)/);
  assert.throws(() => normalizeVolatile(page(section(`${built}${UNKNOWN_SYNC_ELEMENT}<!-- ${UNKNOWN_SYNC} -->`)), S), /found 1 element\(s\) and 2 marker\(s\)/);
  assert.equal(normalizeVolatile(page(section(`${built}${UNKNOWN_SYNC_ELEMENT}`)), S).synced, 0, 'the exact element, once, is accepted');
});

test('negative: malformed ISO, text != datetime, unknown kind', () => {
  for (const bad of ['2026-13-45T10:00:00Z', '2026-12-05T10:00:00.123Z', '2026-12-05', 'unknown', 'x']) {
    assert.throws(() => normalizeVolatile(page(section(unknown(bad))), S), /not an ISO-8601 UTC instant/, bad);
  }
  assert.throws(() => normalizeVolatile(page(section(`<span ${UNKNOWN_SYNC}></span><time datetime="${A}" data-volatile="built">${B}</time>`)), S), /differs from datetime/);
  assert.throws(() => normalizeVolatile(page(section(`${unknown(A)} ${t('deployed', A)}`)), S), /unknown data-volatile kind "deployed"/);
});
