// README rendering (R3): hostile fixtures render inert; links, images, ids, schemes; the worker pool (timeout, deep nesting);
// dette 007 (a): long descriptions go through obfuscateEmails and are otherwise unchanged. Synthetic fixtures only (D-J14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown, renderReadmeMarkdown, renderReadmeText, pinnedUrl } from '../../src/lib/markdown.ts';
import { RenderPool, renderJob } from '../../scripts/lib/readme-render.mts';
import { decodeEmail } from '../../scripts/lib/obfuscate.mts';
import { emailHits } from '../support/emails.mts';
import { BENIGN_MD, FIXTURE_ADDRESS, HOSTILE_MD, NESTED_MD, TEXT_README } from '../fixtures/readme/docs.mts';

const COMMIT = 'c'.repeat(40);
const B = `https://github.com/o/r/blob/${COMMIT}/`;
const REL = 'rel="nofollow ugc noopener noreferrer"';
const md = (s: string) => renderReadmeMarkdown(s, B);
const hrefs = (html: string) => [...html.matchAll(/\bhref="([^"]*)"/g)].map((m) => m[1]!);
// real tags only: raw HTML of the README is shown escaped (&#x3C;...), so its attributes are text
const tags = (html: string) => html.match(/<[a-z][^>]*>/g) ?? [];
const ids = (html: string) => tags(html).flatMap((t) => [...t.matchAll(/\bid="([^"]*)"/g)].map((m) => m[1]!));

test('R3 hostile README: nothing active survives', () => {
  const html = md(HOSTILE_MD);
  for (const needle of ['<script', '<svg', '<img', '<iframe', '<style', 'javascript:', 'vbscript:', 'data:text']) {
    assert.ok(!html.toLowerCase().includes(needle), `${needle} in ${html}`);
  }
  for (const t of tags(html)) assert.ok(!/\son[a-z]+=|\sstyle=|\sname=|\ssrc=/i.test(t), `an active attribute in ${t}`);
  assert.deepEqual([...new Set(tags(html).map((t) => /^<([a-z0-9]+)/.exec(t)![1]))].sort(), ['a', 'h3', 'h4', 'p']);
  // raw HTML is text: shown literally, never parsed
  assert.ok(html.includes('&#x3C;script>alert(\'raw script\')&#x3C;/script>'));
  assert.ok(html.includes('&#x3C;svg onload="alert(3)">'));
  // every href is https:, a user-content fragment (or absent), and every link carries the rel tokens
  for (const h of hrefs(html)) assert.match(h, /^(https:\/\/|#user-content-)/, h);
  for (const a of html.match(/<a [^>]*>/g) ?? []) assert.ok(a.includes(REL), a);
  // the unsafe links lost their href (the text stays)
  assert.ok(html.includes('<a>js</a> <a>entity</a> <a>data</a> <a>vbs</a>'), html);
});

test('R3 ids: every id is prefixed user-content-, so a README heading never collides with an element of the page', () => {
  const html = md(HOSTILE_MD);
  const got = ids(html);
  assert.ok(got.length >= 4);
  for (const id of got) assert.match(id, /^user-content-/, id);
  // headings of the hostile README that would collide with the page: #readme (the section), #install, the banner
  assert.deepEqual(got, ['user-content-hostile-readme', 'user-content-readme', 'user-content-freshness-banner', 'user-content-install']);
  assert.ok(html.includes('<a href="#user-content-install"'), 'an in-page link follows the prefixed id');
});

test('R3 links: schemes after entity decoding, relative links pinned to the commit, escapes refused', () => {
  assert.equal(md('[x](java&#115;cript:alert(1))'), '<p><a>x</a></p>');
  assert.equal(md('[x](jav&#x09;ascript:alert(1))'), '<p><a>x</a></p>');
  assert.equal(md('[x](JaVaScRiPt:alert(1))'), '<p><a>x</a></p>');
  assert.equal(md('[x](data:text/html;base64,PHNjcmlwdD4=)'), '<p><a>x</a></p>');
  assert.equal(md('[x](ftp://example.org/f)'), '<p><a>x</a></p>');
  assert.equal(md('[x](https://example.org/p?q=1#f)'), `<p><a href="https://example.org/p?q=1#f" ${REL}>x</a></p>`);
  assert.equal(md('[x](http://example.org/)'), `<p><a href="http://example.org/" ${REL}>x</a></p>`);
  assert.equal(md('[x](docs/a.md#s)'), `<p><a href="${B}docs/a.md#s" ${REL}>x</a></p>`);
  assert.equal(md('[x](./a/../b.md)'), `<p><a href="${B}b.md" ${REL}>x</a></p>`);
  assert.equal(md('[x](/LICENSE)'), `<p><a href="${B}LICENSE" ${REL}>x</a></p>`);
  assert.equal(md('[x](../../../../etc)'), '<p><a>x</a></p>', 'a relative link may not leave the pinned commit');
  assert.equal(md('[x](//evil.example/p)'), '<p><a>x</a></p>', 'protocol-relative is not a relative path');
  assert.equal(md('[x](#Some-Heading)'), `<p><a href="#user-content-some-heading" ${REL}>x</a></p>`);
  assert.match(md('[m](mailto:team@acme-widgets.io)'), /^<p>m <button type="button" hidden data-email-obf="[A-Za-z0-9+/=]+"/);
});

test('R3 pinnedUrl', () => {
  assert.equal(pinnedUrl('a/b.md', B), `${B}a/b.md`);
  assert.equal(pinnedUrl('/a', B), `${B}a`);
  assert.equal(pinnedUrl('../x', B), null);
  assert.equal(pinnedUrl('//h/x', B), null);
  assert.equal(pinnedUrl('\\\\h\\x', B), null, 'two backslashes read as //host');
});

test('R3 images: relative -> link to the pinned file; absolute and protocol-relative -> plain link or text; never an <img>', () => {
  assert.equal(md('![logo](docs/logo.png)'), `<p><a href="${B}docs/logo.png" ${REL}>logo</a></p>`);
  assert.equal(md('![t](https://tracker.example/p.gif?u=1)'), `<p><a href="https://tracker.example/p.gif?u=1" ${REL}>t</a></p>`);
  assert.equal(md('![t](//tracker.example/p.gif)'), '<p>t</p>');
  assert.equal(md('![t](data:image/png;base64,AAAA)'), '<p>t</p>');
  assert.equal(md('![](../../../x.png)'), '<p></p>');
  assert.equal(md('[![CI](https://img.shields.io/x.svg)](https://example.org/ci)'), `<p><a href="https://example.org/ci" ${REL}>CI</a></p>`);
  // the fake trust badge is only a link whose text is the author's claim, inside the "not checked by Alire" frame of the page
  assert.equal(md('![verified by Alire](https://img.shields.io/badge/verified-Alire-green)'), `<p><a href="https://img.shields.io/badge/verified-Alire-green" ${REL}>verified by Alire</a></p>`);
  assert.ok(!md(HOSTILE_MD).includes('<img'));
});

test('R3 raw HTML is disabled; attributes cannot be smuggled in; name is never emitted', () => {
  assert.equal(md('<a href="javascript:alert(1)" id="readme" name="x">t</a>'), '<p>&#x3C;a href="javascript:alert(1)" id="readme" name="x">t&#x3C;/a></p>');
  assert.equal(md('<div id="banner" onclick="x()">t</div>'), '&#x3C;div id="banner" onclick="x()">t&#x3C;/div>');
  assert.equal(md('<!-- c --><details><summary>s</summary>b</details>'), '&#x3C;!-- c -->&#x3C;details>&#x3C;summary>s&#x3C;/summary>b&#x3C;/details>');
  assert.ok(!/ name=/.test(md('# t\n\n[^1]: n\n\nx[^1]')), 'footnotes carry no name');
});

test('R3 the benign README: structure kept, headings demoted, checkboxes as text, code and table intact, no plaintext address', () => {
  const html = md(BENIGN_MD);
  assert.ok(html.startsWith('<h3 id="user-content-fixture-project">Fixture Project</h3>'));
  assert.ok(html.includes('<h4 id="user-content-usage">Usage</h4>') && html.includes('<h4 id="user-content-usage-1">Usage</h4>'), 'duplicate headings get distinct ids');
  assert.ok(html.includes('<table>') && html.includes('<th>Feature</th>') && html.includes('<code class="language-ada">'));
  assert.ok(html.includes('<li class="task-list-item">[x] a checked item</li>') && !html.includes('<input'));
  assert.ok(html.includes(`<a href="${B}docs/guide.md" ${REL}>relative link</a>`));
  assert.ok(html.includes(`<a href="#user-content-usage" ${REL}>anchor link</a>`));
  assert.deepEqual(emailHits(html), []);
  assert.ok(!html.includes('acme-widgets'));
  const enc = /data-email-obf="([^"]+)"/.exec(html)![1]!;
  assert.equal(decodeEmail(enc), FIXTURE_ADDRESS);
});

test('R3 non-Markdown README: escaped preformatted text, nothing interpreted, address obfuscated', () => {
  const html = renderReadmeText(TEXT_README);
  assert.ok(html.startsWith('<pre class="readme-text"><code>Plain README, not Markdown.\n&#x3C;script>alert(1)&#x3C;/script> **not bold**\nContact: <button '));
  assert.ok(!html.includes('<script') && !html.includes('<strong') && !html.includes('acme-widgets'));
  assert.deepEqual(emailHits(html), []);
});

test('R3 renderJob: a NUL byte (binary) is rejected, kind picks the renderer', () => {
  assert.throws(() => renderJob({ text: 'a\u0000b', kind: 'markdown', base: B }), /binary content/);
  assert.equal(renderJob({ text: '**x**', kind: 'markdown', base: B }), '<p><strong>x</strong></p>');
  assert.equal(renderJob({ text: '**x**', kind: 'text', base: B }), '<pre class="readme-text"><code>**x**</code></pre>');
});

test('R3 deeply nested Markdown: moderate depth renders; a pathological document is rejected by the worker, which survives', async () => {
  assert.ok(md(`${'>'.repeat(200)} deep`).includes('deep'));
  const pool = new RenderPool();
  try {
    const bad = await pool.render({ text: NESTED_MD, kind: 'markdown', base: B });
    assert.ok('error' in bad && /RangeError|call stack|timeout/.test(bad.error), JSON.stringify(bad).slice(0, 200));
    const after = await pool.render({ text: '# fine', kind: 'markdown', base: B });
    assert.deepEqual(after, { html: '<h3 id="user-content-fine">fine</h3>', refs: [] });
  } finally { await pool.close(); }
});

test('R3 worker timeout: a render that exceeds it is abandoned and the pool recovers with a fresh worker', async () => {
  const pool = new RenderPool();
  try {
    const big = Array.from({ length: 60000 }, (_, i) => `- item **${i}** with [a link](docs/${i}.md)`).join('\n');
    const slow = await pool.render({ text: big, kind: 'markdown', base: B }, 1);
    assert.deepEqual(slow, { error: 'timeout after 1 ms' });
    assert.deepEqual(await pool.render({ text: 'ok', kind: 'text', base: B }), { html: '<pre class="readme-text"><code>ok</code></pre>', refs: [] });
  } finally { await pool.close(); }
});

// ---- dette 007 (a): long descriptions ------------------------------------------------------------------------------
test('dette 007 (a): an address in a long description is a click-to-reveal button, never plaintext', () => {
  const html = renderMarkdown(`Contact ${FIXTURE_ADDRESS} or [mail us](mailto:${FIXTURE_ADDRESS}).`);
  assert.deepEqual(emailHits(html), []);
  assert.ok(!html.includes('acme-widgets'));
  const got = [...html.matchAll(/data-email-obf="([^"]+)"/g)].map((m) => decodeEmail(m[1]!));
  assert.deepEqual(got, [FIXTURE_ADDRESS, FIXTURE_ADDRESS]);
});

test('dette 007 (a): output without an address is exactly what it was before the plugin', () => {
  // goldens taken from the pipeline as it was before obfuscateEmails was added (git show HEAD:src/lib/markdown.ts)
  assert.equal(renderMarkdown('# T\n\n| a | b |\n|---|---|\n| 1 | 2 |\n'), '<h3>T</h3>\n<table>\n<thead>\n<tr>\n<th>a</th>\n<th>b</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>1</td>\n<td>2</td>\n</tr>\n</tbody>\n</table>');
  assert.equal(renderMarkdown('[x](https://example.org/a) `c` **b**'), `<p><a href="https://example.org/a" ${REL}>x</a> <code>c</code> <strong>b</strong></p>`);
  assert.equal(renderMarkdown('<script>x</script>'), '&#x3C;script>x&#x3C;/script>');
  assert.equal(renderMarkdown('![i](docs/a.png)'), '<p><img src="docs/a.png" alt="i"></p>');
  assert.equal(renderMarkdown('a[^1]\n\n[^1]: n'), '<p>a<sup><a href="#user-content-fn-1" id="user-content-user-content-fnref-1" data-footnote-ref aria-describedby="user-content-footnote-label" rel="nofollow ugc noopener noreferrer">1</a></sup></p>\n<section data-footnotes class="footnotes"><h4 class="sr-only" id="user-content-footnote-label">Footnotes</h4>\n<ol>\n<li id="user-content-user-content-fn-1">\n<p>n <a href="#user-content-fnref-1" data-footnote-backref="" aria-label="Back to reference 1" class="data-footnote-backref" rel="nofollow ugc noopener noreferrer">↩</a></p>\n</li>\n</ol>\n</section>');
});
