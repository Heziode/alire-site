// README HTML (D-J28): sanitizer allow-list, image rules per forge, the allowed-host list, the CSP built from it.
// Synthetic input only (D-J14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderReadmeMarkdown, README_TAGS } from '../../src/lib/markdown.ts';
import { IMAGE_HOSTS, imgSrcHosts, isImageHostAllowed, rawImageBase } from '../../src/lib/readme-forges.ts';
import { buildCsp, injectMetaCsp } from '../../scripts/write-headers.mjs';
import { AZIP_MD, SCRIPT_MD } from '../fixtures/readme/docs.mts';

const SHA = 'c'.repeat(40);
const B = `https://github.com/o/r/blob/${SHA}/`;
const RAW = `https://github.com/o/r/raw/${SHA}/`;
const REL = 'rel="nofollow ugc noopener noreferrer"';
// owner feedback #2: a link to another origin opens in a new tab and ends with a visually hidden hint
const EXT = `${REL} target="_blank"`;
const HINT = '<span class="sr-only" data-new-tab-hint=""> (opens in a new tab)</span>';
const IMG = 'loading="lazy" decoding="async" referrerpolicy="no-referrer"';
const md = (s: string, imageBase: string | null = RAW) => renderReadmeMarkdown(s, B, imageBase);

// ---- R2: sanitizer ---------------------------------------------------------------------------------------------------
test('R2 tag allow-list is exactly the owner list', () => {
  assert.deepEqual([...README_TAGS].sort(), ['a', 'blockquote', 'br', 'code', 'div', 'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'img', 'li', 'ol', 'p', 'pre', 'span', 'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul']);
});

test('R2 script, style, iframe, svg are removed WITH their content; nothing is escaped', () => {
  assert.equal(md('<p>a</p><script>alert(1)</script><style>x{}</style><iframe>fr</iframe>'), '<p>a</p>');
  assert.equal(md('<svg><title>secret</title><text>vector text</text></svg>after'), '<p>after</p>');
  const html = md(SCRIPT_MD);
  for (const n of ['<script', '&#x3C;script', '&lt;script', 'alert', 'onerror', 'onclick', '<style', '<iframe', 'frame text', 'display: none']) assert.ok(!html.includes(n), `${n} in ${html}`);
  assert.ok(html.includes('Before  after.') && html.includes('<a>js link</a>'), html);
});

test('R2 other disallowed tags are removed, their text stays', () => {
  assert.equal(md('<center>t</center><font color=red>u</font><b>b</b><u>u</u>'), 'tubu');
  assert.equal(md('<!-- c --><details><summary>s</summary>b</details>'), 'sb');
});

test('R2 on* handlers, style, class, align, target, title, srcset are stripped; rel is forced', () => {
  assert.equal(md('<p onclick="x()" onmouseover="y">t</p>'), '<p>t</p>');
  assert.equal(md('<a href="https://x.example" rel="opener" target="_blank" class="c" style="x" title="t">t</a>'), `<p><a href="https://x.example" ${EXT}>t${HINT}</a></p>`);
  // lot B5 review r2: a table is a scrollable region: focusable and named
  assert.equal(md('<table><tr><th align="left">h</th></tr></table>'), '<table tabindex="0" aria-label="Table, scrollable"><tbody><tr><th>h</th></tr></tbody></table>');
  assert.equal(md('<img src="https://github.com/a.png" alt="a" width="10" height="x" loading="eager" decoding="sync" referrerpolicy="unsafe-url" srcset="https://evil.example/x.png 2x" style="x" title="t" onerror="y()">'),
    `<img src="https://github.com/a.png" alt="a" ${IMG} width="10">`);
});

test('R2 javascript:, vbscript: and data: URLs are removed', () => {
  assert.equal(md('<a href="javascript:alert(1)">t</a>'), '<p><a>t</a></p>');
  assert.equal(md('<a href="JaVa&#x73;cript:alert(1)">t</a>'), '<p><a>t</a></p>');
  assert.equal(md('<a href="vbscript:x">t</a>'), '<p><a>t</a></p>');
  assert.equal(md('<a href="data:text/html,x">t</a>'), '<p><a>t</a></p>');
  assert.equal(md('<img src="data:image/png;base64,AAAA" alt="d">'), 'd');
  assert.equal(md('<img src="javascript:alert(1)" alt="j">'), 'j');
});

test('R2 allowed tags and attributes are kept; the language class of a code block is the one class kept', () => {
  const src = '<table><thead><tr><th>h</th></tr></thead><tbody><tr><td>c</td></tr></tbody></table><blockquote>q</blockquote><ul><li>i</li></ul><ol><li>o</li></ol><hr><figure><figcaption>c</figcaption></figure><sup>1</sup><sub>2</sub><span>s</span><div>d</div><pre><code class="language-ada">x</code></pre>a<br>b';
  // the ada block is highlighted (lot 4A): the one token carries its light and dark class; the rest of the document is unchanged
  // lot B5 review r2: the table and the code block are focusable and named (scrollable regions)
  assert.equal(md(src), src.replace('<table>', '<table tabindex="0" aria-label="Table, scrollable">').replace('<pre><code class="language-ada">x</code></pre>', '<pre tabindex="0" aria-label="Code block, scrollable" class="shiki"><code class="language-ada"><span class="sd-e1e4e8 sl-24292e">x</span></code></pre>'));
  assert.equal(md('<code class="foo">a</code><code class="language-A!">b</code><code class="language-c++">c</code>'), '<p><code>a</code><code>b</code><code class="language-c++">c</code></p>');
  assert.equal(md('<h1>t</h1><h6>s</h6>'), '<h3 id="user-content-t">t</h3><h6 id="user-content-s">s</h6>');
});

// ---- R3: images ------------------------------------------------------------------------------------------------------
test('R3 relative images -> the forge RAW url at the pinned commit, one exact result per forge', () => {
  const cases: [string, string, string][] = [
    ['github.com', 'https://github.com/o/r/raw/' + SHA + '/', 'https://github.com/o/r/raw/' + SHA + '/docs/a.png'],
    ['gitlab.com', 'https://gitlab.com/o/r/-/raw/' + SHA + '/', 'https://gitlab.com/o/r/-/raw/' + SHA + '/docs/a.png'],
    ['codeberg.org', 'https://codeberg.org/o/r/raw/commit/' + SHA + '/', 'https://codeberg.org/o/r/raw/commit/' + SHA + '/docs/a.png'],
  ];
  for (const [host, base, want] of cases) {
    assert.equal(rawImageBase(host, 'o', 'r', SHA), base, host);
    assert.equal(md('![x](docs/a.png)', base), `<p><img src="${want}" alt="x" ${IMG}></p>`, host);
    assert.equal(md('<img src="./docs/a.png" alt="x">', base), `<img src="${want}" alt="x" ${IMG}>`, host);
    assert.equal(md('![x](/docs/a.png)', base), `<p><img src="${want}" alt="x" ${IMG}></p>`, `${host} repo-root relative`);
  }
  assert.equal(rawImageBase('sourceforge.net', 'o', 'r', SHA), null);
  assert.equal(rawImageBase('evil.example', 'o', 'r', SHA), null);
});

test('R3 no raw url for the forge (SourceForge): a relative image is a link to the pinned file', () => {
  assert.equal(md('![x](docs/a.png)', null), `<p><a href="${B}docs/a.png" ${EXT}>x${HINT}</a></p>`);
  assert.equal(md('[![x](docs/a.png)](https://example.org/)', null), `<p><a href="https://example.org/" ${EXT}>x${HINT}</a></p>`);
});

test('R3 path traversal is refused: the image is dropped to its alt text', () => {
  for (const bad of ['../../x.png', '../x.png', 'a/../../x.png', '/../x.png', '%2e%2e/x.png', 'a/%2E%2E/%2e%2e/x.png', '.%2e/x.png', '..%2fx.png', 'a%5cb.png', 'a\\b.png', '%zz.png']) {
    assert.equal(md(`<img src="${bad}" alt="alt">`), 'alt', bad);
    assert.equal(md(`<img src="${bad}" alt="alt">`, null), 'alt', `${bad} (no raw base)`);
  }
  assert.equal(md('![e](a/./b/../c.png?raw=true#f)'), `<p><img src="${RAW}a/c.png?raw=true#f" alt="e" ${IMG}></p>`, 'dot segments inside the repository are normalised');
});

test('R3 absolute images on the allowed hosts are kept with lazy / async / no-referrer; the source is normalised', () => {
  for (const host of ['github.com', 'gitlab.com', 'codeberg.org', 'sourceforge.net', 'sourceforge.io', 'azip.sourceforge.io', 'a.b.sourceforge.io']) {
    assert.equal(md(`![x](https://${host}/p/a.png)`), `<p><img src="https://${host}/p/a.png" alt="x" ${IMG}></p>`, host);
  }
  assert.equal(md('![x](https://GITHUB.com/a.png)'), `<p><img src="https://github.com/a.png" alt="x" ${IMG}></p>`);
  assert.equal(md('![x](//github.com/a.png)'), `<p><img src="https://github.com/a.png" alt="x" ${IMG}></p>`);
});

test('R3 absolute images elsewhere are not loaded: a link (or text inside a link)', () => {
  for (const src of [
    'https://example.org/a.png', 'http://github.com/a.png', 'https://github.com.evil.example/a.png', 'https://evilgithub.com/a.png',
    'https://raw.githubusercontent.com/o/r/m/a.png', 'https://www.github.com/a.png', 'https://foo.sourceforge.net/a.png', 'https://sourceforge.io.evil.example/a.png',
    'https://github.com:8443/a.png', 'https://img.shields.io.evil.example/x.svg', 'https://www.img.shields.io/x.svg', 'https://b.fsdn.com/a.png', 'https://fsdn.com/a.png', 'https://a.fsdn.com.evil.example/a.png', 'http://a.fsdn.com/a.png',
  ]) {
    assert.equal(md(`![x](${src})`), `<p><a href="${src}" ${EXT}>x${HINT}</a></p>`, src);
    assert.equal(md(`[![x](${src})](https://example.org/l)`), `<p><a href="https://example.org/l" ${EXT}>x${HINT}</a></p>`, `${src} inside a link`);
  }
});

test('R3 azip-like README: three linked images stay <img>, each inside its <a href>; a missing alt inside a link is "image"', () => {
  const html = md(AZIP_MD);
  const linked = [...html.matchAll(/<a href="(https:\/\/azip\.sourceforge\.io\/[^"]+)" [^>]*><img src="(https:\/\/azip\.sourceforge\.io\/[^"]+)" alt="([^"]*)"/g)].map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(linked, [
    ['https://azip.sourceforge.io/azip_recomp.png', 'https://azip.sourceforge.io/azip_recomp_mini.png', 'image'],
    ['https://azip.sourceforge.io/azip_tree.png', 'https://azip.sourceforge.io/azip_tree_mini.png', 'Tree view'],
    ['https://azip.sourceforge.io/azip_stats.png', 'https://azip.sourceforge.io/azip_stats_mini.png', 'Statistics'],
  ]);
  assert.equal(html.match(/<img /g)!.length, 3);
});

test('R3 an unlinked image without alt is decorative (alt="")', () => {
  assert.equal(md('<img src="https://github.com/a.png">'), `<img src="https://github.com/a.png" alt="" ${IMG}>`);
});

// ---- addresses: the shared detector (scripts/lib/emails.mts, D-J11) also covers what L1 made reachable -------------------------------------
test('F1 an address in img alt, an href, an img src or text never survives; a reserved example address is exempt project-wide (D-J11)', () => {
  const A = 'bob@acme-widgets.io';
  assert.equal(md(`<img src="https://github.com/a.png" alt="${A}">`), `<img src="https://github.com/a.png" alt="[email]" ${IMG}>`);
  assert.equal(md(`<img src="https://github.com/${A}/a.png" alt="x">`), `<img alt="x" ${IMG}>`);
  assert.equal(md(`<img src="docs/${A}.png" alt="x">`), `<img alt="x" ${IMG}>`);
  assert.equal(md(`<a href="https://github.com/${A}">x</a>`), `<p><a ${REL}>x</a></p>`, 'href removed: no target, no new-tab hint');
  for (const src of [`<a href="mailto:${A}">x</a>`, `![${A}](https://github.com/a.png "${A}")`, `text ${A}`, `<span>${A}</span>`]) assert.ok(!md(src).includes('acme-widgets'), src);
  assert.equal(md('alice@example.org'), '<p>alice@example.org</p>');
});

// ---- allowed hosts and CSP --------------------------------------------------------------------------------------------
test('image host list: exact hosts, subdomains of sourceforge.io only', () => {
  for (const h of IMAGE_HOSTS) assert.ok(isImageHostAllowed(h), h);
  assert.ok(isImageHostAllowed('azip.sourceforge.io'));
  for (const h of ['img.shields.io', 'badgen.net', 'badges.gitter.im', 'api.reuse.software', 'codecov.io', 'readthedocs.org']) assert.ok(isImageHostAllowed(h), `badge host ${h} (owner feedback #3)`);
  for (const h of ['img.shields.io.evil.example', 'www.img.shields.io', 'shields.io', 'gitter.im', 'sourceforge.io.evil.example', 'xsourceforge.io', '.sourceforge.io', 'www.github.com', 'foo.sourceforge.net', 'raw.githubusercontent.com', 'github.com.evil.example', '']) assert.ok(!isImageHostAllowed(h), h);
});

test('CSP img-src: the owner list plus the justified additions (raw.githubusercontent.com for the 302, the README badge hosts of owner feedback #3, img.shields.io also serving the D-J37 crate badge), nothing else; the meta tag carries it', () => {
  assert.deepEqual(imgSrcHosts(), ['https://github.com', 'https://gitlab.com', 'https://codeberg.org', 'https://sourceforge.net', 'https://sourceforge.io', 'https://a.fsdn.com', 'https://*.sourceforge.io', 'https://raw.githubusercontent.com', 'https://img.shields.io', 'https://badgen.net', 'https://badges.gitter.im', 'https://api.reuse.software', 'https://codecov.io', 'https://readthedocs.org']);
  const csp = buildCsp({ scriptHashes: ["'sha256-a'"], styleHashes: [] });
  assert.ok(csp.split('; ').includes("img-src 'self' data: https://github.com https://gitlab.com https://codeberg.org https://sourceforge.net https://sourceforge.io https://a.fsdn.com https://*.sourceforge.io https://raw.githubusercontent.com https://img.shields.io https://badgen.net https://badges.gitter.im https://api.reuse.software https://codecov.io https://readthedocs.org"), csp);
  // the delivered form (GitHub Pages: <meta> only): the same policy, verbatim, and no readme-assets rule anywhere
  const tag = injectMetaCsp('<head>', csp).slice('<head>'.length);
  assert.equal(tag, `<meta http-equiv="Content-Security-Policy" data-alire-csp content="${csp}">`);
  assert.ok(!tag.includes('readme-assets'));
});

test('R3 an image URL with credentials is never an <img> (the address detector then drops the link too)', () => {
  assert.ok(!md('![x](https://u@github.com/a.png)').includes('<img'));
});
