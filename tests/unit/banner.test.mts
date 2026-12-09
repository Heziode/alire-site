// The sitewide staleness banner (public/assets/site.js, "Freshness" block) run in a vm sandbox with an INJECTED clock:
// no real "now", no browser, no live data. Exact boundaries: 35 h 59 min 59 s -> none, 36 h -> amber, 6 d 23 h 59 min
// 59 s -> amber, 7 d -> red. The banner reference is the built <time> of /status.html (doc 11:347, D-J45), see the file comment in site.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { root } from './helpers.mts';

const SOURCE = readFileSync(join(root, 'public/assets/site.js'), 'utf8');
const BUILT = '2026-12-01T00:00:00Z';
const BUILT_MS = Date.parse(BUILT);
const S = 1000;
const MIN = 60 * S;
const H = 60 * MIN;
const D = 24 * H;

interface Fake { attrs: Record<string, string>; textContent: string; hidden: boolean; getAttribute(n: string): string | null; setAttribute(n: string, v: string): void }
const fake = (attrs: Record<string, string> = {}, text = '', hidden = false): Fake => {
  const f: Fake = { attrs: { ...attrs }, textContent: text, hidden, getAttribute: (n) => f.attrs[n] ?? null, setAttribute: (n, v) => { f.attrs[n] = String(v); } };
  return f;
};

/** Runs site.js at the instant `now` against a status page whose "This build" section has the given <time data-volatile> elements. */
function run(now: number, times: { kind: 'built' | 'synced'; iso: string }[]) {
  const banner = fake({}, '', true);
  const els = times.map((t) => fake({ datetime: t.iso, 'data-volatile': t.kind }, t.iso));
  const document = {
    documentElement: fake({ 'data-theme': 'light' }),
    querySelectorAll: (sel: string) => (sel === '[data-freshness] time[data-volatile]' ? els : []),
    getElementById: (id: string) => (id === 'freshness-banner' ? banner : null),
    querySelector: () => null,
    addEventListener: () => {},
  };
  class FixedDate extends Date { static override now() { return now; } }
  const errors: unknown[] = [];
  const win = { scrollY: 0, addEventListener: () => {} };
  (document.documentElement as Fake & { classList?: unknown }).classList = { toggle: () => {} };
  const ctx = vm.createContext({ document, window: win, Date: FixedDate, localStorage: { getItem: () => null, setItem: () => {} }, console: { error: (...a: unknown[]) => errors.push(a) }, atob, TextDecoder, Uint8Array, Array });
  vm.runInContext(SOURCE, ctx);
  assert.deepEqual(errors, []);
  return { banner, els };
}
const at = (age: number) => run(BUILT_MS + age, [{ kind: 'built', iso: BUILT }]).banner;

test('banner: below 36 h nothing is shown (0, 1 h, 35 h 59 min 59 s)', () => {
  for (const age of [0, H, 36 * H - S]) {
    const b = at(age);
    assert.equal(b.hidden, true, `age ${age}`);
    assert.equal(b.getAttribute('data-level'), null);
    assert.equal(b.textContent, '');
  }
});

test('banner: exactly 36 h is amber, with the age in the text', () => {
  const b = at(36 * H);
  assert.equal(b.hidden, false);
  assert.equal(b.getAttribute('data-level'), 'amber');
  assert.equal(b.textContent, 'This site was last rebuilt 36 hours ago. Recent index changes may not be shown yet.');
});

test('banner: amber up to 6 d 23 h 59 min 59 s (the age text rounds to whole days from 48 h)', () => {
  const b = at(7 * D - S);
  assert.equal(b.hidden, false);
  assert.equal(b.getAttribute('data-level'), 'amber');
  assert.equal(b.textContent, 'This site was last rebuilt 7 days ago. Recent index changes may not be shown yet.');
  assert.equal(at(3 * D).getAttribute('data-level'), 'amber');
});

test('banner: exactly 7 d and later is red', () => {
  for (const [age, text] of [[7 * D, '7 days'], [8 * D, '8 days'], [400 * D, '400 days']] as const) {
    const b = at(age);
    assert.equal(b.hidden, false, text);
    assert.equal(b.getAttribute('data-level'), 'red', text);
    assert.equal(b.textContent, `This site was last rebuilt ${text} ago. Its data is stale and may no longer match the Alire index.`);
  }
});

test('banner: a built time in the future of the reader clock shows nothing (clock skew is not staleness)', () => {
  const r = run(BUILT_MS - 5 * D, [{ kind: 'built', iso: BUILT }]);
  assert.equal(r.banner.hidden, true);
  assert.equal(r.banner.getAttribute('data-level'), null);
  assert.equal(r.els[0]!.textContent, 'in the future');
});

test('banner: malformed built datetime (date only, offset, fraction, impossible date, empty): no banner, text left untouched', () => {
  for (const bad of ['2026-12-01', '2026-12-01T00:00:00+00:00', '2026-12-01T00:00:00.5Z', '2026-13-45T00:00:00Z', '']) {
    const r = run(BUILT_MS + 30 * D, [{ kind: 'built', iso: bad }]);
    assert.equal(r.banner.hidden, true, JSON.stringify(bad));
    assert.equal(r.els[0]!.textContent, bad, 'a <time> that is not RFC 3339 UTC seconds is left alone');
    assert.equal(r.els[0]!.getAttribute('title'), null);
  }
});

test('banner: no built element at all (only a synced one) -> no banner; the sync time never drives the banner', () => {
  const r = run(BUILT_MS + 30 * D, [{ kind: 'synced', iso: BUILT }]);
  assert.equal(r.banner.hidden, true);
  assert.equal(r.els[0]!.textContent, '30 days ago', 'the synced time is still rewritten to relative text');
  const both = run(BUILT_MS + 2 * H, [{ kind: 'synced', iso: '2026-01-01T00:00:00Z' }, { kind: 'built', iso: BUILT }]);
  assert.equal(both.banner.hidden, true, 'an old sync with a fresh build: no banner');
});

test('banner: the page has no banner element -> nothing thrown', () => {
  const els = [fake({ datetime: BUILT, 'data-volatile': 'built' }, BUILT)];
  const documentElement = Object.assign(fake(), { classList: { toggle: () => {} } });
  const document = { documentElement, querySelectorAll: (s: string) => (s === '[data-freshness] time[data-volatile]' ? els : []), getElementById: () => null, querySelector: () => null, addEventListener: () => {} };
  class FixedDate extends Date { static override now() { return BUILT_MS + 9 * D; } }
  vm.runInContext(SOURCE, vm.createContext({ document, window: { scrollY: 0, addEventListener: () => {} }, Date: FixedDate, localStorage: { getItem: () => null, setItem: () => {} }, atob, TextDecoder, Uint8Array, Array }));
  assert.equal(els[0]!.textContent, '9 days ago');
});

// Header wordmark fold (same script): two discrete states with hysteresis — fold above 8 px, unfold only at the real
// top (scrollY <= 0, negative overscroll included); in between the current state is kept. Applied at load and on scroll.
function foldHarness(initialY: number) {
  const classes = new Set<string>();
  let onScroll: (() => void) | undefined;
  let passive: unknown;
  const win = { scrollY: initialY, addEventListener: (t: string, f: () => void, o: unknown) => { if (t === 'scroll') { onScroll = f; passive = o; } } };
  const documentElement = { getAttribute: () => 'light', setAttribute: () => {}, classList: { toggle: (c: string, on: boolean) => { if (on) classes.add(c); else classes.delete(c); } } };
  const document = { documentElement, querySelectorAll: () => [], getElementById: () => null, querySelector: () => null, addEventListener: () => {} };
  const ctx = vm.createContext({ document, window: win, Date, localStorage: { getItem: () => null, setItem: () => {} }, console, atob, TextDecoder, Uint8Array, Array });
  vm.runInContext(SOURCE, ctx);
  const scroll = (y: number) => { win.scrollY = y; onScroll!(); return classes.has('wm-folded'); };
  return { classes, scroll, passive: passive as { passive: boolean } };
}

test('wordmark fold: folds above 8 px, unfolds only at the real top (hysteresis), passive listener', () => {
  const h = foldHarness(0);
  assert.deepEqual([...h.classes], [], 'top: alire');
  assert.equal(h.passive.passive, true);
  for (const [y, folded] of [[8, false], [4, false], [9, true], [60, true], [300, true], [4, true], [8, true], [1, true], [0, false]] as const) {
    assert.equal(h.scroll(y), folded, `scrollY ${y}`);
  }
});

test('wordmark fold: jitter between 7 and 9 px after folding never unfolds; negative overscroll counts as the top', () => {
  const h = foldHarness(0);
  assert.equal(h.scroll(300), true);
  for (let i = 0; i < 10; i++) {
    assert.equal(h.scroll(7), true, `jitter ${i} at 7`);
    assert.equal(h.scroll(9), true, `jitter ${i} at 9`);
  }
  assert.equal(h.scroll(-12), false, 'overscroll above the top: alire');
});

test('wordmark fold: state at load — mid-page is folded, at the top is alire', () => {
  assert.deepEqual([...foldHarness(500).classes], ['wm-folded']);
  assert.deepEqual([...foldHarness(0).classes], []);
});
