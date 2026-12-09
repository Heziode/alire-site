// Relative dates (D-J33): public/assets/site.js run in a vm sandbox with an injected clock, exact phrases at the boundaries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { root } from './helpers.mts';

const SOURCE = readFileSync(join(root, 'public/assets/site.js'), 'utf8');
const NOW = Date.parse('2026-12-06T12:00:00Z');
const S = 1000, MIN = 60 * S, H = 60 * MIN, D = 24 * H;

interface Fake { attrs: Record<string, string>; textContent: string; hidden: boolean; className?: string; after?: Fake; getAttribute(n: string): string | null; setAttribute(n: string, v: string): void }
const fake = (attrs: Record<string, string>, text: string): Fake => {
  const f: Fake & { insertAdjacentElement(where: string, el: Fake): void } = { attrs: { ...attrs }, textContent: text, hidden: false, insertAdjacentElement: (_w, el) => { f.after = el; }, getAttribute: (n) => f.attrs[n] ?? null, setAttribute: (n, v) => { f.attrs[n] = String(v); } };
  return f;
};

function run(iso: string, text = 'ABS', extra: Record<string, string> = {}) {
  const el = fake({ datetime: iso, title: 'TITLE', 'data-relative': '', ...extra }, text);
  const other = fake({ datetime: iso, title: 'TITLE' }, text); // a <time> without the marker is never in the selection
  const document = {
    documentElement: fake({ 'data-theme': 'light' }),
    createElement: () => fake({}, ''), querySelectorAll: (sel: string) => (sel === 'time[data-relative]' ? [el] : []),
    getElementById: () => null, querySelector: () => null, addEventListener: () => {},
  };
  (document.documentElement as Fake & { classList?: unknown }).classList = { toggle: () => {} };
  class FixedDate extends Date { static override now() { return NOW; } }
  const ctx = vm.createContext({ document, window: { scrollY: 0, addEventListener: () => {} }, Date: FixedDate, localStorage: { getItem: () => null, setItem: () => {} }, console, atob, TextDecoder, Uint8Array, Array });
  vm.runInContext(SOURCE, ctx);
  return { el, other };
}
const ago = (ms: number) => run(new Date(NOW - ms).toISOString().replace('.000Z', 'Z')).el;

test('relative text at exact boundaries; the title is kept', () => {
  const want: [number, string][] = [
    [0, 'just now'], [59 * S, 'just now'], [60 * S, '1 minute ago'], [59 * MIN + 59 * S, '59 minutes ago'], [H, '1 hour ago'],
    [23 * H + 59 * MIN, '23 hours ago'], [D, '1 day ago'], [3 * D, '3 days ago'], [29 * D, '29 days ago'], [30 * D, '1 month ago'],
    [60 * D, '1 month ago'], [61 * D, '2 months ago'], [364 * D, '11 months ago'], [365 * D, '1 year ago'], [800 * D, '2 years ago'],
  ];
  for (const [age, text] of want) {
    const el = ago(age);
    assert.equal(el.textContent, text, `age ${age}`);
    assert.equal(el.getAttribute('title'), 'TITLE');
  }
});

test('future instants: within a minute "just now", beyond "in ..."', () => {
  assert.equal(run('2026-12-06T12:00:30Z').el.textContent, 'just now');
  assert.equal(run('2026-12-09T12:00:00Z').el.textContent, 'in 3 days');
});

test('date-only datetime is read as the UTC day', () => {
  assert.equal(run('2026-12-03').el.textContent, '3 days ago'); // 12-03T00:00Z to 12-06T12:00Z = 3.5 days
});

test('leap day is a real day', () => {
  assert.equal(run('2024-02-29').el.textContent, '2 years ago');
});

test('offset instant (the git dates of the index) is read as that instant', () => {
  assert.equal(run('2026-12-03T13:00:00+01:00').el.textContent, '3 days ago'); // = 12-03T12:00Z
  assert.equal(run('2026-12-06T11:00:00-01:00').el.textContent, 'just now'); // = 12-06T12:00Z
});

test('invalid datetime: the absolute text is left untouched; unmarked <time> never changes', () => {
  for (const bad of ['', 'soon', '2026-12-05T10:00:00.5Z', '2026-12-05T10:00:00+24:00', '2026-12-05T10:00:00+01:60', '2026-13-45',
    // calendar-impossible: Date.parse/Date.UTC would normalise these to another instant (2026-02-30 -> March 2)
    '2026-02-30', '2025-02-29', '2026-04-31', '2026-02-30T10:00:00Z', '2026-02-30T10:00:00+01:00', '2026-12-05T24:00:00Z', '2026-12-05T10:60:00Z', '2026-12-05T10:00:60Z', '2026-00-10']) assert.equal(run(bad).el.textContent, 'ABS', bad);
  assert.equal(run('2026-12-05T12:00:00Z').other.textContent, 'ABS');
});

test('owner decision 1: the exact UTC day is added after the relative text (a sibling, so <time> keeps its own text, datetime and title)', () => {
  const { el } = run('2026-12-03T13:00:00+01:00');
  assert.equal(el.textContent, '3 days ago');
  assert.equal(el.after?.textContent, ' (2026-12-03)');
  assert.equal(el.after?.className, 'exact-date text-muted-foreground');
  assert.equal(el.getAttribute('datetime'), '2026-12-03T13:00:00+01:00');
  assert.equal(run('2026-12-03').el.after?.textContent, ' (2026-12-03)');
  assert.equal(run('soon').el.after, undefined, 'an unparsable datetime is left untouched, with no extra day');
});
