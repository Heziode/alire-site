// Long-description images (Q2 decision): the rendered HTML never contains an off-origin <img>; remote images become
// plain links (tools/check-third-party.mjs allows plain <a href>).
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
  assert.match(renderMarkdown('![x](//cdn.example.org/a.png)'), /<a href="\/\/cdn\.example\.org\/a\.png"[^>]*>x<\/a>/);
  assert.match(renderMarkdown('![x](http://example.org/a.png)'), /<a href="http:\/\/example\.org\/a\.png"/);
  assert.ok(!renderMarkdown('![x](//cdn.example.org/a.png)').includes('<img'));
});

test('relative image is kept (same origin)', () => {
  assert.equal(renderMarkdown('![logo](docs/logo.png)'), '<p><img src="docs/logo.png" alt="logo"></p>');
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
