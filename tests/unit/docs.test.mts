import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EMAIL_PLACEHOLDER, INDEX_ORDER, aepTitle, hideEmailsInRaw, kramdownId, rawDocsInInventory, renderDocument, type Ctx } from '../../scripts/lib/docs.mts';
import { decodeObf } from './helpers.mts';
import { emailHits } from '../support/emails.mts';
import { maskEmails, scanEmails } from '../../scripts/lib/emails.mts';
import { buildToc, pageToc } from '../../src/lib/toc.ts';
import { rootPrefix } from '../../src/lib/paths.ts';
import { root } from './helpers.mts';

const slug = (t: string, used = new Map<string, number>()) => kramdownId(t, used);

// Real headings of the alire docs (release/2.1); the expected ids are the ones the live Jekyll/kramdown site serves
// (verified against the legacy _site/docs/index.html: 159/159 ids identical).
const REAL: [string, string][] = [
  ['Downloading, compiling and running an executable crate', 'downloading-compiling-and-running-an-executable-crate'],
  ['Migration of an existing Ada/SPARK project to Alire', 'migration-of-an-existing-adaspark-project-to-alire'],
  ['1: Using Alire GPR project file', 'using-alire-gpr-project-file'], // leading digits stripped
  ['2: Using your own GPR project file(s)', 'using-your-own-gpr-project-files'],
  ['Automated publishing (TL;DR.)', 'automated-publishing-tldr'],
  ['Publishing to a local/private index', 'publishing-to-a-localprivate-index'],
  ['External kinds: command-line tools', 'external-kinds-command-line-tools'], // hyphen kept
  ['When to use crate configuration?', 'when-to-use-crate-configuration'],
  ['New `--format` global switch to produce structured output', 'new---format-global-switch-to-produce-structured-output'], // code span keeps --
  ['Find dependents of a release with `alr show --dependents', 'find-dependents-of-a-release-with-alr-show-dependents'], // unclosed backtick: typographic -- vanishes
  ['`dependencies.git.keep_repository`', 'dependenciesgitkeeprepository'], // underscore stripped, as kramdown does
];
test('kramdownId reproduces the live kramdown anchors for real headings', () => {
  for (const [text, id] of REAL) assert.equal(slug(text), id, text);
});

test('kramdownId: empty -> section, dedupe -1/-2, leading non-letters, case', () => {
  const used = new Map<string, number>();
  assert.equal(slug('!!!', used), 'section');
  assert.equal(slug('Settings', used), 'settings');
  assert.equal(slug('settings', used), 'settings-1');
  assert.equal(slug('SETTINGS', used), 'settings-2');
  assert.equal(slug('12 Monkeys', used), 'monkeys');
});

const ctx: Ctx = { pages: new Set(['introduction', 'settings', 'AEPs/aep-0001', 'private-crates']), assets: new Set(['alr-logo.svg']) };

test('renderDocument: ids, demotion, internal .md links -> .html, fragments inside the index page', () => {
  const a = '# Introduction\n\nSee [settings](settings#relocating) and [private](private-crates#git) and [AEP](AEPs/aep-0001) and [top](#x).\n\n## Same\n';
  const b = '# Settings\n\n## Same\n\n![logo](alr-logo.svg)\n';
  const page = renderDocument([{ slug: 'introduction', source: a }], ctx, { index: false });
  assert.match(page.html, /<h1 id="introduction">Introduction<\/h1>/);
  assert.match(page.html, /href="settings\.html#relocating"/);
  assert.match(page.html, /href="AEPs\/aep-0001\.html"/);
  assert.match(page.html, /href="#x"/);
  const idx = renderDocument([{ slug: 'introduction', source: a }, { slug: 'settings', source: b }], ctx, { index: true, firstIds: new Map([['settings', 'settings']]) });
  assert.match(idx.html, /<h2 id="introduction">/);
  assert.match(idx.html, /<h3 id="same">Same<\/h3>/, 'h2 is demoted to h3 under the page h1');
  assert.match(idx.html, /<h3 id="same-1">Same<\/h3>/, 'ids are deduped across the concatenated sections');
  assert.match(idx.html, /href="#relocating"/, 'link to an included section becomes a fragment');
  assert.match(idx.html, /href="private-crates\.html#git"/, 'link to a page the index does not include stays a page link');
  assert.match(idx.html, /src="alr-logo\.svg"/, 'local asset kept, relative');
  assert.deepEqual(idx.headings.map((h) => [h.slug, h.id]), [['introduction', 'introduction'], ['introduction', 'same'], ['settings', 'settings'], ['settings', 'same-1']]);
});

test('renderDocument: unknown page link is reported and left alone', () => {
  const r = renderDocument([{ slug: 'introduction', source: '[x](nowhere#a)' }], ctx, { index: false });
  assert.deepEqual(r.warnings, ["introduction: link to unknown page 'nowhere#a'"]);
  assert.match(r.html, /href="nowhere#a"/);
});

test('renderDocument: off-origin images become text/links (no third-party request); raw HTML and script are inert', () => {
  const src = '[![Alire](https://img.shields.io/x.svg)](https://alire.ada.dev/crates/hal.html)\n\n![solo](https://evil.example/p.png)\n\n<script>alert(1)</script>\n\n[js](javascript:alert(1))\n';
  const r = renderDocument([{ slug: 'introduction', source: src }], ctx, { index: false });
  assert.equal(r.imagesReplaced, 2);
  assert.ok(!/<img|<script|javascript:/i.test(r.html), r.html);
  assert.match(r.html, /<a href="https:\/\/alire\.ada\.dev\/crates\/hal\.html">Alire<\/a>/);
  assert.match(r.html, /<a href="https:\/\/evil\.example\/p\.png">solo<\/a>/);
});

const btns = (html: string) => [...html.matchAll(/<button type="button" hidden data-email-obf="([^"]+)"[^>]*>Show email<\/button>/g)].map((m) => decodeObf(m[1]!));
const render = (source: string) => renderDocument([{ slug: 'introduction', source }], ctx, { index: false });

test('emails: text, code blocks, <addr> and mailto: links become click-to-reveal buttons (crate-page mechanism); nothing plaintext', () => {
  const src = 'Author: A B <a.b@uni.es> and c@lab.org, [mail me](mailto:m@post.net).\n\n    Author: X <x@srv.es>\n';
  const r = render(src);
  assert.deepEqual(emailHits(r.html), []);
  assert.ok(!/mailto:|&#64;|&commat;/i.test(r.html));
  assert.deepEqual(btns(r.html), ['a.b@uni.es', 'c@lab.org', 'm@post.net', 'x@srv.es']);
  assert.match(r.html, /Author: A B <button[^>]*>Show email<\/button> and <button/, 'an <autolink> is one button, not two');
  assert.match(r.html, /mail me <button/);
});

// ---- one test per form, each on the renderer AND on the gate (same detector: scripts/lib/emails.mts) ----

test('email form: HTML entities (&#64; &#x40; &commat;, double-escaped) -- renderer obfuscates, gate detects', () => {
  const r = render('Write to a&#64;lab.org or c&#x40;d.org or e&commat;f.net.');
  assert.deepEqual(btns(r.html), ['a@lab.org', 'c@d.org', 'e@f.net']);
  assert.deepEqual(emailHits(r.html), []);
  assert.deepEqual(emailHits('a&#64;b.com'), ['a@b.com']);
  assert.deepEqual(emailHits('c&#x40;d.org'), ['c@d.org']);
  assert.deepEqual(emailHits('e&commat;f.net'), ['e@f.net']);
  assert.deepEqual(emailHits('g&amp;#64;h.io'), ['g@h.io']);
  assert.deepEqual(emailHits('no address here, @media, x@y'), []);
});

test('email form: percent-encoded -- address in a non-mailto URL drops the href (text kept, warning); in text / mailto -> button; gate URL-decodes', () => {
  const r = render('[contact form](https://forms.org/c?to=a%40lab.org) and [img](https://x.org/?u=j%C3%B6hn%40ex%C3%A4mple.org) and a%40lab.org and [m](mailto:b%40lab.org)');
  assert.deepEqual(emailHits(r.html), []);
  assert.ok(!/%40|forms\.org|ex%C3%A4mple/.test(r.html), r.html);
  assert.match(r.html, /<a>contact form<\/a>/, 'link text stays, href is gone');
  assert.deepEqual(btns(r.html), ['a@lab.org', 'b@lab.org']);
  assert.deepEqual(r.warnings, ['introduction: <a> href holds an e-mail address: attribute dropped', 'introduction: <a> href holds an e-mail address: attribute dropped']);
  // '/', '?' and '=' are RFC 5322 atext: the detected local part runs back to the ':' (the gate only needs the hit)
  assert.deepEqual(emailHits('<a href="https://f.org/c?to=a%40b.com">x</a>'), ['//f.org/c?to=a@b.com']);
  assert.deepEqual(emailHits('<a href="?u=j%C3%B6hn%40ex%C3%A4mple.org">'), ['?u=jöhn@exämple.org']);
  assert.deepEqual(emailHits('?to=a%2540b.com'), ['?to=a@b.com'], 'double-encoded');
  assert.deepEqual(emailHits('width:100%;color:#40aa00 %zz'), []);
});

test('email form: internationalized (Unicode local part, IDN and punycode domains) -- renderer obfuscates, gate detects', () => {
  const r = render('Ask jöhn@exämple.org, 李@例子.中国 or ana@xn--exmple-cua.org.\n\n    maintainer = "zoë@bücher.de"\n');
  assert.deepEqual(btns(r.html), ['jöhn@exämple.org', '李@例子.中国', 'ana@xn--exmple-cua.org', 'zoë@bücher.de']);
  assert.deepEqual(emailHits(r.html), []);
  assert.deepEqual(emailHits('<p>jöhn@exämple.org</p>'), ['jöhn@exämple.org']);
  assert.deepEqual(emailHits('李@例子.中国'), ['李@例子.中国']);
  assert.deepEqual(emailHits('ana@xn--exmple-cua.org'), ['ana@xn--exmple-cua.org']);
  assert.deepEqual(emailHits('x@host.xn--p1ai'), ['x@host.xn--p1ai'], 'punycode TLD');
});

test('email form: split across inline nodes (alice**@**corp.org) -- the spanned text becomes one button; gate strips inline tags per block', () => {
  const r = render('Mail alice**@**corp.org or `bob`@corp.org or [carol](https://corp.org/~carol)@corp.org today.\n\n- item *dave@*corp.org\n');
  assert.deepEqual(btns(r.html), ['alice@corp.org', 'bob@corp.org', 'carol@corp.org', 'dave@corp.org']);
  assert.match(r.html, /<p>Mail <button[^>]*>Show email<\/button> or <button/);
  assert.match(r.html, /<li>item <button[^>]*>Show email<\/button><\/li>/);
  assert.deepEqual(emailHits(r.html), []);
  assert.deepEqual(emailHits('<p>alice<strong>@</strong>corp.org</p>'), ['alice@corp.org']);
  assert.deepEqual(emailHits('<p><code>bob</code>@<a href="#x">corp</a>.org</p>'), ['bob@corp.org']);
  assert.deepEqual(emailHits('<p>alice</p><p>@corp.org</p>'), [], 'block boundaries separate words');
});

test('email form: headings -> ids, TOC text and page titles carry no address ("[email]"); body heading gets the button', () => {
  const r = render('# Contact alice@corp.org\n\n## Write bob**@**corp.org\n\n## [Form](https://f.org/?to=c%40corp.org)\n\n## Plain heading\n');
  assert.deepEqual(r.headings.map((h) => [h.id, h.text]), [['contact-email', 'Contact [email]'], ['write-email', 'Write [email]'], ['formhttpsemail', 'Form'], ['plain-heading', 'Plain heading']]);
  assert.match(r.html, /<h1 id="contact-email">Contact <button/);
  assert.deepEqual(btns(r.html), ['alice@corp.org', 'bob@corp.org']);
  assert.deepEqual(emailHits(JSON.stringify(r)), [], 'nothing in html, headings, warnings');
  assert.equal(aepTitle('    AEP: 9\n    Title: Ask jöhn@exämple.org\n'), 'AEP 9: Ask [email]');
  assert.deepEqual(emailHits(JSON.stringify(buildToc(r.headings))), []);
});

test('email form: attributes -- URL attributes dropped, title/alt get "[email]", each with a warning; gate decodes attribute values', () => {
  const r = render('[x](https://example.com "a@b.com") ![pic of z@lab.org](logo.svg) ![x](https://cdn.org/u/y%40lab.org.png)');
  assert.deepEqual(emailHits(r.html), []);
  assert.match(r.html, /title="\[email\]"/);
  assert.match(r.html, /alt="pic of \[email\]"/);
  assert.ok(r.warnings.some((w) => /<a> title holds an e-mail address: replaced by \[email\]/.test(w)));
  assert.ok(r.warnings.some((w) => /<img> alt holds an e-mail address/.test(w)));
  assert.ok(r.warnings.some((w) => /<a> href holds an e-mail address: attribute dropped/.test(w)));
  assert.ok(r.warnings.every((w) => emailHits(w).length === 0));
  assert.deepEqual(emailHits('<img alt="x" title="a&#64;b.org">'), ['a@b.org']);
  assert.deepEqual(emailHits('<a data-x="q%40lab.org">'), ['q@lab.org']);
});

test('email form: reserved example domains (RFC 2606/6761) stay readable in the renderer and are exempt in the gate', () => {
  const reserved = ['alice@example.com', 'bob@example.org', 'c@example.net', 'd@mail.example.com', 'e@corp.example', 'f@ci.test', 'g@x.invalid', 'h@box.localhost', 'I@EXAMPLE.COM'];
  const r = render(`${reserved.join(' ')} [m](mailto:m@example.com)`);
  assert.deepEqual(btns(r.html), []);
  for (const a of reserved) assert.ok(r.html.includes(a), a);
  assert.match(r.html, /<a href="mailto:m@example\.com">m<\/a>/);
  assert.deepEqual(emailHits(r.html), []);
  assert.deepEqual(emailHits(reserved.join(' ')), []);
  assert.equal(hideEmailsInRaw('maintainers = ["alice@example.com"]', 'x.html'), 'maintainers = ["alice@example.com"]');
  // look-alikes are NOT reserved
  assert.deepEqual(emailHits('a@example.co b@myexample.com c@example.com.evil.org d@test.org'), ['a@example.co', 'b@myexample.com', 'c@example.com.evil.org', 'd@test.org']);
  assert.deepEqual(btns(render('a@example.co b@myexample.com').html), ['a@example.co', 'b@myexample.com']);
});

test('raw copies: only inventory URLs, each address (any form) replaced by a pointer', () => {
  assert.deepEqual(rawDocsInInventory('# c\n/docs/\n/docs/a.md\n/docs/AEPs/b.md\n/docs/img.png\n/crates/x.md\n'), ['AEPs/b.md', 'a.md']);
  assert.equal(hideEmailsInRaw('Author: A <a@b.es> / c@d.org', 'AEPs/aep-0001.html'), 'Author: A <[email hidden — see AEPs/aep-0001.html]> / [email hidden — see AEPs/aep-0001.html]');
  const raw = 'x a&#64;b.org y [f](https://f.org/?to=c%40d.org) jöhn@exämple.org alice**@**corp.org';
  const h = hideEmailsInRaw(raw, 'p.html');
  assert.deepEqual(emailHits(h), []);
  assert.equal((h.match(/\[email hidden — see p\.html\]/g) ?? []).length, 4, h);
});

test('images: reference-style off-origin images are not loaded either (full, collapsed, shortcut); local ones resolve; undefined ones stay text', () => {
  const src = [
    '![badge][b] and ![b][] and ![b]', '', '[![nested][b]](https://alire.ada.dev/crates/hal.html)', '',
    '![local][l]', '', '![missing][nope]', '', '[b]: https://img.shields.io/x.svg', '[l]: alr-logo.svg',
  ].join('\n');
  const r = renderDocument([{ slug: 'introduction', source: src }], ctx, { index: false });
  assert.ok(!/<img[^>]*src="https?:|shields\.io\/x\.svg"[^>]*>(?!<\/a>)/.test(r.html.replace(/<a href="https:\/\/img\.shields\.io[^>]*>[^<]*<\/a>/g, '')), r.html);
  assert.ok(!/<img[^>]*shields/.test(r.html), r.html);
  assert.equal(r.imagesReplaced, 4);
  assert.match(r.html, /<a href="https:\/\/img\.shields\.io\/x\.svg">badge<\/a>/);
  assert.match(r.html, /<a href="https:\/\/alire\.ada\.dev\/crates\/hal\.html">nested<\/a>/);
  assert.match(r.html, /<img src="alr-logo\.svg" alt="local">/);
  assert.deepEqual(r.assetsUsed, ['alr-logo.svg']);
  assert.deepEqual(r.warnings, []);
  assert.match(r.html, /!\[missing\]\[nope\]/, 'undefined reference stays literal text (CommonMark)');
});

test('aepTitle: from the indented header block; null without one', () => {
  assert.equal(aepTitle('    AEP: 3\n    Title: Command `alr install`\n'), 'AEP 3: Command `alr install`');
  assert.equal(aepTitle('# Just a doc'), null);
});

test('pageToc: a single h1 title is unwrapped; a single h2 section, several roots or no heading are kept as they are', () => {
  const h = (depth: number, id: string) => ({ depth, id, text: id.toUpperCase() });
  const titled = [h(1, 't'), h(2, 'a'), h(3, 'a1'), h(2, 'b')];
  assert.deepEqual(pageToc(buildToc(titled), titled).map((n) => n.id), ['a', 'b']);
  const sectionOnly = [h(2, 's')]; // no h1, one h2 without children: the TOC must keep it, not become empty
  assert.deepEqual(pageToc(buildToc(sectionOnly), sectionOnly).map((n) => n.id), ['s']);
  const sectionWithChild = [h(2, 's'), h(3, 's1')];
  assert.deepEqual(pageToc(buildToc(sectionWithChild), sectionWithChild).map((n) => n.id), ['s']);
  const twoRoots = [h(1, 'x'), h(1, 'y')];
  assert.deepEqual(pageToc(buildToc(twoRoots), twoRoots).map((n) => n.id), ['x', 'y']);
  assert.deepEqual(pageToc([], []), []);
});

test('buildToc nests by depth, also across level jumps', () => {
  const t = buildToc([{ depth: 1, id: 'a', text: 'A' }, { depth: 3, id: 'b', text: 'B' }, { depth: 2, id: 'c', text: 'C' }, { depth: 1, id: 'd', text: 'D' }]);
  assert.deepEqual(t.map((n) => [n.id, n.children.map((c) => [c.id, c.children.length])]), [['a', [['b', 0], ['c', 0]]], ['d', []]]);
});

test('rootPrefix: directory index pages sit one level deeper than same-named page files', () => {
  assert.equal(rootPrefix('/'), './');
  assert.equal(rootPrefix('/tags'), './');
  assert.equal(rootPrefix('/crates/hal'), '../');
  assert.equal(rootPrefix('/docs/'), '../');
  assert.equal(rootPrefix('/docs/index.html'), '../');
  assert.equal(rootPrefix('/docs/getting-started'), '../');
  assert.equal(rootPrefix('/docs/AEPs/aep-0001'), '../../');
});

// ---------------------------------------------------------------------------------------------------------------
// scripts/sync-docs.sh against a local git repository (DOC_REPO_URL) and stub `alr` binaries.
// ---------------------------------------------------------------------------------------------------------------
const script = join(root, 'scripts/sync-docs.sh');
function fixtureRepo(): string {
  const d = mkdtempSync(join(tmpdir(), 'docsrepo-'));
  const git = (...a: string[]) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...a], { stdio: 'pipe' });
  git('init', '-q', '-b', 'release/2.1');
  mkdirSync(join(d, 'doc'));
  writeFileSync(join(d, 'doc/settings.md'), '# Settings\n');
  git('add', '.');
  git('commit', '-q', '-m', 'docs');
  return d;
}
function sync(dir: string, env: Record<string, string>) {
  const r = spawnSync('bash', [script, dir], { env: { ...process.env, ...env }, encoding: 'utf8' });
  return { rc: r.status, out: r.stdout, err: r.stderr };
}
const stubAlr = (body: string) => { const f = join(mkdtempSync(join(tmpdir(), 'alr-')), 'alr'); writeFileSync(f, `#!/bin/sh\n${body}\n`); chmodSync(f, 0o755); return f; };

test('sync-docs: success without alr -> cache filled, builtins recorded as skipped, no degraded.json', () => {
  const repo = fixtureRepo(), dir = join(mkdtempSync(join(tmpdir(), 'docscache-')), 'c');
  const r = sync(dir, { DOC_REPO_URL: repo, ALR_BIN: '/nonexistent/alr' });
  assert.equal(r.rc, 0);
  assert.match(r.err, /alr not found .*settings builtins NOT appended/);
  const st = JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8'));
  assert.deepEqual([st.branch, st.builtins, /^[0-9a-f]{40}$/.test(st.commit), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(st.synced_at)], ['release/2.1', 'skipped-alr-not-found', true, true]);
  assert.equal(readFileSync(join(dir, 'doc/settings.md'), 'utf8'), '# Settings\n');
  assert.ok(!existsSync(join(dir, 'degraded.json')));
});

test('sync-docs: alr present -> `settings --builtins-doc` output appended to settings.md', () => {
  const repo = fixtureRepo(), dir = join(mkdtempSync(join(tmpdir(), 'docscache-')), 'c');
  const r = sync(dir, { DOC_REPO_URL: repo, ALR_BIN: stubAlr('[ "$*" = "--no-tty settings --builtins-doc" ] || exit 9; echo " - **a.b**"') });
  assert.equal(r.rc, 0, r.err);
  assert.equal(readFileSync(join(dir, 'doc/settings.md'), 'utf8'), '# Settings\n - **a.b**\n');
  assert.equal(JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')).builtins, 'appended');
});

test('sync-docs: failed clone with a cache -> exit 0, cache untouched, dated degraded.json; next success clears it', () => {
  const repo = fixtureRepo(), dir = join(mkdtempSync(join(tmpdir(), 'docscache-')), 'c');
  assert.equal(sync(dir, { DOC_REPO_URL: repo, ALR_BIN: '/nonexistent/alr' }).rc, 0);
  const before = readFileSync(join(dir, 'status.json'), 'utf8');
  const r = sync(dir, { DOC_REPO_URL: '/nonexistent/repo', ALR_BIN: '/nonexistent/alr' });
  assert.equal(r.rc, 0);
  assert.match(r.err, /WARNING docs sync failed \(git clone of release\/2\.1 failed/);
  const d = JSON.parse(readFileSync(join(dir, 'degraded.json'), 'utf8'));
  assert.match(d.at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.match(d.reason, /^git clone of release\/2\.1 failed/);
  assert.equal(readFileSync(join(dir, 'status.json'), 'utf8'), before);
  assert.equal(readFileSync(join(dir, 'doc/settings.md'), 'utf8'), '# Settings\n');
  assert.equal(sync(dir, { DOC_REPO_URL: repo, ALR_BIN: '/nonexistent/alr' }).rc, 0);
  assert.ok(!existsSync(join(dir, 'degraded.json')));
});

test('sync-docs: failing alr (as in the legacy script) degrades to the cache; no cache -> exit 1', () => {
  const repo = fixtureRepo(), dir = join(mkdtempSync(join(tmpdir(), 'docscache-')), 'c');
  const bad = stubAlr('echo boom >&2; exit 3');
  const none = sync(dir, { DOC_REPO_URL: repo, ALR_BIN: bad });
  assert.equal(none.rc, 1);
  assert.match(none.err, /docs sync failed \(alr settings --builtins-doc failed: boom \) and there is no cached copy/);
  assert.ok(!existsSync(join(dir, 'doc')));
  assert.equal(sync(dir, { DOC_REPO_URL: repo, ALR_BIN: '/nonexistent/alr' }).rc, 0);
  const r = sync(dir, { DOC_REPO_URL: repo, ALR_BIN: bad });
  assert.equal(r.rc, 0);
  assert.match(JSON.parse(readFileSync(join(dir, 'degraded.json'), 'utf8')).reason, /^alr settings --builtins-doc failed: boom/);
});

test('sync-docs: bad DOC_BRANCH and wrong usage exit 2; branch without doc/ degrades', () => {
  assert.equal(sync('/tmp/x-unused', { DOC_BRANCH: 'a;b' }).rc, 2);
  assert.equal(spawnSync('bash', [script], { encoding: 'utf8' }).status, 2);
  const repo = fixtureRepo(), dir = join(mkdtempSync(join(tmpdir(), 'docscache-')), 'c');
  execFileSync('git', ['-C', repo, 'checkout', '-q', '-b', 'nodoc']);
  execFileSync('git', ['-C', repo, 'rm', '-q', '-r', 'doc']);
  execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', 'commit', '-q', '-m', 'x']);
  const r = sync(dir, { DOC_REPO_URL: repo, DOC_BRANCH: 'nodoc', ALR_BIN: '/nonexistent/alr' });
  assert.equal(r.rc, 1);
  assert.match(r.err, /branch nodoc has no doc\/ directory/);
});

test('real docs cache (when present): INDEX_ORDER sections exist and every anchor is unique', () => {
  const dir = process.env.ALIRE_DOCS_DIR ?? join(root, '../.cache/alire-docs');
  if (!existsSync(join(dir, 'doc'))) return; // the build gate (build-docs.mts) fails loudly without the cache
  const sources = INDEX_ORDER.map((s) => ({ slug: s, source: readFileSync(join(dir, 'doc', `${s}.md`), 'utf8') }));
  const all = new Set(['catalog-format-spec', ...INDEX_ORDER]);
  const r = renderDocument(sources, { pages: all, assets: new Set() }, { index: true });
  const ids = r.headings.map((h) => h.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.length > 100);
});

test('build-docs end to end (fixture docs): docs.json (html, titles, TOC, warnings), raw copies and the log carry no address; degradations merged', () => {
  const docs = mkdtempSync(join(tmpdir(), 'docsfix-')), out = mkdtempSync(join(tmpdir(), 'docsout-'));
  mkdirSync(join(docs, 'doc/AEPs'), { recursive: true });
  for (const s of INDEX_ORDER) writeFileSync(join(docs, 'doc', `${s}.md`), `# ${s}\n`);
  writeFileSync(join(docs, 'doc/introduction.md'), '# Ask jöhn@exämple.org\n\n## Write bob**@**corp.org\n\nText a%40lab.org, [form](https://f.org/?to=c%40corp.org), [gone](nowhere?to=d@corp.org), sample user@example.com.\n');
  writeFileSync(join(docs, 'doc/contact-zoe@corp.org-notes.md'), '# Reach zoë@bücher.de\n');
  writeFileSync(join(docs, 'doc/AEPs/aep-0001.md'), '    AEP: 1\n    Title: Mail amy@corp.org\n    Author: Amy <amy@corp.org>\n\n# Abstract\n');
  writeFileSync(join(docs, 'degraded.json'), JSON.stringify({ at: '2026-12-04T00:00:00Z', reason: 'git clone of release/2.1 failed: auth for ops@corp.org' }));
  writeFileSync(join(docs, 'status.json'), JSON.stringify({ branch: 'release/2.1', commit: 'f'.repeat(40), synced_at: '2026-12-05T00:00:00Z', builtins: 'failed: mail admin@corp.org' }));
  mkdirSync(join(out, 'src/generated'), { recursive: true }); // build-data's ops list, written first
  writeFileSync(join(out, 'src/generated/degraded.json'), JSON.stringify({ degraded: [{ feature: 'install', reason: 'x', since: 'y' }] }));
  // build-data's meta.json already lists its own degradations (install); build-docs must replace only the docs ones
  mkdirSync(join(out, 'public/api/v1'), { recursive: true });
  writeFileSync(join(out, 'public/api/v1/meta.json'), JSON.stringify({ schema_version: '1.0', built_at: 'b', degraded: [{ feature: 'install', reason: 'x', since: 'y' }, { feature: 'docs', reason: 'stale', since: 's' }], methods: {} }) + '\n');
  const inv = join(out, 'inventory.txt');
  writeFileSync(inv, '/docs/\n/docs/AEPs/aep-0001.md\n/docs/introduction.md\n');
  const r = spawnSync(process.execPath, [join(root, 'scripts/build-docs.mts')], { env: { ...process.env, ALIRE_DOCS_DIR: docs, DOCS_OUT_DIR: out, DOCS_INVENTORY: inv }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(emailHits(r.stdout + r.stderr), [], 'build log');
  const json = readFileSync(join(out, 'src/generated/docs.json'), 'utf8');
  assert.deepEqual(emailHits(json), []);
  const d = JSON.parse(json);
  const page = (s: string) => d.pages.find((p: any) => p.slug === s);
  assert.equal(page('introduction').title, 'Ask [email]');
  assert.equal(page('AEPs/aep-0001').title, 'AEP 1: Mail [email]');
  assert.deepEqual(page('introduction').headings.map((h: any) => h.text), ['Ask [email]', 'Write [email]']);
  assert.deepEqual(d.index.headings.slice(0, 2).map((h: any) => [h.id, h.text]), [['ask-email', 'Ask [email]'], ['write-email', 'Write [email]']]);
  assert.deepEqual(btns(page('introduction').html), ['jöhn@exämple.org', 'bob@corp.org', 'a@lab.org']);
  assert.match(page('introduction').html, /user@example\.com/, 'reserved example address stays readable');
  assert.ok(d.warnings.some((w: string) => /<a> href holds an e-mail address: attribute dropped/.test(w)), d.warnings.join('\n'));
  assert.ok(d.warnings.some((w: string) => w.includes("link to unknown page '[email]'")), d.warnings.join('\n'));
  // raw copies: inventory URLs only, every address replaced
  for (const m of ['AEPs/aep-0001.md', 'introduction.md']) {
    const raw = readFileSync(join(out, 'public/docs', m), 'utf8');
    assert.deepEqual(emailHits(raw), [], m);
    assert.match(raw, /\[email hidden — see /);
  }
  // degradations: shown on the docs pages and merged into build-data's ops list, same {feature, reason, since} shape
  // addresses in the cache's reasons (N2) are masked on entry: log, docs.json and degraded.json show [email]
  const deg = [
    { feature: 'docs', reason: 'the documentation could not be refreshed (git clone of release/2.1 failed: auth for [email]); showing the last cached copy', since: '2026-12-04T00:00:00Z' },
    { feature: 'docs', reason: 'the settings reference lacks the built-in settings (alr settings --builtins-doc: failed: mail [email])', since: '2026-12-05T00:00:00Z' },
  ];
  assert.ok(r.stderr.includes('DEGRADED docs: the documentation could not be refreshed (git clone of release/2.1 failed: auth for [email])'), r.stderr);
  assert.deepEqual(d.source.builtins, 'failed: mail [email]');
  assert.deepEqual(d.degraded, deg);
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'src/generated/degraded.json'), 'utf8')).degraded, [{ feature: 'install', reason: 'x', since: 'y' }, ...deg]);
  const metaRaw = readFileSync(join(out, 'public/api/v1/meta.json'), 'utf8');
  assert.equal(metaRaw, JSON.stringify({ schema_version: '1.0', built_at: 'b', degraded: [{ feature: 'install', reason: 'x', since: 'y' }, ...deg], methods: {} }) + '\n', 'meta.json: same merged list as degraded.json, other fields and their order untouched');
  assert.ok(!d.pages.some((p: any) => p.slug.startsWith('contact-')), 'a file name holding an address is not published');
  assert.ok(d.warnings.includes('doc/[email]: file name holds an e-mail address: not published'), d.warnings.join('\n'));
});

test('detector local part = RFC 5322 atext + Unicode, RFC dot rules (N3): renderer reveals the exact address, gate reports it', () => {
  const addrs = ["o'brien@corp.org", 'a+tag@corp.org', 'first.last@corp.org', 'x_y@corp.org', '{a}@corp.org', 'q!#$%&*/=?^|~-z@corp.org', 'zoë.ñ@corp.org'];
  for (const a of addrs) {
    assert.deepEqual(emailHits(`<p>see ${a} now</p>`), [a], a);
    const r = render(`see ${a} now`);
    assert.deepEqual(btns(r.html), [a], a);
    assert.match(r.html, /<p>see <button[^>]*>Show email<\/button> now<\/p>/, a);
  }
  // dot rules: no leading / doubled dot in the address, a trailing dot before @ is no address
  assert.deepEqual(emailHits('.lead@corp.org a..b@corp.org end.@corp.org'), ['lead@corp.org', 'b@corp.org']);
  // a quoted address ('…' or `…`): the quotes are not part of it
  assert.deepEqual(btns(render("set it to 'q@corp.org' or `r@corp.org`.").html), ['q@corp.org', 'r@corp.org']);
  assert.deepEqual(emailHits("x = 'q@corp.org';"), ['q@corp.org']);
});

test('encoded forms (R4): the raw text is searched first, a decoded match maps back to its exact raw span and reveals the exact address', () => {
  // [text node content, revealed addresses, text left around the buttons]
  const cases: [string, string[], string][] = [
    ['a*b%40corp.org', ['a*b@corp.org'], 'see  now'],                       // '*' is atext: not dropped
    ['a%40@corp.org', ['a%40@corp.org'], 'see  now'],                       // a plain address: '%40' is its local part
    ['x%2Ey%40corp.org', ['x.y@corp.org'], 'see  now'],
    ['a&#64;b.org', ['a@b.org'], 'see  now'],
    ['a%2540%40corp.org', ['a%40@corp.org'], 'see  now'],                   // the URL-encoded form of a%40@corp.org
    ['a%41b&#64;corp.org', ['a%41b@corp.org'], 'see  now'],                 // entity level first: '%41' is literal there
    ['j%C3%B6hn%40b%C3%BCcher.de', ['jöhn@bücher.de'], 'see  now'],
    ['p@corp.org, q%40lab.org; r&#x40;uni.es (s%40@corp.org)', ['p@corp.org', 'q@lab.org', 'r@uni.es', 's%40@corp.org'], 'see , ;  () now'],
    ['100%25 of a@b.io%2c c%40d.io', ['a@b.io', 'c@d.io'], 'see 100%25 of %2c  now'],
  ];
  for (const [raw, addrs, rest] of cases) {
    const text = `see ${raw} now`;
    const spans = scanEmails(text);
    assert.deepEqual(spans.flatMap((x) => x.addrs), addrs, raw);
    assert.equal(maskEmails(text, ''), rest, raw);
    assert.deepEqual(emailHits(maskEmails(text, EMAIL_PLACEHOLDER)), [], raw);
    // renderer: the same string as a text node (every Markdown-significant character escaped)
    const r = render(`see ${raw.replace(/[!-/:-@[-`{-~]/g, '\\$&')} now`);
    assert.deepEqual(btns(r.html), addrs, raw);
    assert.deepEqual(emailHits(r.html), [], raw);
    assert.equal(r.html.replace(/<button[^>]*>Show email<\/button>/g, ''), `<p>${rest}</p>`, raw);
  }
  // a single-address case has one span, exactly the raw address token
  assert.deepEqual(scanEmails('see a*b%40corp.org now'), [{ start: 4, end: 18, addrs: ['a*b@corp.org'] }]);
  assert.deepEqual(scanEmails('<x%2Ey%40corp.org>'), [{ start: 1, end: 17, addrs: ['x.y@corp.org'] }]);
  // attributes, mailto: links and raw copies go through the same scan
  const r = render('[m](mailto:a%2540%40corp.org) [t](https://x.org/ "by a%40@corp.org") [f](https://f.org/?u=b%40@corp.org)');
  assert.deepEqual(btns(r.html), ['a%40@corp.org']);
  assert.deepEqual(emailHits(r.html), []);
  assert.match(r.html, /title="by \[email\]"/);
  assert.match(r.html, /<a>f<\/a>/);
  assert.equal(hideEmailsInRaw('a%40@corp.org, a*b%40corp.org', 'p.html'), '[email hidden — see p.html], [email hidden — see p.html]');
  // raw Markdown: markers are only removed where no address shows without removing them
  assert.deepEqual(scanEmails('alice**@**corp.org').flatMap((x) => x.addrs), ['alice@corp.org']);
  assert.deepEqual(scanEmails('- *dave@*corp.org, **a*b@corp.org'), [{ start: 2, end: 17, addrs: ['dave@corp.org'] }, { start: 19, end: 33, addrs: ['**a*b@corp.org'] }]);
  // raw first: what is an address as written is that address; only the text around it is decoded
  assert.deepEqual(scanEmails('x&#46;y@corp.org'), [{ start: 6, end: 16, addrs: ['y@corp.org'] }]);
  assert.deepEqual(scanEmails('a@b.io%40c.io'), [{ start: 0, end: 6, addrs: ['a@b.io'] }]);
});

test('encoded forms (R4), property: 200 random atext local parts x {raw, %40-encoded, entity-encoded} reveal the exact address; the gate finds nothing on the output', () => {
  let seed = 0x5eed1234;
  const rnd = (n: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
  const ATEXT = "abcxyzABCXYZ0123456789!#$%&'*+/=?^_`{|}~-" + '%%%&&**4040aAfF'; // weighted towards the ambiguous characters
  const mdEscape = (t: string) => t.replace(/[!-/:-@[-`{-~]/g, '\\$&');
  let n = 0;
  for (let i = 0; i < 200; i++) {
    const atoms = Array.from({ length: 1 + rnd(3) }, () => Array.from({ length: 1 + rnd(8) }, () => ATEXT[rnd(ATEXT.length)]).join(''));
    const local = atoms.join('.');
    const domain = ['corp.org', 'lab.uni.es', 'bücher.de'][rnd(3)]!;
    const addr = `${local}@${domain}`;
    const forms = {
      raw: addr,
      percent: `${encodeURIComponent(local)}%40${domain}`,              // the address as a URL component
      entity: `${local.replace(/&/g, '&amp;')}&#64;${domain}`,           // the address as HTML text
    };
    for (const [form, token] of Object.entries(forms)) {
      const text = `see ${token} now`, what = `${form}: ${token}`;
      assert.deepEqual(scanEmails(text), [{ start: 4, end: 4 + token.length, addrs: [addr] }], what);
      assert.equal(maskEmails(text, EMAIL_PLACEHOLDER), 'see [email] now', what);
      assert.ok(emailHits(text).includes(addr), what);
      const r = render(`see ${mdEscape(token)} now`);
      assert.deepEqual(btns(r.html), [addr], what);
      assert.match(r.html, /^<p>see <button[^>]*>Show email<\/button> now<\/p>$/, what);
      assert.deepEqual(emailHits(r.html), [], what);
      n++;
    }
  }
  assert.equal(n, 600);
});

test('detector runs in linear time (N1): 200k chars without "@" and 200k chars of "@" noise each < 1000 ms', () => {
  // 1000 ms, not 100: 100 ms failed at 117 ms on a 2-vCPU GitHub runner. A quadratic detector on 200k chars takes far longer.
  const cases = {
    'no @': 'a.b-c_d+e'.repeat(22223).slice(0, 200000),
    '@ noise': '@'.repeat(200000),
    'a@ noise': 'a@'.repeat(100000),
    'dotted@': 'a.b.c.d.e.f.g@'.repeat(14286).slice(0, 200000),
    'long labels': ('x'.repeat(300) + '@' + 'y'.repeat(300) + '.').repeat(332).slice(0, 200000),
  };
  for (const [name, text] of Object.entries(cases)) {
    for (const [fn, f] of [['emailHits', emailHits], ['hideEmailsInRaw', (t: string) => hideEmailsInRaw(t, 'p.html')]] as const) {
      const t0 = performance.now();
      f(text);
      const ms = performance.now() - t0;
      assert.ok(ms < 1000, `${fn} on ${name}: ${ms.toFixed(1)} ms`);
    }
  }
});
