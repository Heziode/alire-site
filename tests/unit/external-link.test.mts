import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isExternalHref } from '../../src/lib/external-link.ts';
import { renderMarkdown } from '../../src/lib/markdown.ts';

const SITE = 'https://alire.ada.dev';

test('absolute same-origin URL is internal; another origin (even a lookalike) is external', () => {
  assert.equal(isExternalHref(`${SITE}/crates/foo.html`, SITE), false);
  assert.equal(isExternalHref(SITE, SITE), false);
  assert.equal(isExternalHref('https://example.org/x', SITE), true);
  assert.equal(isExternalHref('http://alire.ada.dev/x', SITE), true, 'another scheme is another origin');
  assert.equal(isExternalHref('https://alire.ada.dev.evil.test/x', SITE), true);
});

test('relative references are internal; protocol-relative //other.host is external', () => {
  for (const h of ['/crates/foo.html', 'foo.html', '../x', '#frag', 'mailto:a@b.c']) assert.equal(isExternalHref(h, SITE), false, h);
  assert.equal(isExternalHref('//other.host/a', SITE), true);
  assert.equal(isExternalHref('//alire.ada.dev/a', SITE), false, 'scheme-relative to the site itself resolves to the site origin');
});

test('without a site origin every absolute http(s) URL is external', () => {
  assert.equal(isExternalHref(`${SITE}/x`), true);
  assert.equal(isExternalHref('/x'), false);
});

test('renderMarkdown: a link to the site itself keeps no target/hint, another origin gets both', () => {
  const prev = process.env.SITE_URL;
  process.env.SITE_URL = `${SITE}/`;
  try {
    const same = renderMarkdown(`[x](${SITE}/crates/foo.html)`);
    assert.ok(!same.includes('target=') && !same.includes('data-new-tab-hint'), same);
    const other = renderMarkdown('[x](https://example.org/)');
    assert.ok(other.includes('target="_blank"') && other.includes('data-new-tab-hint'), other);
  } finally {
    if (prev === undefined) delete process.env.SITE_URL; else process.env.SITE_URL = prev;
  }
});
