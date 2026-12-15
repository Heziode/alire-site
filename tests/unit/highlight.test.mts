// Build-time syntax highlighting (lot 4A): README fences and raw <pre><code>, long descriptions, docs. Synthetic input only (D-J14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderMarkdown, renderReadmeMarkdown } from '../../src/lib/markdown.ts';
import { LANGS, shikiCss, tokenClasses } from '../../src/lib/highlight.ts';
import { renderDocument, type Ctx } from '../../scripts/lib/docs.mts';
import { renderJob } from '../../scripts/lib/readme-render.mts';
import { emailHits } from '../support/emails.mts';
import { decodeObf } from './helpers.mts';

const SHA = 'c'.repeat(40);
const B = `https://github.com/o/r/blob/${SHA}/`;
const md = (s: string, unknown?: Map<string, number>) => renderReadmeMarkdown(s, B, null, unknown);
const ADA = 'with Ada.Text_IO;\nprocedure Hello is\nbegin\n   null; -- done\nend Hello;';
// `with` is a keyword: red in github-light (#d73a49), salmon in github-dark (#f97583)
const KEYWORD = '<span class="sd-f97583 sl-d73a49">with</span>';

// Lot B5 review r2: a code block is a scrollable region the keyboard can reach and that has a name (axe scrollable-region-focusable).
// Every block the renderer emits carries these two attributes; the expectations below include them.
const SCROLL = 'tabindex="0" aria-label="Code block, scrollable"';

test('H1 an ada fence becomes token spans carrying BOTH themes (light and dark classes), no style attribute, no markup but spans', () => {
  const html = md(`\`\`\`ada\n${ADA}\n\`\`\``);
  assert.ok(html.startsWith(`<pre ${SCROLL} class="shiki"><code class="language-ada">`), html);
  assert.ok(html.includes(KEYWORD), html);
  assert.ok(html.includes('<span class="sd-6a737d sl-6a737d">-- done</span>'), 'comment');
  assert.ok(!/style=|<script/i.test(html));
  // the text is exactly the source
  assert.equal(html.replace(/<[^>]+>/g, '').replace(/&#x3C;/g, '<'), `${ADA}\n`);
  // a language-less fence stays as it was
  assert.equal(md('```\nplain\n```'), `<pre ${SCROLL}><code>plain\n</code></pre>`);
});

test('H1 aliases: spark and gpr are Ada; bash/sh/console/toml/json/yaml/diff/make/python/c/cpp/markdown load', () => {
  const ref = md(`\`\`\`ada\n${ADA}\n\`\`\``).replace('language-ada', 'X');
  for (const a of ['spark', 'gpr']) assert.equal(md(`\`\`\`${a}\n${ADA}\n\`\`\``).replace(`language-${a}`, 'X'), ref, a);
  const unknown = new Map<string, number>();
  for (const l of ['bash', 'sh', 'shell', 'console', 'shellsession', 'toml', 'json', 'yaml', 'diff', 'make', 'makefile', 'python', 'c', 'cpp', 'markdown']) {
    const html = md(`\`\`\`${l}\nx\n\`\`\``, unknown);
    assert.ok(html.startsWith(`<pre ${SCROLL} class="shiki">`), l);
  }
  assert.deepEqual([...unknown], []);
  assert.deepEqual([...LANGS].sort(), ['ada', 'c', 'cpp', 'diff', 'json', 'makefile', 'markdown', 'python', 'shellscript', 'shellsession', 'toml', 'yaml']);
});

test('H2 raw HTML <pre><code class="language-ada"> is highlighted like a fence', () => {
  const html = md(`<pre><code class="language-ada">${ADA}</code></pre>`);
  assert.ok(html.startsWith(`<pre ${SCROLL} class="shiki"><code class="language-ada">`) && html.includes(KEYWORD), html);
  assert.equal(md('<pre><code class="language-ada">x</code></pre>'), `<pre ${SCROLL} class="shiki"><code class="language-ada"><span class="sd-e1e4e8 sl-24292e">x</span></code></pre>`);
});

test('H2 unknown language: the block is unchanged, counted per id (sorted); no language and text/plain are not unknown', () => {
  const unknown = new Map<string, number>();
  const html = md('```zeta\na < b\n```\n\n```alpha\nx\n```\n\n```zeta\ny\n```\n\n```text\nt\n```\n\n```\nn\n```', unknown);
  assert.equal(html, `<pre ${SCROLL}><code class="language-zeta">a &#x3C; b\n</code></pre>\n<pre ${SCROLL}><code class="language-alpha">x\n</code></pre>\n<pre ${SCROLL}><code class="language-zeta">y\n</code></pre>\n<pre ${SCROLL}><code class="language-text">t\n</code></pre>\n<pre ${SCROLL}><code>n\n</code></pre>`);
  assert.deepEqual([...unknown], [['zeta', 2], ['alpha', 1]], 'insertion order of the map is irrelevant: renderJob sorts');
  const job = renderJob({ text: '```zeta\n1\n```\n```alpha\n2\n```\n```zeta\n3\n```', kind: 'markdown', base: B });
  assert.deepEqual(Object.entries(job.unknownLanguages), [['alpha', 1], ['zeta', 2]]);
  assert.deepEqual(renderJob({ text: '```ada\nnull;\n```', kind: 'markdown', base: B }).unknownLanguages, {});
});

test('H4 XSS: code that looks like markup stays text, in a fence and in raw HTML', () => {
  for (const src of ['```ada\n</code></pre><script>alert(1)</script>\n```', '<pre><code class="language-ada">&lt;/code&gt;&lt;script&gt;alert(1)&lt;/script&gt;</code></pre>', '<pre><code class="language-ada"></code></pre><script>alert(1)</script><pre><code class="language-ada"><img src=x onerror=alert(1)></code></pre>']) {
    const html = md(src);
    assert.ok(!/<script|<img|onerror=/i.test(html), html);
    assert.ok(html.includes('<pre class="shiki">') || html.includes('<pre'), html);
  }
  const html = md('```ada\n</code></pre><script>alert(1)</script>\n```');
  assert.ok(html.replace(/<span[^>]*>|<\/span>/g, '').includes('&#x3C;/code>&#x3C;/pre>&#x3C;script>alert(1)&#x3C;/script>'), html);
  // an author cannot choose a class: only language-* survives sanitize, and spans are made by us
  assert.ok(!md('<pre class="shiki evil"><code class="language-ada">x</code></pre>').includes('evil'));
  assert.ok(!md('<pre><code class="language-ada"><span class="sl-d73a49 evil">x</span></code></pre>').includes('evil'));
});

test('H4 e-mail in code: same behaviour as an unhighlighted block (a button in place, never plaintext), in and across tokens', () => {
  const body = '-- mail alice@acme-widgets.io now\nX := "bob@acme-widgets.io";\nY := 1; -- carol&#64;acme-widgets.io';
  const plain = md(`\`\`\`zzz\n${body}\n\`\`\``);
  const hl = md(`\`\`\`ada\n${body}\n\`\`\``);
  assert.deepEqual(emailHits(hl), []);
  assert.deepEqual(emailHits(plain), []);
  const addrs = (h: string) => [...h.matchAll(/data-email-obf="([^"]+)"/g)].map((m) => decodeObf(m[1]!));
  assert.deepEqual(addrs(hl), addrs(plain));
  assert.equal(addrs(hl).length, 3);
  assert.ok(hl.startsWith(`<pre ${SCROLL} class="shiki"><code class="language-ada">`), 'the <code> is not flattened');
  assert.ok(hl.includes('<span class="sd-f97583 sl-d73a49">:=</span>'), 'tokens around the address are still highlighted');
  // raw HTML block, and a reserved example address stays readable exactly as before
  assert.deepEqual(emailHits(md('<pre><code class="language-toml">a = "dave@acme-widgets.io"</code></pre>')), []);
  assert.ok(md('```ada\n-- x@example.org\n```').includes('x@example.org'));
});

test('H1 long descriptions are highlighted too (same sanitized pipeline)', () => {
  const html = renderMarkdown(`\`\`\`ada\n${ADA}\n\`\`\``);
  assert.ok(html.startsWith(`<pre ${SCROLL} class="shiki"><code class="language-ada">`) && html.includes(KEYWORD), html);
  assert.equal(renderMarkdown('```zeta\nx\n```'), `<pre ${SCROLL}><code class="language-zeta">x\n</code></pre>`);
});

test('H1 docs pipeline: a fence is highlighted; an unknown language is a deterministic warning, the block stays plain', () => {
  const ctx: Ctx = { pages: new Set(['a']), assets: new Set() };
  const r = renderDocument([{ slug: 'a', source: `# T\n\n\`\`\`ada\n${ADA}\n\`\`\`\n\n\`\`\`zeta\nx\n\`\`\`\n\n\`\`\`alpha\ny\n\`\`\`\n\n\`\`\`zeta\nz\n\`\`\`\n` }], ctx, { index: false });
  assert.ok(r.html.includes('<pre class="shiki" tabindex="0"><code class="language-ada">') && r.html.includes(KEYWORD), r.html);
  assert.ok(r.html.includes('<pre tabindex="0"><code class="language-zeta">x\n</code></pre>'), r.html);
  assert.deepEqual(r.warnings, ['a: code language "alpha" has no grammar: 1 block(s) left plain', 'a: code language "zeta" has no grammar: 2 block(s) left plain']);
});

test('H1 theme CSS: committed shiki.css is what the generator makes; every class an output can carry has a rule (light + dark); no inline style', () => {
  const css = readFileSync(new URL('../../src/styles/shiki.css', import.meta.url), 'utf8');
  assert.equal(css, shikiCss(), 'run `npm run gen:shiki-css`');
  assert.deepEqual(tokenClasses({ '--shiki-light': '#D73A49', '--shiki-dark': '#F97583', '--shiki-light-font-style': 'italic' }), ['sd-f97583', 'sl-d73a49', 'sl-italic']);
  const samples = ['ada', 'toml', 'bash', 'console', 'c', 'cpp', 'json', 'markdown', 'yaml', 'diff', 'makefile', 'python'].map((l) => md(`\`\`\`${l}\n# c\nfoo = "bar" + 1 // x\nint main(void) { return 0; }\n-- a\n@@ -1 +1 @@\n+x\n$ ls -l | grep 'a'\ndef f(x): pass\n[t]\nk: v\n\`\`\``));
  for (const h of samples) for (const [, c] of h.matchAll(/class="((?:s[ld]-[a-z0-9-]+ ?)+)"/g)) for (const k of c!.split(' ')) {
    const rule = k.startsWith('sl-') ? `.shiki .${k}{` : `[data-theme="dark"] .shiki .${k}{`;
    assert.ok(css.includes(rule), `no rule for ${k}`);
  }
  assert.ok(css.includes('.shiki .sl-e36209{color:#953800}') && css.includes('[data-theme="dark"] .shiki .sd-6a737d{color:#8b949e}'), 'contrast fixes');
  assert.ok(css.includes('.prose-md pre.shiki{background:#fff}'));
  assert.ok(!css.includes('@import') && !/url\(/.test(css));
});

test('H5 highlighting is deterministic (same input, same bytes, fresh pipelines)', () => {
  const a = md(`\`\`\`ada\n${ADA}\n\`\`\`\n\n\`\`\`bash\nls -l\n\`\`\``);
  assert.equal(md(`\`\`\`ada\n${ADA}\n\`\`\`\n\n\`\`\`bash\nls -l\n\`\`\``), a);
});

test('F2 fence ids are case-insensitive (```Ada, ```ADA); an id that is not valid (foo_bar) is unchanged, counted as "(invalid id)", never echoed', () => {
  const ref = md(`\`\`\`ada\n${ADA}\n\`\`\``);
  for (const l of ['Ada', 'ADA', 'aDa']) {
    assert.equal(md(`\`\`\`${l}\n${ADA}\n\`\`\``), ref, l);
    assert.equal(renderMarkdown(`\`\`\`${l}\n${ADA}\n\`\`\``), renderMarkdown(`\`\`\`ada\n${ADA}\n\`\`\``), `long description ${l}`);
    assert.equal(md(`<pre><code class="language-${l}">x</code></pre>`), md('<pre><code class="language-ada">x</code></pre>'), `raw ${l}`);
  }
  const unknown = new Map<string, number>();
  const html = md('```foo_bar\nx < y\n```\n\n```a.b\nz\n```\n\n```Zeta\nq\n```', unknown);
  assert.equal(html, `<pre ${SCROLL}><code>x &#x3C; y\n</code></pre>\n<pre ${SCROLL}><code>z\n</code></pre>\n<pre ${SCROLL}><code class="language-zeta">q\n</code></pre>`);
  assert.ok(!html.includes('foo_bar'));
  assert.deepEqual([...unknown], [['(invalid id)', 2], ['zeta', 1]]);
  assert.equal(renderMarkdown('```foo_bar\nx\n```'), `<pre ${SCROLL}><code>x\n</code></pre>`);
  const ctx: Ctx = { pages: new Set(['a']), assets: new Set() };
  const r = renderDocument([{ slug: 'a', source: `# T\n\n\`\`\`Ada\n${ADA}\n\`\`\`\n\n\`\`\`foo_bar\nx\n\`\`\`\n` }], ctx, { index: false });
  assert.ok(r.html.includes('<pre class="shiki" tabindex="0"><code class="language-Ada">') && r.html.includes(KEYWORD), r.html);
  assert.deepEqual(r.warnings, ['a: code language "(invalid id)" has no grammar: 1 block(s) left plain']);
});
