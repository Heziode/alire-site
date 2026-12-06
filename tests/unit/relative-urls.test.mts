import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error plain .mjs integration
import { absolutize, relativize, rewriteHtml, rewriteCssText, rewriteSrcset } from '../../src/integrations/relative-urls.mjs';

test('relativize: depth, query, fragment, dir targets', () => {
  assert.equal(relativize('/_astro/a.css', ''), './_astro/a.css');
  assert.equal(relativize('/_astro/a.css', 'crates'), '../_astro/a.css');
  assert.equal(relativize('/crates.html?q=%23spark', 'crates'), '../crates.html?q=%23spark');
  assert.equal(relativize('/x#frag', 'a/b'), '../../x#frag');
  assert.equal(relativize('/', ''), './');
  assert.equal(relativize('/', 'crates'), '../');
  assert.equal(relativize('/crates/', 'crates'), './');
});

test('relativize leaves non-root-absolute URLs alone', () => {
  for (const u of ['//cdn.example/x.js', 'https://a.b/c', '#frag', '?q=1', './x', '../y', 'mailto:a@b.c', 'data:image/png;base64,AA']) {
    assert.equal(relativize(u, 'crates'), u);
  }
});

test('attributes: href/src/action/poster/data', () => {
  const html = '<a href="/crates.html">x</a><img src="/a/b.png"><form action="/s"></form><video poster="/p.jpg"></video><object data="/d.svg"></object>';
  assert.equal(
    rewriteHtml(html, 'crates/hal.html'),
    '<a href="../crates.html">x</a><img src="../a/b.png"><form action="../s"></form><video poster="../p.jpg"></video><object data="../d.svg"></object>',
  );
});

test('srcset: every candidate, descriptors preserved', () => {
  assert.equal(rewriteSrcset('/a.webp 1x, /b.webp 2x,/c.webp 3x', 'x'), '../a.webp 1x, ../b.webp 2x,../c.webp 3x');
  assert.equal(rewriteSrcset('/a.webp 480w, https://cdn/x.webp 800w', ''), './a.webp 480w, https://cdn/x.webp 800w');
  assert.equal(
    rewriteHtml('<img srcset="/a.webp 1x, /b.webp 2x"><link rel=preload as=image imagesrcset="/i.webp 1x, /j.webp 2x">', 'a/b/c.html'),
    '<img srcset="../../a.webp 1x, ../../b.webp 2x"><link rel=preload as=image imagesrcset="../../i.webp 1x, ../../j.webp 2x">',
  );
});

test('inline style url() and <style> blocks', () => {
  assert.equal(
    rewriteHtml('<div style="background:url(/_astro/a.png)"></div>', 'crates/hal.html'),
    '<div style="background:url(../_astro/a.png)"></div>',
  );
  assert.equal(
    rewriteHtml('<style>@font-face{src:url("/_astro/f.woff2")}</style>', 'index.html'),
    '<style>@font-face{src:url("./_astro/f.woff2")}</style>',
  );
});

test('css files: url(), quoted, data: and external untouched', () => {
  const css = '@font-face{src:url(/_astro/f.woff2) format("woff2"),url("/_astro/f.woff"),url(data:font/woff;base64,AA),url(https://x/y.woff)}@import "/_astro/o.css";';
  assert.equal(
    rewriteCssText(css, '_astro'),
    '@font-face{src:url(./f.woff2) format("woff2"),url("./f.woff"),url(data:font/woff;base64,AA),url(https://x/y.woff)}@import "./o.css";',
  );
});

test('astro-island attributes are page-relative with ./ prefix (import() rejects bare specifiers)', () => {
  const html = '<astro-island uid="u" component-url="/_astro/C.js" renderer-url="/_astro/client.js" before-hydration-url="/_astro/bh.js" props="{&quot;indexUrl&quot;:[0,&quot;./api/v1/search-index.json&quot;]}"></astro-island>';
  assert.equal(
    rewriteHtml(html, 'crates.html'),
    '<astro-island uid="u" component-url="./_astro/C.js" renderer-url="./_astro/client.js" before-hydration-url="./_astro/bh.js" props="{&quot;indexUrl&quot;:[0,&quot;./api/v1/search-index.json&quot;]}"></astro-island>',
  );
});

test('untouched: //cdn, https, #frag, ?q= preserved, text/code/pre/script content', () => {
  const same = '<a href="//cdn.example/x.js">a</a><a href="https://e.org/x">b</a><a href="#top">c</a><a href="?q=1">d</a>';
  assert.equal(rewriteHtml(same, 'crates/x.html'), same);
  assert.equal(rewriteHtml('<a href="/c.html?q=%23a%20%23b#r">x</a>', 'crates/x.html'), '<a href="../c.html?q=%23a%20%23b#r">x</a>');
  const user = '<div data-user-content><p>see /x and href="/y"</p><code>/x</code><pre>src="/z"\n/a/b</pre></div><script>var u="/_astro/a.js";</script>';
  assert.equal(rewriteHtml(user, 'crates/x.html'), user);
});

test('single-quoted and unquoted attributes', () => {
  assert.equal(rewriteHtml("<a href='/a'>x</a><a href=/b>y</a>", 'c/d.html'), "<a href='../a'>x</a><a href=../b>y</a>");
});

test('data-user-content subtrees are skipped entirely (links, imgs, nested), siblings still rewritten', () => {
  const html = '<a href="/a">x</a><div data-user-content><p><a href="/foo">f</a><img src="/i.png" srcset="/i.png 1x"><span style="background:url(/b.png)"></span></p></div><a href="/z">z</a>';
  assert.equal(
    rewriteHtml(html, 'crates/x.html'),
    '<a href="../a">x</a><div data-user-content><p><a href="/foo">f</a><img src="/i.png" srcset="/i.png 1x"><span style="background:url(/b.png)"></span></p></div><a href="../z">z</a>',
  );
});

// 404.html is served at any depth: with a known public base (SITE_URL path) its URLs are root-absolute under it; without, page-relative.
test('404.html: internal URLs root-absolute under the SITE_URL path (GitHub Pages subpath and root), others unchanged', () => {
  const html = '<link rel="stylesheet" href="/_astro/a.css"><link rel="icon" href="./favicon.svg"><script src="./assets/site.js" defer></script>'
    + '<a href="./">home</a><a href="./crates.html?q=%23x#r">list</a><a href="https://github.com/x">gh</a><a href="#main">skip</a>'
    + '<form action="./search.html" data-search-index="./api/v1/search-minisearch.json" data-search-base="./" data-search-module="header-search.X.js"></form>';
  assert.equal(
    rewriteHtml(html, '404.html', '/alire-site/'),
    '<link rel="stylesheet" href="/alire-site/_astro/a.css"><link rel="icon" href="/alire-site/favicon.svg"><script src="/alire-site/assets/site.js" defer></script>'
      + '<a href="/alire-site/">home</a><a href="/alire-site/crates.html?q=%23x#r">list</a><a href="https://github.com/x">gh</a><a href="#main">skip</a>'
      + '<form action="/alire-site/search.html" data-search-index="/alire-site/api/v1/search-minisearch.json" data-search-base="/alire-site/" data-search-module="header-search.X.js"></form>',
  );
  assert.equal(rewriteHtml('<a href="./docs/">d</a>', '404.html', '/'), '<a href="/docs/">d</a>');
  // no SITE_URL: the default relative rewrite (a miss at the root level still works under any mount)
  assert.equal(rewriteHtml('<link href="/_astro/a.css"><a data-search-base="./">x</a>', '404.html', null), '<link href="./_astro/a.css"><a data-search-base="./">x</a>');
  // any other page is never made absolute
  assert.equal(rewriteHtml('<a href="/x.html">x</a>', 'crates/hal.html'), '<a href="../x.html">x</a>');
});

test('absolutize: relative forms, query and fragment kept, external and in-page URLs untouched', () => {
  assert.equal(absolutize('../_astro/a.css', 'crates', '/r/'), '/r/_astro/a.css');
  assert.equal(absolutize('x.html', 'docs', '/r/'), '/r/docs/x.html');
  assert.equal(absolutize('../', 'crates', '/r/'), '/r/');
  assert.equal(absolutize('/a/b/?q=1#f', '', '/'), '/a/b/?q=1#f');
  for (const u of ['', '//cdn.example/x', 'https://a.b/c', 'mailto:a@b.c', '#f', '?q=1', 'data:image/png;base64,AA']) assert.equal(absolutize(u, 'crates', '/r/'), u);
});
