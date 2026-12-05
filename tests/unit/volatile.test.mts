// Strict footer volatile normalizer (tests/support/volatile.mjs) used by scripts/check-determinism.mjs and the legacy
// wall-clock test (D15): only the footer's <time datetime="ISO" data-volatile="synced|built">ISO</time> are volatile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { equalModuloVolatile, isIsoUtc, normalizeVolatile } from '../support/volatile.mjs';

const A = '2026-12-05T10:00:00Z';
const B = '2027-01-02T03:04:05Z';
const t = (kind: string, iso: string) => `<time datetime="${iso}" data-volatile="${kind}">${iso}</time>`;
const footer = (inner: string) => `<footer class="border-t"><div><p data-freshness>${inner}</p><p><a href="x">JSON API</a></p></div></footer>`;
const synced = (s: string, b: string) => `Index synced ${t('synced', s)} (<a href="c">abc1234</a>) · built ${t('built', b)}`;
const unknown = (b: string) => `Index sync time unknown (<a href="c">abc1234</a>) · built ${t('built', b)}`;
const page = (foot: string, body = '<main><h1>hal</h1></main>') => `<!doctype html><html><body>${body}${foot}</body></html>`;

test('isIsoUtc: YYYY-MM-DDTHH:MM:SSZ real instants only', () => {
  for (const s of [A, B, '2000-02-29T23:59:59Z']) assert.ok(isIsoUtc(s), s);
  for (const s of ['2026-13-01T00:00:00Z', '2026-02-30T00:00:00Z', '2026-12-05T25:00:00Z', '2026-12-05T10:00:00.000Z',
    '2026-12-05T10:00:00+00:00', '2026-12-05 10:00:00Z', '2026-12-05', 'unknown', '']) assert.ok(!isIsoUtc(s), s);
});

test('positive: synced + built in the footer are normalized (kind kept); everything else compared byte for byte', () => {
  const n = normalizeVolatile(page(footer(synced(A, A))));
  assert.deepEqual([n.count, n.built, n.synced, n.footer], [2, 1, 1, true]);
  assert.ok(!n.html.includes(A));
  assert.ok(n.html.includes('<time data-volatile="synced"></time>') && n.html.includes('<time data-volatile="built"></time>'));
  assert.ok(equalModuloVolatile(page(footer(synced(A, A))), page(footer(synced(B, B)))));
  assert.ok(equalModuloVolatile(page(footer(unknown(A))), page(footer(unknown(B)))), '"unknown" sync form');
  assert.ok(!equalModuloVolatile(page(footer(synced(A, A))), page(footer(synced(A, A)), '<main><h1>hal!</h1></main>')), 'body byte');
  assert.ok(!equalModuloVolatile(page(footer(synced(A, A))), page(footer(unknown(A)))), 'losing the synced element is a difference');
  assert.ok(!equalModuloVolatile(page(footer(synced(A, A) + ` ${A}`)), page(footer(synced(B, B) + ` ${B}`))), 'a bare ISO in the footer is not volatile');
  const plain = page('', `<main><time datetime="${A}">${A}</time></main>`);
  assert.deepEqual(normalizeVolatile(plain), { html: plain, count: 0, built: 0, synced: 0, footer: false }, 'no footer: untouched');
  assert.ok(!equalModuloVolatile(plain, plain.replaceAll(A, B)), 'unmarked <time> is not normalized');
});

test('negative: extra, reordered or missing attribute', () => {
  assert.throws(() => normalizeVolatile(page(footer(unknown(A).replace('data-volatile="built"', 'data-volatile="built" title="x"')))), /malformed data-volatile element in <footer>/);
  assert.throws(() => normalizeVolatile(page(footer(unknown(A).replace('<time datetime', '<time class="x" datetime')))), /malformed data-volatile element/);
  assert.throws(() => normalizeVolatile(page(footer(`Index sync time unknown · built <time data-volatile="built" datetime="${A}">${A}</time>`))), /malformed data-volatile element/);
  assert.throws(() => normalizeVolatile(page(footer(`Index sync time unknown · built <time data-volatile="built">${A}</time>`))), /malformed data-volatile element/);
  assert.throws(() => normalizeVolatile(page(footer(unknown(A).replace(`>${A}</time>`, `><b>${A}</b></time>`)))), /malformed data-volatile element/);
});

test('negative: data-volatile element outside the footer (or in a page without footer)', () => {
  assert.throws(() => normalizeVolatile(page(footer(unknown(A)), `<main>${t('built', A)}</main>`)), /data-volatile outside <footer>/);
  assert.throws(() => normalizeVolatile(page(footer(unknown(A)) + `<div data-volatile="x"></div>`)), /data-volatile outside <footer>/);
  assert.throws(() => normalizeVolatile(page('', `<main>${t('built', A)}</main>`)), /data-volatile outside <footer> \(page has no footer\)/);
  assert.throws(() => normalizeVolatile(page(footer(unknown(A)) + footer('x'))), /2 <footer> elements/);
});

test('negative: counts — two "built", no "built", two "synced", no synced and no unknown text', () => {
  assert.throws(() => normalizeVolatile(page(footer(`${unknown(A)} ${t('built', A)}`))), /exactly one data-volatile="built".*found 2/);
  assert.throws(() => normalizeVolatile(page(footer(`Index synced ${t('synced', A)}`))), /exactly one data-volatile="built".*found 0/);
  assert.throws(() => normalizeVolatile(page(footer(`${synced(A, A)} ${t('synced', A)}`))), /at most one data-volatile="synced".*found 2/);
  assert.throws(() => normalizeVolatile(page(footer(`built ${t('built', A)}`))), /no data-volatile="synced" and no "Index sync time unknown"/);
});

test('negative: malformed ISO, text != datetime, unknown kind', () => {
  for (const bad of ['2026-13-45T10:00:00Z', '2026-12-05T10:00:00.123Z', '2026-12-05', 'unknown', 'x']) {
    assert.throws(() => normalizeVolatile(page(footer(unknown(bad)))), /not an ISO-8601 UTC instant/, bad);
  }
  assert.throws(() => normalizeVolatile(page(footer(`Index sync time unknown · built <time datetime="${A}" data-volatile="built">${B}</time>`))), /differs from datetime/);
  assert.throws(() => normalizeVolatile(page(footer(`${unknown(A)} ${t('deployed', A)}`))), /unknown data-volatile kind "deployed"/);
});
