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
test('lint-dist runner: worst exit code wins (2 > 1 > 0) and every linter runs', () => {
  const ok = fixture({ 'dist/a.html': page('<p>x</p><script>var a=1</script>'), 'pub/a.js': 'var a=1;' });
  const bad = fixture({ 'dist/a.html': page('<p>proven</p>'), 'pub/a.js': 'var a=1;' });
  try {
    assert.equal(cli('lint-dist.mjs', join(ok.dir, 'dist'), join(ok.dir, 'pub')).status, 0);
    const r = cli('lint-dist.mjs', join(bad.dir, 'dist'), join(bad.dir, 'pub'));
    assert.equal(r.status, 1);
    assert.match(r.stdout, /check-dates: ok/);
    assert.match(r.stdout, /lint-sinks: ok/);
    assert.equal(cli('lint-dist.mjs', join(bad.dir, 'missing'), join(bad.dir, 'pub')).status, 2);
  } finally { ok.done(); bad.done(); }
});
