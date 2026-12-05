// Legacy URL contract (invariant c) + zero-framework-JS on crate pages + no plaintext emails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dist = join(root, 'dist');
const index = JSON.parse(readFileSync(join(dist, 'api/v1/index.json'), 'utf8')) as { crates: { name: string }[] };
const names = index.crates.map((c) => c.name);

function* walk(dir: string): Generator<string> {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

test('index lists crates', () => assert.ok(names.length > 100, `only ${names.length} crates`));

test('every crate has /crates/<name>.html and /badges/<name>.json', () => {
  const missing = names.filter((n) => !existsSync(join(dist, 'crates', `${n}.html`)) || !existsSync(join(dist, 'badges', `${n}.json`)));
  assert.deepEqual(missing, []);
});

test('badge fixtures are byte-identical to dist output', () => {
  const dir = join(root, 'tests/fixtures/badges');
  const fixtures = readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert.ok(fixtures.length >= 5);
  for (const f of fixtures) {
    assert.ok(readFileSync(join(dir, f)).equals(readFileSync(join(dist, 'badges', f))), `${f} differs`);
  }
});

test('no plaintext email address in dist html/json', () => {
  const re = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
  const hits: string[] = [];
  for (const f of walk(dist)) {
    if (!/\.(html|json)$/.test(f)) continue;
    for (const m of readFileSync(f, 'utf8').matchAll(re)) hits.push(`${f.slice(dist.length + 1)}: ${m[0]}`);
  }
  // Reported, never exempted silently: any hit fails the gate.
  assert.deepEqual(hits.slice(0, 50), []);
});

test('crate pages ship zero framework JS (only assets/site.js + inline theme script)', () => {
  const dir = join(dist, 'crates');
  const pages = readdirSync(dir).filter((f) => f.endsWith('.html'));
  assert.ok(pages.length > 100);
  const bad: string[] = [];
  for (const p of pages) {
    const html = readFileSync(join(dir, p), 'utf8');
    if (html.includes('<astro-island')) bad.push(`${p}: astro-island`);
    for (const m of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)) {
      if (!/^(\.\.\/)?assets\/site\.js$/.test(m[1])) bad.push(`${p}: script src=${m[1]}`);
    }
    if (/_astro\/[^"']*\.js/.test(html)) bad.push(`${p}: references _astro js`);
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)].length;
    if (inline !== 1) bad.push(`${p}: ${inline} inline scripts (expected only the theme init)`);
  }
  assert.deepEqual(bad.slice(0, 20), []);
});
