// Long-description images (Q2 decision, amended by L6 / D-J28 and owner feedback 2026-12-09 #3): an image of a forge or badge host
// (src/lib/readme-forges.ts) is shown, any other off-origin image becomes a plain link (tools/check-third-party.mjs allows plain <a href>).
// The forge cases are in long-description.test.mts. A link to another origin opens in a new tab with a visually hidden hint (#2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../../src/lib/markdown.ts';

const EXT = 'rel="nofollow ugc noopener noreferrer" target="_blank"';
const HINT = '<span class="sr-only" data-new-tab-hint=""> (opens in a new tab)</span>';
const IMG = 'loading="lazy" decoding="async" referrerpolicy="no-referrer"';

test('#3 shields.io badge is an <img> with its alt text (no longer a link)', () => {
  const html = renderMarkdown('![build](https://img.shields.io/endpoint?url=https://porion.vacs.fr/x/badges/build.json)');
  assert.equal(html, `<p><img src="https://img.shields.io/endpoint?url=https://porion.vacs.fr/x/badges/build.json" alt="build" ${IMG}></p>`);
});

test('#3 readthedocs, gitter, REUSE, codecov, badgen badges are images; an http:// badge URL is upgraded to https', () => {
  for (const src of ['https://readthedocs.org/projects/ada-util/badge/?version=latest', 'https://badges.gitter.im/x/y.svg', 'https://api.reuse.software/badge/github.com/o/r', 'https://codecov.io/gh/o/r/branch/main/graph/badge.svg', 'https://badgen.net/badge/a/b']) {
    const html = renderMarkdown(`![Status](${src})`);
    assert.ok(html.startsWith('<p><img src="') && html.includes('alt="Status"') && !html.includes('<a '), html);
  }
  assert.equal(renderMarkdown('![v](http://img.shields.io/a.svg)'), `<p><img src="https://img.shields.io/a.svg" alt="v" ${IMG}></p>`);
});

test('a badge host lookalike or another host stays a link', () => {
  for (const src of ['https://img.shields.io.evil.example/a.svg', 'https://evil.example/img.shields.io/a.svg', 'https://www.img.shields.io/a.svg', 'https://img.shields.io:8443/a.svg']) {
    assert.ok(!renderMarkdown(`![b](${src})`).includes('<img'), src);
  }
});

test('image with empty alt is labelled "image"; protocol-relative and http URLs are treated as off-origin', () => {
  assert.match(renderMarkdown('![](https://example.org/a.png)'), />image<span class="sr-only"/);
  assert.match(renderMarkdown('![x](//cdn.example.org/a.png)'), /<a href="https:\/\/cdn\.example\.org\/a\.png"[^>]*>x<span/); // scheme-relative = https on this site (L6: was kept as written)
  assert.match(renderMarkdown('![x](http://example.org/a.png)'), /<a href="http:\/\/example\.org\/a\.png"/);
  assert.ok(!renderMarkdown('![x](//cdn.example.org/a.png)').includes('<img'));
});

test('relative image without a forge origin is its label as text (L6: was kept as a same-origin <img>)', () => {
  assert.equal(renderMarkdown('![logo](docs/logo.png)'), '<p>logo</p>');
});

test('a clickable badge: the badge image inside the outer link, which opens in a new tab', () => {
  const html = renderMarkdown('[![CI](https://img.shields.io/x.svg)](https://example.org/ci)');
  assert.equal(html, `<p><a href="https://example.org/ci" ${EXT}><img src="https://img.shields.io/x.svg" alt="CI" ${IMG}>${HINT}</a></p>`);
});

test('image of another host inside a link: label text only, no nested anchors; the outer link survives', () => {
  const html = renderMarkdown('[![CI](https://ci.example.org/x.svg)](https://example.org/ci)');
  assert.equal(html, `<p><a href="https://example.org/ci" ${EXT}>CI${HINT}</a></p>`);
});

test('image without a usable src (data: URL dropped by the sanitizer) leaves no <img>', () => {
  const html = renderMarkdown('![pic](data:image/png;base64,AAAA)');
  assert.ok(!html.includes('<img') && !html.includes('data:'), html);
});

test('#2 an ordinary external link opens in a new tab with the hidden hint; an in-page link does not', () => {
  assert.equal(renderMarkdown('hello [site](https://example.org)'), `<p>hello <a href="https://example.org" ${EXT}>site${HINT}</a></p>`);
  assert.equal(renderMarkdown('[f](#x)'), '<p><a href="#user-content-x" rel="nofollow ugc noopener noreferrer">f</a></p>');
});
