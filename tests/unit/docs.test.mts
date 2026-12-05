import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INDEX_ORDER, aepTitle, hideEmailsInRaw, kramdownId, rawDocsInInventory, renderDocument, type Ctx } from '../../scripts/lib/docs.mts';
import { decodeObf } from './helpers.mts';
import { emailHits } from '../support/emails.mts';
import { buildToc } from '../../src/lib/toc.ts';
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

test('emails: text, code blocks, <addr> and mailto: links become click-to-reveal buttons (crate-page mechanism); nothing plaintext', () => {
  const src = 'Author: A B <a.b@example.com> and c@example.org, [mail me](mailto:m@example.net).\n\n    Author: X <x@example.es>\n';
  const r = renderDocument([{ slug: 'introduction', source: src }], ctx, { index: false });
  assert.deepEqual(emailHits(r.html), []);
  assert.ok(!/mailto:|&#64;|&commat;/i.test(r.html));
  const obf = [...r.html.matchAll(/<button type="button" hidden data-email-obf="([^"]+)"[^>]*>Show email<\/button>/g)].map((m) => decodeObf(m[1]!));
  assert.deepEqual(obf, ['a.b@example.com', 'c@example.org', 'm@example.net', 'x@example.es']);
  assert.match(r.html, /Author: A B <button[^>]*>Show email<\/button> and <button/, 'an <autolink> is one button, not two');
  assert.match(r.html, /mail me <button/);
});

test('emails: an address surviving in an attribute (link title) fails the build loudly', () => {
  assert.throws(() => renderDocument([{ slug: 'introduction', source: '[x](https://example.com "a@b.com")' }], ctx, { index: false }), /plaintext e-mail address survived rendering \(a@b\.com\)/);
});

test('emailHits decodes entities first: &#64; / &#x40; / &commat; masks are still plaintext', () => {
  assert.deepEqual(emailHits('a&#64;b.com'), ['a@b.com']);
  assert.deepEqual(emailHits('c&#x40;d.org'), ['c@d.org']);
  assert.deepEqual(emailHits('e&commat;f.net'), ['e@f.net']);
  assert.deepEqual(emailHits('g&amp;#64;h.io'), ['g@h.io']);
  assert.deepEqual(emailHits('no address here, @media, x@y'), []);
});

test('raw copies: only inventory URLs, each address replaced by a pointer', () => {
  assert.deepEqual(rawDocsInInventory('# c\n/docs/\n/docs/a.md\n/docs/AEPs/b.md\n/docs/img.png\n/crates/x.md\n'), ['AEPs/b.md', 'a.md']);
  assert.equal(hideEmailsInRaw('Author: A <a@b.es> / c@d.org', 'AEPs/aep-0001.html'), 'Author: A <[email hidden — see AEPs/aep-0001.html]> / [email hidden — see AEPs/aep-0001.html]');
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
  const git = (...a: string[]) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { stdio: 'pipe' });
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
  execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'x']);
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
