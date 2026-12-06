// Long-description images (Q2 decision, amended by L6 / D-J28): an image of a forge host (src/lib/readme-forges.ts) is shown, any other
// off-origin image becomes a plain link (tools/check-third-party.mjs allows plain <a href>). The forge cases are in long-description.test.mts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../../src/lib/markdown.ts';

const REL = 'rel="nofollow ugc noopener noreferrer"';

test('shields.io badge becomes a link labelled with its alt text', () => {
  const html = renderMarkdown('![build](https://img.shields.io/endpoint?url=https://porion.vacs.fr/x/badges/build.json)');
  assert.equal(html, `<p><a href="https://img.shields.io/endpoint?url=https://porion.vacs.fr/x/badges/build.json" ${REL}>build</a></p>`);
});

test('readthedocs badge becomes a link', () => {
  const html = renderMarkdown('![Documentation Status](https://readthedocs.org/projects/ada-util/badge/?version=latest)');
  assert.ok(!html.includes('<img'));
  assert.match(html, /<a href="https:\/\/readthedocs\.org\/projects\/ada-util\/badge\/\?version=latest" rel="nofollow ugc noopener noreferrer">Documentation Status<\/a>/);
});

test('image with empty alt is labelled "image"; protocol-relative and http URLs are treated as off-origin', () => {
  assert.match(renderMarkdown('![](https://example.org/a.png)'), />image<\/a>/);
  assert.match(renderMarkdown('![x](//cdn.example.org/a.png)'), /<a href="https:\/\/cdn\.example\.org\/a\.png"[^>]*>x<\/a>/); // scheme-relative = https on this site (L6: was kept as written)
  assert.match(renderMarkdown('![x](http://example.org/a.png)'), /<a href="http:\/\/example\.org\/a\.png"/);
  assert.ok(!renderMarkdown('![x](//cdn.example.org/a.png)').includes('<img'));
});

test('relative image without a forge origin is its label as text (L6: was kept as a same-origin <img>)', () => {
  assert.equal(renderMarkdown('![logo](docs/logo.png)'), '<p>logo</p>');
});

test('image inside a link: label text only, no nested anchors; the outer link survives', () => {
  const html = renderMarkdown('[![CI](https://img.shields.io/x.svg)](https://example.org/ci)');
  assert.equal(html, `<p><a href="https://example.org/ci" ${REL}>CI</a></p>`);
});

test('image without a usable src (data: URL dropped by the sanitizer) leaves no <img>', () => {
  const html = renderMarkdown('![pic](data:image/png;base64,AAAA)');
  assert.ok(!html.includes('<img') && !html.includes('data:'), html);
});

test('plain text and ordinary links are untouched', () => {
  assert.equal(renderMarkdown('hello [site](https://example.org)'), `<p>hello <a href="https://example.org" ${REL}>site</a></p>`);
});
