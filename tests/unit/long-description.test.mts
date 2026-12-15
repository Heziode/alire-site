// L6: a manifest long-description goes through the SAME processor as the README (raw HTML sanitized, forge-image rewrite, highlight, e-mail
// obfuscation). Synthetic input only (D-J14); the model for the rules is readme-html.test.mts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown, renderReadmeMarkdown } from '../../src/lib/markdown.ts';
import { pinnedBases } from '../../scripts/lib/readme.mts';
import { decodeEmail } from '../../scripts/lib/obfuscate.mts';
import { emailHits } from '../support/emails.mts';
import { FIXTURE_ADDRESS, LONG_HTML_MD } from '../fixtures/readme/docs.mts';

const SHA = 'd'.repeat(40);
const PINNED = { base: `https://github.com/o/r/blob/${SHA}/`, imageBase: `https://github.com/o/r/raw/${SHA}/` };
const REL = 'rel="nofollow ugc noopener noreferrer"';
const IMG = 'loading="lazy" decoding="async" referrerpolicy="no-referrer"';
// owner feedback #2: a link to another origin opens in a new tab and ends with a visually hidden hint
const EXT = `${REL} target="_blank"`;
const HINT = '<span class="sr-only" data-new-tab-hint=""> (opens in a new tab)</span>';

// the shape of the azip long-description (three thumbnails, each inside a link to the full-size picture, `width="auto"`)
const AZIP_LONG = [
  '<a target="_blank" href="https://azip.sourceforge.io/azip_recomp.png" ><img src="https://azip.sourceforge.io/azip_recomp_mini.png" alt="azip screenshot 1" width="auto" height="140"></a>',
  '<a target="_blank" href="https://azip.sourceforge.io/azip_tree.png" ><img src="https://azip.sourceforge.io/azip_tree_mini.png" alt="azip screenshot 2" width="auto" height="140"></a>',
  '<a target="_blank" href="https://azip.sourceforge.io/azip_stats.png" ><img src="https://azip.sourceforge.io/azip_stats_mini.png" alt="azip screenshot 3" width="auto" height="140"></a>',
].join('\n');

test('azip-like long-description: 3 <img> inside <a href>, sourceforge.io src, lazy/async/no-referrer, no escaped markup', () => {
  const html = renderMarkdown(AZIP_LONG, PINNED);
  const linked = [...html.matchAll(/<a href="(https:\/\/azip\.sourceforge\.io\/[^"]+)" [^>]*><img src="(https:\/\/azip\.sourceforge\.io\/[^"]+)" alt="([^"]*)"/g)].map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(linked, [
    ['https://azip.sourceforge.io/azip_recomp.png', 'https://azip.sourceforge.io/azip_recomp_mini.png', 'azip screenshot 1'],
    ['https://azip.sourceforge.io/azip_tree.png', 'https://azip.sourceforge.io/azip_tree_mini.png', 'azip screenshot 2'],
    ['https://azip.sourceforge.io/azip_stats.png', 'https://azip.sourceforge.io/azip_stats_mini.png', 'azip screenshot 3'],
  ]);
  assert.equal(html.match(/<img /g)!.length, 3);
  assert.equal(html.match(/<img src="[^"]*" alt="[^"]*" loading="lazy" decoding="async" referrerpolicy="no-referrer" height="140">/g)!.length, 3, 'width="auto" is not a number: dropped; height kept');
  assert.ok(html.includes(`<a href="https://azip.sourceforge.io/azip_tree.png" ${EXT}><img src="https://azip.sourceforge.io/azip_tree_mini.png" alt="azip screenshot 2" ${IMG} height="140">${HINT}</a>`), html);
  assert.ok(!html.includes('&#x3C;') && !html.includes('&lt;'), html);
  assert.equal(html.match(/target=/g)!.length, 3, 'one target per external link, ours (target="_blank"), never an author value');
});

test('same input, same output as the README processor (one pipeline), apart from generated heading ids', () => {
  const src = `${AZIP_LONG}\n\n<script>x</script> **b** ![i](docs/a.png) [l](docs/b.md)\n`;
  assert.equal(renderMarkdown(src, PINNED), renderReadmeMarkdown(src, PINNED.base, PINNED.imageBase));
  assert.match(renderReadmeMarkdown('# T', PINNED.base), /<h3 id="user-content-t">/);
  assert.equal(renderMarkdown('# T', PINNED), '<h3 id="user-content-t">T</h3>');
});

test('<script>, on* handlers, javascript: and style are removed, not escaped', () => {
  const html = renderMarkdown('Before <script>alert(1)</script> after <a href="javascript:alert(2)" onclick="alert(3)" style="color:red">js</a> <img src="https://github.com/o/r/raw/x/a.png" onerror="alert(4)" alt="pixel"> <style>p{}</style><iframe src="https://evil.example/f">frame</iframe>', PINNED);
  assert.ok(!/<script|&lt;script|&#x3C;|alert\(|onclick|onerror|javascript:|<style|<iframe|style=/i.test(html), html);
  assert.equal(html, `<p>Before  after <a>js</a> <img src="https://github.com/o/r/raw/x/a.png" alt="pixel" ${IMG}> </p>`);
});

test('images: forge host shown, other host a link only, data: refused, http refused (link), image in a link keeps the outer link', () => {
  assert.equal(renderMarkdown('![a](https://github.com/o/r/raw/x/a.png)', PINNED), `<p><img src="https://github.com/o/r/raw/x/a.png" alt="a" ${IMG}></p>`);
  assert.equal(renderMarkdown('<img src="https://x.sourceforge.io/p.png" alt="p">', PINNED), `<img src="https://x.sourceforge.io/p.png" alt="p" ${IMG}>`);
  assert.equal(renderMarkdown('![t](https://a.fsdn.com/p.png)', PINNED), `<p><img src="https://a.fsdn.com/p.png" alt="t" ${IMG}></p>`); // D-J39
  assert.equal(renderMarkdown('![t](https://b.fsdn.com/p.png)', PINNED), `<p><a href="https://b.fsdn.com/p.png" ${EXT}>t${HINT}</a></p>`);
  assert.equal(renderMarkdown('![t](http://github.com/p.png)', PINNED), `<p><a href="http://github.com/p.png" ${EXT}>t${HINT}</a></p>`);
  assert.equal(renderMarkdown('![pic](data:image/png;base64,AAAA)', PINNED), '<p>pic</p>');
  assert.equal(renderMarkdown('<img src="data:image/png;base64,AAAA" alt="pic">', PINNED), 'pic');
  assert.equal(renderMarkdown('[![CI](https://ci.example.org/x.svg)](https://example.org/ci)', PINNED), `<p><a href="https://example.org/ci" ${EXT}>CI${HINT}</a></p>`);
  // owner feedback #3: a badge stays an image, inside its link
  assert.equal(renderMarkdown('[![CI](https://img.shields.io/x.svg)](https://example.org/ci)', PINNED), `<p><a href="https://example.org/ci" ${EXT}><img src="https://img.shields.io/x.svg" alt="CI" ${IMG}>${HINT}</a></p>`);
});

test('relative image: forge raw URL at the pinned commit; link to the pinned file when the forge has no raw URL; label only without origin; escape dropped', () => {
  assert.equal(renderMarkdown('![logo](docs/logo.png)', PINNED), `<p><img src="https://github.com/o/r/raw/${SHA}/docs/logo.png" alt="logo" ${IMG}></p>`);
  assert.equal(renderMarkdown('![logo](docs/logo.png)', { base: PINNED.base, imageBase: null }), `<p><a href="https://github.com/o/r/blob/${SHA}/docs/logo.png" ${EXT}>logo${HINT}</a></p>`);
  assert.equal(renderMarkdown('![logo](docs/logo.png)', null), '<p>logo</p>');
  assert.equal(renderMarkdown('![](docs/logo.png)'), '<p>image</p>');
  assert.equal(renderMarkdown('![x](../../outside.png)', PINNED), '<p>x</p>');
  assert.equal(renderMarkdown('![x](%2e%2e/outside.png)', PINNED), '<p>x</p>');
});

test('relative link: pinned to the commit with an origin, href removed without one; absolute and fragment links untouched', () => {
  assert.equal(renderMarkdown('[g](docs/guide.md)', PINNED), `<p><a href="https://github.com/o/r/blob/${SHA}/docs/guide.md" ${EXT}>g${HINT}</a></p>`);
  assert.equal(renderMarkdown('[g](docs/guide.md)'), '<p><a>g</a></p>');
  assert.equal(renderMarkdown('[s](https://example.org/a)'), `<p><a href="https://example.org/a" ${EXT}>s${HINT}</a></p>`);
});

test('addresses never reach the output in plaintext, in Markdown text, in a mailto link and in raw HTML; a reserved domain is exempt (D-J11)', () => {
  const html = renderMarkdown(`Contact ${FIXTURE_ADDRESS} or <a href="mailto:${FIXTURE_ADDRESS}">mail us</a> or <span>${FIXTURE_ADDRESS}</span>.`, PINNED);
  assert.deepEqual(emailHits(html), []);
  assert.ok(!html.includes('acme-widgets'), html);
  assert.deepEqual([...html.matchAll(/data-email-obf="([^"]+)"/g)].map((m) => decodeEmail(m[1]!)), [FIXTURE_ADDRESS, FIXTURE_ADDRESS, FIXTURE_ADDRESS]);
  assert.ok(renderMarkdown('Write to someone@example.com.', PINNED).includes('someone@example.com'), 'RFC 2606 reserved domain stays text');
});

test('code blocks are still highlighted', () => {
  // lot B5 review r2: a code block is focusable and named (scrollable region), see SCROLL in highlight.test.mts
  assert.match(renderMarkdown('```ada\nprocedure P is begin null; end P;\n```', PINNED), /<pre tabindex="0" aria-label="Code block, scrollable" class="shiki"><code class="language-ada"><span class="sd-/);
});

test('the synthetic long-description fixture: every rule above on one document', () => {
  const html = renderMarkdown(LONG_HTML_MD, { base: `https://github.com/fixture-owner/c/blob/${SHA}/`, imageBase: `https://github.com/fixture-owner/c/raw/${SHA}/` });
  assert.equal(html.match(/<img /g)!.length, 4, 'three azip thumbnails and the relative image; the tracker is a link');
  assert.ok(html.includes(`src="https://github.com/fixture-owner/c/raw/${SHA}/docs/shot.png"`));
  assert.ok(html.includes(`<a href="https://tracker.example/pixel.gif" ${EXT}>tracker${HINT}</a>`));
  assert.ok(!/&lt;|&#x3C;|<script|alert\(|acme-widgets/.test(html), html);
});

test('pinnedBases: a git origin on a trusted forge with a full commit, else null', () => {
  assert.deepEqual(pinnedBases({ kind: 'git', repository: 'https://github.com/o/r', commit: SHA }), PINNED);
  assert.deepEqual(pinnedBases({ kind: 'git', repository: 'https://gitlab.com/o/r.git', commit: SHA }), { base: `https://gitlab.com/o/r/-/blob/${SHA}/`, imageBase: `https://gitlab.com/o/r/-/raw/${SHA}/` });
  assert.equal(pinnedBases({ kind: 'git', repository: 'https://sourceforge.net/p/x', commit: SHA }), null);
  assert.equal(pinnedBases({ kind: 'git', repository: 'https://github.com.evil.example/o/r', commit: SHA }), null);
  assert.equal(pinnedBases({ kind: 'git', repository: 'https://github.com/o/r', commit: 'abc' }), null);
  assert.equal(pinnedBases({ kind: 'git', repository: 'https://github.com/o/r', commit: null }), null);
  assert.equal(pinnedBases({ kind: 'archive', repository: 'https://github.com/o/r', commit: SHA }), null);
  assert.equal(pinnedBases(null), null);
});
