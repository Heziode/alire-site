// tools/*.mjs dist linters (doc 11:324-336, 283-287; criterion 15): a failing and a passing fixture per rule,
// exit 1 with file:line on violation, exit 2 on operational error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lint as dates } from '../../tools/check-dates.mjs';
import { lint as claims } from '../../tools/lint-claims.mjs';
import { lint as third } from '../../tools/check-third-party.mjs';
import { lint as sinks } from '../../tools/lint-sinks.mjs';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'tools');

function fixture(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'lint-fixture-'));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const page = (body: string, head = '') => `<!doctype html>\n<html><head><title>t</title>${head}</head>\n<body>\n${body}\n</body></html>\n`;
const cli = (tool: string, ...args: string[]) => spawnSync(process.execPath, [join(TOOLS, tool), ...args], { encoding: 'utf8' });

// ---------------------------------------------------------------- check-dates
test('check-dates: passing fixture (fact/chip/freshness each contain <time datetime>)', () => {
  const f = fixture({ 'a.html': page('<p class="fact"><time datetime="2026-12-05">5 Dec</time></p><span class="chip x"><b><time datetime="2026-01-01T00:00:00Z">y</time></b></span><div class="freshness"><time datetime="2026-12-05">z</time></div>') });
  try { assert.deepEqual(dates([f.dir]), []); } finally { f.done(); }
});
test('check-dates: failing fixture reports file:line for each class; empty datetime counts as missing', () => {
  const f = fixture({ 'sub/a.html': page('<p class="fact">no date</p>\n<span class="chip">x</span>\n<div class="freshness"><time datetime="">y</time></div>\n<time class="fact" datetime="2026-01-01">self</time>') });
  try {
    const v = dates([f.dir]);
    assert.deepEqual(v.map((x: any) => [x.file, x.line]), [['sub/a.html', 4], ['sub/a.html', 5], ['sub/a.html', 6], ['sub/a.html', 7]]);
  } finally { f.done(); }
});
test('check-dates: CLI exit 1 with file:line, 0 when clean, 2 on missing dir / no HTML', () => {
  const bad = fixture({ 'a.html': page('<p class="fact">x</p>') });
  const ok = fixture({ 'a.html': page('<p class="fact"><time datetime="2026-01-01">x</time></p>') });
  const empty = fixture({ 'a.txt': 'x' });
  try {
    const r = cli('check-dates.mjs', bad.dir);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^a\.html:4: dates: /m);
    assert.equal(cli('check-dates.mjs', ok.dir).status, 0);
    assert.equal(cli('check-dates.mjs', join(bad.dir, 'missing')).status, 2);
    assert.equal(cli('check-dates.mjs', empty.dir).status, 2);
  } finally { bad.done(); ok.done(); empty.done(); }
});

// ---------------------------------------------------------------- lint-claims
test('lint-claims: each forbidden word fails, with line numbers inside multi-line text', () => {
  const f = fixture({ 'a.html': page('<p>fine</p>\n<p>This is\nOfficial.</p>\n<p>Proved and PROVEN, endorsed by all, a zero-touch flow</p>') });
  try {
    const v = claims([f.dir]);
    assert.deepEqual(v.map((x: any) => [x.line, x.message]), [
      [6, 'forbidden claim "Official"'],
      [7, 'forbidden claim "Proved"'],
    ]);
  } finally { f.done(); }
});
test('lint-claims: every pattern is detected', () => {
  for (const w of ['proved', 'proven', 'official', 'endorsed', 'zero-touch']) {
    const f = fixture({ 'a.html': page(`<p>x ${w} y</p>`) });
    try { assert.equal(claims([f.dir]).length, 1, w); } finally { f.done(); }
  }
});
test('lint-claims: passing fixture; data-user-content, script and style are excluded; \\b respected', () => {
  const f = fixture({ 'a.html': page('<p>approved improvement</p><div data-user-content><p>the official <b>proven</b> thing</p></div><script>var official=1</script><style>.proven{}</style>') });
  try { assert.deepEqual(claims([f.dir]), []); } finally { f.done(); }
});
test('lint-claims: data-upstream-content (upstream docs body) is excluded; the docs chrome around it is still linted', () => {
  const body = '<div class="prose-md docs-content" data-upstream-content><h2>Spec</h2><p>code that is proved safe; no official <b>endorsed</b> list</p></div>';
  const ok = fixture({ 'docs/a.html': page(`<h1>Documentation</h1><nav class="docs-toc"><a href="#x">Spec</a></nav>\n${body}`) });
  try { assert.deepEqual(claims([ok.dir]), []); } finally { ok.done(); }
  // the same words in the title, a notice, the TOC or after the container are OUR wording: each one fails
  const bad = fixture({ 'docs/a.html': page(`<h1>Official documentation</h1>\n<p class="notice">proved</p>\n<nav class="docs-toc"><a href="#x">endorsed</a></nav>\n${body}\n<footer>proven</footer>`) });
  try {
    assert.deepEqual(claims([bad.dir]).map((x: any) => [x.file, x.line, x.message]), [
      ['docs/a.html', 4, 'forbidden claim "Official"'],
      ['docs/a.html', 5, 'forbidden claim "proved"'],
      ['docs/a.html', 6, 'forbidden claim "endorsed"'],
      ['docs/a.html', 8, 'forbidden claim "proven"'],
    ]);
  } finally { bad.done(); }
  // only lint-claims knows the attribute: the other linters still look inside
  const other = fixture({ 'a.html': page('<div data-upstream-content><p class="fact">no date</p><img src="https://evil.example/x.png"></div>') });
  try {
    assert.equal(dates([other.dir]).length, 1, 'check-dates still applies');
    assert.equal(third([other.dir]).length, 1, 'check-third-party still applies');
  } finally { other.done(); }
});
test('lint-claims: CLI exit codes', () => {
  const bad = fixture({ 'a.html': page('<p>zero-touch</p>') });
  try {
    const r = cli('lint-claims.mjs', bad.dir);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^a\.html:4: claims: /m);
    assert.equal(cli('lint-claims.mjs', join(bad.dir, 'nope')).status, 2);
  } finally { bad.done(); }
});

// ---------------------------------------------------------------- check-third-party
test('check-third-party: passing fixture (relative targets, off-origin <a>, canonical link, data: URI)', () => {
  const f = fixture({
    'a.html': page('<a href="https://example.org/x">out</a><img src="./i.png" srcset="./i.png 1x"><script src="./a.js"></script><img src="data:image/png;base64,AA==">', '<link rel="canonical" href="https://alire.ada.dev/a.html"><link rel="stylesheet" href="./a.css">'),
    'a.css': '@font-face{src:url(./f.woff2)}a{background:url("data:image/svg+xml,x")}',
    'a.js': 'fetch("./api/v1/index.json");',
  });
  try { assert.deepEqual(third([f.dir]), []); } finally { f.done(); }
});
test('check-third-party: failing fixtures per element kind, CSS and JS', () => {
  const f = fixture({
    'a.html': page(
      '<script src="https://cdn.example/x.js"></script>\n<img src="//evil.example/i.png">\n<img srcset="./a.png 1x, https://evil.example/b.png 2x">\n<iframe src="https://e.example"></iframe>\n<div style="background:url(https://e.example/x.png)"></div>\n<script>fetch("https://api.example/x")</script>',
      '<link rel="stylesheet" href="https://fonts.example/css"><style>@import url("https://fonts.example/a.css");</style>',
    ),
    'a.css': '@font-face{src:url(https://fonts.example/f.woff2)}',
    'a.js': 'new WebSocket("wss://e.example");\nnavigator.sendBeacon("https://e.example/b")',
  });
  try {
    const v = third([f.dir]);
    const where = v.map((x: any) => `${x.file}:${x.line}`);
    for (const w of ['a.html:2', 'a.html:4', 'a.html:5', 'a.html:6', 'a.html:7', 'a.html:8', 'a.html:9', 'a.css:1', 'a.js:1', 'a.js:2']) assert.ok(where.includes(w), `${w} in ${where}`);
    assert.equal(v.length, 11);
  } finally { f.done(); }
});
test('check-third-party (D-J28): a README <img> on a forge host passes; every other third-party target still fails', () => {
  const user = (inner: string) => `<div data-user-content>${inner}</div>`;
  const ok = fixture({ 'a.html': page(user(['github.com', 'gitlab.com', 'codeberg.org', 'sourceforge.net', 'sourceforge.io', 'azip.sourceforge.io', 'a.fsdn.com'].map((h) => `<a href="https://${h}/x"><img src="https://${h}/a.png"></a>`).join('\n'))) });
  const bad = fixture({ 'a.html': page([
    '<img src="https://github.com/a.png">', // forge host, but outside a README
    user('<img src="https://example.org/a.png">'), // README, other host
    user('<img src="http://github.com/a.png">'), // README, not https
    user('<img src="https://raw.githubusercontent.com/o/r/m/a.png">'), // the redirect host is CSP-only, never emitted
    user('<img src="https://github.com.evil.example/a.png">'),
    user('<img src="https://u@github.com/a.png">'),
    user('<img src="//github.com/a.png">'),
    user('<script src="https://github.com/a.js"></script>'), // README, forge host, but not an image
    user('<img srcset="https://github.com/a.png 2x" src="./a.png">'),
  ].join('\n')) });
  try {
    assert.deepEqual(third([ok.dir]), []);
    assert.deepEqual(third([bad.dir]).map((v: any) => v.line), [4, 5, 6, 7, 8, 9, 10, 11, 12]);
  } finally { ok.done(); bad.done(); }
});
test('check-third-party (D-J37): the badge <img> (data-badge-img, exact shields.io endpoint src) passes; the same host anywhere else fails', () => {
  const good = 'https://img.shields.io/endpoint?url=https%3A%2F%2Fx.example%2Fbadges%2Fa.json';
  const ok = fixture({ 'a.html': page(`<img data-badge-img src="${good}" alt="a">`) });
  const bad = fixture({ 'a.html': page([
    `<img src="${good}">`, // no badge marker
    `<div><img data-badge-img src="https://img.shields.io/x.svg"></div>`, // marker, wrong shape, outside a README (in a README it is a badge image, owner feedback #3)
    '<img data-badge-img src="https://evil.example/endpoint?url=a">', // marker, wrong host
    `<script data-badge-img src="${good}"></script>`, // marker, not an image
  ].join('\n')) });
  try {
    assert.deepEqual(third([ok.dir]), []);
    assert.deepEqual(third([bad.dir]).map((v: any) => v.line), [4, 5, 6, 7]);
  } finally { ok.done(); bad.done(); }
});
test('F6: <link> exemption only for rel canonical/alternate; canonical combined with a fetching rel, or no/unknown rel, is flagged', () => {
  const ok = fixture({ 'a.html': page('', '<link rel="canonical" href="https://x.example/a"><link rel="alternate" href="https://x.example/f.xml"><link rel="alternate canonical" href="https://x.example/b">') });
  const bad = fixture({ 'a.html': page('', ['canonical preload', 'canonical stylesheet', 'canonical modulepreload', 'canonical prefetch', 'canonical icon', 'alternate stylesheet', 'manifest', 'preconnect', 'bogus', ''].map((r) => `<link rel="${r}" href="https://x.example/r">`).join('\n')) });
  try {
    assert.deepEqual(third([ok.dir]), []);
    assert.equal(third([bad.dir]).length, 10);
    assert.deepEqual(third([bad.dir]).map((v: any) => v.line), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  } finally { ok.done(); bad.done(); }
});
test('F6: meta refresh to an off-origin URL is flagged; relative or same-origin refresh is not', () => {
  const bad = fixture({ 'a.html': page('', '<meta http-equiv="refresh" content="0; url=https://evil.example/x"><meta http-equiv="Refresh" content="5;URL=\'//evil.example/y\'">') });
  const ok = fixture({ 'a.html': page('', '<meta http-equiv="refresh" content="0; url=../x.html"><meta http-equiv="refresh" content="30"><meta name="description" content="url=https://e.example">') });
  try {
    assert.deepEqual(third([bad.dir]).map((v: any) => v.message), ['off-origin <meta http-equiv=refresh> https://evil.example/x', 'off-origin <meta http-equiv=refresh> //evil.example/y']);
    assert.deepEqual(third([ok.dir]), []);
  } finally { bad.done(); ok.done(); }
});
test('check-third-party: CLI exit codes', () => {
  const bad = fixture({ 'a.html': page('<img src="https://e.example/i.png">') });
  try {
    const r = cli('check-third-party.mjs', bad.dir);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^a\.html:4: third-party: /m);
    assert.equal(cli('check-third-party.mjs', join(bad.dir, 'nope')).status, 2);
  } finally { bad.done(); }
});

// ---------------------------------------------------------------- lint-sinks
test('lint-sinks: every sink is detected with its line', () => {
  const src = ['a.innerHTML = x;', 'a.outerHTML = x;', 'a.insertAdjacentHTML("beforeend", x);', 'document.write(x);', 'eval(x);', 'new Function("return 1");', 'setTimeout("go()", 5);', 'setInterval(`go()`, 5);'].join('\n');
  const f = fixture({ 'a.js': src });
  try {
    const v = sinks([f.dir]);
    assert.deepEqual(v.map((x: any) => x.line), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.ok(v.every((x: any) => x.file === `${f.dir}/a.js`));
  } finally { f.done(); }
});
test('lint-sinks: passing fixture (function-argument timers, textContent, retrieval of "evaluate")', () => {
  const f = fixture({ 'a.js': 'setTimeout(() => go(), 5);\nsetTimeout(go, 5);\nel.textContent = x;\nconst evaluate = 1; evaluate(2);\n' });
  try { assert.deepEqual(sinks([f.dir]), []); } finally { f.done(); }
});
test('lint-sinks: inline <script> in HTML is scanned; JSON script blocks are not', () => {
  const f = fixture({ 'a.html': page('<script type="application/json">{"innerHTML":1}</script>\n<script>\nel.innerHTML = 1;\n</script>') });
  try {
    const v = sinks([f.dir]);
    assert.equal(v.length, 1);
    assert.equal(v[0].line, 6);
  } finally { f.done(); }
});
test('lint-sinks: scope — _astro/ bundles and the Astro island runtime are framework output (skipped); our own inline script on the same page is still checked', () => {
  const island = 'customElements.define(`astro-island`,class extends HTMLElement{connectedCallback(){this.innerHTML=1}})';
  const f = fixture({
    '_astro/client.js': 'el.innerHTML = 1;',
    'assets/site.js': 'ok();',
    'a.html': page(`<script>${island}</script>\n<script>\nel.innerHTML = 2;\n</script>`),
  });
  try {
    const v = sinks([f.dir]);
    assert.equal(v.length, 1);
    assert.deepEqual([v[0].file.endsWith('/a.html'), v[0].line], [true, 6]);
  } finally { f.done(); }
});
test('F4: site-authored sources are linted even though compiled bundles in _astro/ are skipped (svelte, astro, ts, mjs)', () => {
  const f = fixture({
    'src/A.svelte': '<script>\n  let el;\n  const f = () => { el.innerHTML = "x"; };\n</script>\n<div>{@html raw}</div>\n<p>{@html ok}</p>',
    'src/b.astro': '---\nconst a = 1;\n---\n<div set:html={x} />\n<script>\n  document.write("x");\n</script>',
    'src/c.ts': 'export const f = () => eval("1");',
    'src/d.mjs': 'setTimeout("go()", 1);',
    'src/clean.svelte': '<p>{text}</p>',
    '_astro/compiled.js': 'el.innerHTML = 1;',
  });
  try {
    const v = sinks([f.dir]).map((x: any) => `${x.file.slice(f.dir.length + 1)}:${x.line}:${x.message.split(' ')[0]}`);
    assert.deepEqual(v, ['src/A.svelte:3:innerHTML', 'src/A.svelte:5:{@html}', 'src/A.svelte:6:{@html}', 'src/b.astro:4:set:html', 'src/b.astro:6:document.write', 'src/c.ts:1:eval', 'src/d.mjs:1:string']);
  } finally { f.done(); }
});
test('F4: a template sink is accepted only with a lint-sinks-allow marker WITH a reason on the same or previous line', () => {
  const f = fixture({
    'src/ok1.astro': '<div set:html={a} /> {/* lint-sinks-allow: sanitizer output */}',
    'src/ok2.svelte': '<!-- lint-sinks-allow: sanitizer output -->\n{@html a}',
    'src/bad1.astro': '{/* lint-sinks-allow: */}\n<div set:html={a} />',
    'src/bad2.svelte': '<!-- lint-sinks-allow: reason -->\n\n{@html a}',
    'src/bad3.ts': '// lint-sinks-allow: no marker for JS sinks\nel.innerHTML = 1;',
  });
  try {
    const v = sinks([f.dir]).map((x: any) => x.file.slice(f.dir.length + 1) + ':' + x.line);
    assert.deepEqual(v, ['src/bad1.astro:2', 'src/bad2.svelte:3', 'src/bad3.ts:2']);
  } finally { f.done(); }
});
test('R2-P2: one lint-sinks-allow marker exempts exactly ONE template sink occurrence', () => {
  const M = '{/* lint-sinks-allow: sanitized in this build */}';
  const f = fixture({
    // R2 finding: a marker on one sink's line no longer exempts a different sink on the following line
    'src/next.astro': `<div set:html={a} /> ${M}\n<div set:html={b} />`,
    // two sinks on one line, one marker: the first is covered, the second (set:html) is reported
    'src/same1.svelte': `{@html a}<div set:html={b} /> <!-- lint-sinks-allow: a is sanitized -->`,
    // two sinks on one line, two markers: both covered
    'src/same2.astro': `<div set:html={a} /> ${M} <div set:html={b} /> ${M}`,
    // a marker alone on a line covers ONE sink of the next line: the second sink there is reported
    'src/below1.svelte': '<!-- lint-sinks-allow: a is sanitized -->\n{@html a} {@html b}',
    // ... and nothing on the line after that
    'src/below2.svelte': '<!-- lint-sinks-allow: a is sanitized -->\n{@html a}\n{@html b}',
    // a marker alone on a line, then a single sink: covered
    'src/below3.svelte': '<!-- lint-sinks-allow: a is sanitized -->\n{@html a}',
  });
  try {
    const v = sinks([f.dir]).map((x: any) => `${x.file.slice(f.dir.length + 1)}:${x.line}:${x.message.split(' ')[0]}`);
    assert.deepEqual(v, ['src/below1.svelte:2:{@html}', 'src/below2.svelte:3:{@html}', 'src/next.astro:2:set:html', 'src/same1.svelte:1:set:html']);
    assert.match(sinks([f.dir])[0].message, /without its own "lint-sinks-allow: <reason>" audit marker \(one marker exempts one sink\)/);
  } finally { f.done(); }
});
test('lint-sinks: only _astro files and nothing else scanned -> still exit-2 class (nothing to scan)', () => {
  const f = fixture({ '_astro/client.js': 'el.innerHTML = 1;' });
  try { assert.equal(cli('lint-sinks.mjs', f.dir).status, 2); } finally { f.done(); }
});
test('lint-sinks: CLI exit 1 with file:line, 2 when nothing to scan or dir missing', () => {
  const bad = fixture({ 'a.js': 'ok();\nel.innerHTML = 1;' });
  const none = fixture({ 'a.txt': 'x' });
  try {
    const r = cli('lint-sinks.mjs', bad.dir);
    assert.equal(r.status, 1);
    assert.ok(r.stdout.includes(`${bad.dir}/a.js:2: sink: innerHTML`));
    assert.equal(cli('lint-sinks.mjs', none.dir).status, 2);
    assert.equal(cli('lint-sinks.mjs', join(bad.dir, 'nope')).status, 2);
  } finally { bad.done(); none.done(); }
});

// ---------------------------------------------------------------- runner
test('lint-dist (D-J28): a leftover dist/readme-assets/ fails, its absence passes', () => {
  const ok = fixture({ 'dist/a.html': page('<p>x</p>'), 'pub/a.js': 'var a=1;', 'src/a.ts': 'export {};' });
  const bad = fixture({ 'dist/a.html': page('<p>x</p>'), 'dist/readme-assets/png/aa.png': 'x', 'pub/a.js': 'var a=1;', 'src/a.ts': 'export {};' });
  try {
    assert.equal(cli('lint-dist.mjs', join(ok.dir, 'dist'), join(ok.dir, 'pub'), join(ok.dir, 'src')).status, 0);
    const r = cli('lint-dist.mjs', join(bad.dir, 'dist'), join(bad.dir, 'pub'), join(bad.dir, 'src'));
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^readme-assets:1: readme-assets: dist\/readme-assets\/ must not exist/m);
  } finally { ok.done(); bad.done(); }
});
test('lint-dist (lot 4A): no shiki runtime in dist: a .wasm file or script code naming it fails; highlighted markup (class="shiki") passes', () => {
  const src = { 'pub/a.js': 'var a=1;', 'src/a.ts': 'export {};' };
  const ok = fixture({ 'dist/a.html': page('<pre class="shiki"><code>x</code></pre><script>var a=1</script>'), 'dist/_astro/a.js': 'var shikiTheme=1', ...src });
  const wasm = fixture({ 'dist/a.html': page('<p>x</p>'), 'dist/_astro/onig.wasm': 'x', ...src });
  const js = fixture({ 'dist/a.html': page('<p>x</p>'), 'dist/_astro/a.js': 'import "vscode-textmate"', ...src });
  const inline = fixture({ 'dist/a.html': page('<p>x</p><script>createHighlighter()</script>'), ...src });
  const run = (f: { dir: string }) => cli('lint-dist.mjs', join(f.dir, 'dist'), join(f.dir, 'pub'), join(f.dir, 'src'));
  try {
    assert.equal(run(ok).status, 0);
    for (const [f, what] of [[wasm, /_astro\/onig\.wasm:1: no-shiki-runtime: no \.wasm/], [js, /_astro\/a\.js:1: no-shiki-runtime: script code mentions "vscode-textmate"/], [inline, /a\.html:1: no-shiki-runtime: script code mentions "createHighlighter"/]] as const) {
      const r = run(f);
      assert.equal(r.status, 1);
      assert.match(r.stdout, what);
    }
  } finally { ok.done(); wasm.done(); js.done(); inline.done(); }
});
test('lint-dist (lot G2a): shiki is allowed in the Code page script only: a chunk that only Code pages load passes; another page loading it, or no page, fails', () => {
  const src = { 'pub/a.js': 'var a=1;', 'src/a.ts': 'export {};' };
  const code = 'let m=await import(`./syn.js`);'; // the form Vite emits for a dynamic import of a chunk
  const syn = 'var createHighlighterCore=1';
  const codePage = page('<script type="module" src="/_astro/code.js"></script>');
  const only = fixture({ 'dist/crates/hal/code.html': codePage, 'dist/_astro/code.js': code, 'dist/_astro/syn.js': syn, ...src });
  const shared = fixture({ 'dist/crates/hal/code.html': codePage, 'dist/index.html': page('<script type="module" src="/_astro/code.js"></script>'), 'dist/_astro/code.js': code, 'dist/_astro/syn.js': syn, ...src });
  const orphan = fixture({ 'dist/index.html': page('<p>x</p>'), 'dist/_astro/syn.js': syn, ...src });
  const run = (f: { dir: string }) => cli('lint-dist.mjs', join(f.dir, 'dist'), join(f.dir, 'pub'), join(f.dir, 'src'));
  try {
    assert.equal(run(only).status, 0);
    const r1 = run(shared);
    assert.equal(r1.status, 1);
    assert.match(r1.stdout, /_astro\/syn\.js:1: no-shiki-runtime: script code mentions "createHighlighter": shiki must not ship to the browser \(a page other than the Code page loads it\)/);
    const r2 = run(orphan);
    assert.equal(r2.status, 1);
    assert.match(r2.stdout, /_astro\/syn\.js:1: no-shiki-runtime: script code mentions "createHighlighter": shiki must not ship to the browser \(no page loads it\)/);
  } finally { only.done(); shared.done(); orphan.done(); }
});
test('lint-dist (review G2 r1, F1): an ordinary page that reaches a Shiki chunk the Code page also loads fails, through an inline import or a modulepreload', () => {
  const src = { 'pub/a.js': 'var a=1;', 'src/a.ts': 'export {};' };
  const code = 'let m=await import(`./syn.js`);';
  const syn = 'var createHighlighterCore=1';
  const codePage = page('<script type="module" src="/_astro/code.js"></script>');
  const inlineImport = fixture({ 'dist/crates/hal/code.html': codePage, 'dist/index.html': page('<script type="module">import("./_astro/syn.js")</script>'), 'dist/_astro/code.js': code, 'dist/_astro/syn.js': syn, ...src });
  const preload = fixture({ 'dist/crates/hal/code.html': codePage, 'dist/index.html': page('<link rel="modulepreload" href="/_astro/syn.js"><p>x</p>'), 'dist/_astro/code.js': code, 'dist/_astro/syn.js': syn, ...src });
  const run = (f: { dir: string }) => cli('lint-dist.mjs', join(f.dir, 'dist'), join(f.dir, 'pub'), join(f.dir, 'src'));
  try {
    for (const f of [inlineImport, preload]) {
      const r = run(f);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /_astro\/syn\.js:1: no-shiki-runtime: script code mentions "createHighlighter": shiki must not ship to the browser \(a page other than the Code page loads it\)/);
    }
  } finally { inlineImport.done(); preload.done(); }
});
test('lint-dist (review G2 r2, F3): a reference with a query or a fragment still reaches its chunk: script src ?v=1, modulepreload #x, inline import ?v=1 each fail', () => {
  const src = { 'pub/a.js': 'var a=1;', 'src/a.ts': 'export {};' };
  const code = 'let m=await import(`./syn.js`);';
  const syn = 'var createHighlighterCore=1';
  const codePage = page('<script type="module" src="/_astro/code.js"></script>');
  const variants = {
    scriptQuery: page('<script type="module" src="/_astro/syn.js?v=1"></script>'),
    preloadFragment: page('<link rel="modulepreload" href="/_astro/syn.js#x"><p>x</p>'),
    inlineQuery: page('<script type="module">import("./_astro/syn.js?v=1")</script>'),
  };
  const dirs = Object.entries(variants).map(([name, html]) => [name, fixture({ 'dist/crates/hal/code.html': codePage, 'dist/index.html': html, 'dist/_astro/code.js': code, 'dist/_astro/syn.js': syn, ...src })] as const);
  try {
    for (const [name, f] of dirs) {
      const r = cli('lint-dist.mjs', join(f.dir, 'dist'), join(f.dir, 'pub'), join(f.dir, 'src'));
      assert.equal(r.status, 1, name);
      assert.match(r.stdout, /_astro\/syn\.js:1: no-shiki-runtime: script code mentions "createHighlighter": shiki must not ship to the browser \(a page other than the Code page loads it\)/, name);
    }
  } finally { for (const [, f] of dirs) f.done(); }
});
test('lint-dist runner: worst exit code wins (2 > 1 > 0) and every linter runs', () => {
  const ok = fixture({ 'dist/a.html': page('<p>x</p><script>var a=1</script>'), 'pub/a.js': 'var a=1;', 'src/a.ts': 'export {};' });
  const bad = fixture({ 'dist/a.html': page('<p>proven</p>'), 'pub/a.js': 'var a=1;', 'src/a.ts': 'export {};' });
  try {
    assert.equal(cli('lint-dist.mjs', join(ok.dir, 'dist'), join(ok.dir, 'pub'), join(ok.dir, 'src')).status, 0);
    const r = cli('lint-dist.mjs', join(bad.dir, 'dist'), join(bad.dir, 'pub'), join(bad.dir, 'src'));
    assert.equal(r.status, 1);
    assert.match(r.stdout, /check-dates: ok/);
    assert.match(r.stdout, /lint-sinks: ok/);
    assert.equal(cli('lint-dist.mjs', join(bad.dir, 'missing'), join(bad.dir, 'pub'), join(bad.dir, 'src')).status, 2);
  } finally { ok.done(); bad.done(); }
});
