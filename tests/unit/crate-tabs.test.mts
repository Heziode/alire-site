// Crate page redesign (D-UX1/D-UX2): the Sections jump menu reads the headings of the sanitized README / long-description, and a
// virtual dependency (gnat, provided by the toolchains) resolves to its providers instead of an old tombstone of the same name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sectionsOf } from '../../src/lib/sections.ts';
import { providersOf } from '../../src/lib/providers.ts';
import { renderMarkdown, renderReadmeMarkdown } from '../../src/lib/markdown.ts';

test('sectionsOf: author h1-h3 (demoted to h3-h5) with their prefixed ids, text collapsed, deeper levels and id-less headings skipped', () => {
  const html = renderReadmeMarkdown('# Title\n\n## Use *it*\n\n### Deep   one\n\n#### Too deep\n\ntext', 'https://github.com/o/r/blob/abc/');
  assert.deepEqual(sectionsOf(html), [
    { level: 3, id: 'user-content-title', text: 'Title' },
    { level: 4, id: 'user-content-use-it', text: 'Use it' },
    { level: 5, id: 'user-content-deep---one', text: 'Deep one' },
  ]);
  assert.deepEqual(sectionsOf('<h3>no id</h3><h2 id="x">page level</h2>'), []);
});

test('sectionsOf: a long-description gets heading ids too (one pipeline), so its Sections menu links work', () => {
  assert.deepEqual(sectionsOf(renderMarkdown('# A\n\n## B')).map((s) => s.id), ['user-content-a', 'user-content-b']);
});

test('providersOf: release `provides` (name=version) and toolchain provides, deduplicated and sorted', () => {
  const p = providersOf([
    { name: 'gnat_native', toolchain: { provides: ['gnat'] } },
    { name: 'gnat_external', toolchain: { provides: ['gnat'] }, provides: ['gnat=13.2.0'] },
    { name: 'clock_a', provides: ['a0b_time_platform=0.1.0'] },
    { name: 'plain' },
  ]);
  assert.deepEqual(p.get('gnat'), ['gnat_external', 'gnat_native']);
  assert.deepEqual(p.get('a0b_time_platform'), ['clock_a']);
  assert.equal(p.has('plain'), false);
});
