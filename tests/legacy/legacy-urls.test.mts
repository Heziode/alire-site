// Legacy URL contract (invariant c) + zero-framework-JS on crate pages + no plaintext emails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATUS_PAGE, UNKNOWN_SYNC, normalizeVolatile } from '../support/volatile.mjs';
import { emailHits } from '../support/emails.mts';
import { CODE_PAGE, computeCsp, injectMetaCsp } from '../../scripts/write-headers.mjs';
import { codeSourceOf } from '../../src/lib/code-browser/source.ts';
import { peopleOf, type PersonRecord } from '../../src/lib/people.ts';
import { parseMaintainer } from '../../scripts/lib/obfuscate.mts';
import { licenseTokens } from '../../src/lib/license.ts';
import { readIndex } from '../../scripts/lib/manifest.mts';
import { readIndexGit } from '../../scripts/lib/git.mts';
import { rawCrates } from '../support/live-index.mts';
import { systemPackages } from '../../scripts/lib/variants.mts';
import { cloneDir } from '../unit/helpers.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dist = join(root, 'dist');
const index = JSON.parse(readFileSync(join(dist, 'api/v1/index.json'), 'utf8')) as { crates: { name: string }[] };
const names = index.crates.map((c) => c.name);
// F2: the crates with a Code page (crates/<name>/code.html)
const codeCrates = new Set((JSON.parse(readFileSync(join(root, 'src/generated/crates.json'), 'utf8')) as { name: string; versions?: { origin?: unknown }[] }[])
  .filter((c) => codeSourceOf(c.versions?.[0]?.origin as Parameters<typeof codeSourceOf>[0])).map((c) => c.name));
// write-headers.mjs injects our own meta CSP into every page, stubs included; its img-src lists https:// hosts. Stub checks look at
// the stub itself, so exactly ONE string is removed: the tag rebuilt here from the built pages (computeCsp() rescans dist for the
// inline script/style hashes, independently of what the build wrote) through the same injectMetaCsp(). Any other tag (a different,
// weakened or extended policy) stays and fails the stub checks. The meta tag is the only CSP the host delivers (GitHub Pages).
const { csp: builtCsp, codeCsp: builtCodeCsp } = await computeCsp(dist);
const expectedMetaCsp = injectMetaCsp('<head>', builtCsp).slice('<head>'.length);
// F2: the Code pages (crates/<name>/code.html) carry the same policy with the forge hosts added to connect-src, nothing else
const expectedCodeMetaCsp = injectMetaCsp('<head>', builtCodeCsp).slice('<head>'.length);
// The expected tag must be there exactly once and no other CSP meta may remain: a weakened policy (e.g. `default-src *`, no https://)
// would otherwise pass the stub checks unnoticed.
const withoutMetaCsp = (html: string, where: string) => {
  assert.equal(html.split(expectedMetaCsp).length - 1, 1, `${where}: the generated meta CSP must appear exactly once`);
  const rest = html.replace(expectedMetaCsp, () => '');
  assert.ok(!/http-equiv=["']?Content-Security-Policy/i.test(rest), `${where}: another CSP meta tag is present`);
  return rest;
};

function* walk(dir: string): Generator<string> {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

// The index FILES the site was built from (ALIRE_INDEX_DIR, as for the build): the independent source every guard below is
// derived from, so no check depends on the size or contents of the live index, and none stands down because of the output.
const files = rawCrates(readIndex(join(cloneDir, 'index')));
const fileOf = new Map(files.map((r) => [r.name, r] as const));

test('index lists exactly the crates of the index files it was built from (no size pinned)', () => {
  const meta = JSON.parse(readFileSync(join(dist, 'api/v1/meta.json'), 'utf8')) as { index_commit: string };
  assert.equal(meta.index_commit, readIndexGit(cloneDir).commit, `dist was built from ${cloneDir} (set ALIRE_INDEX_DIR as for the build)`);
  assert.deepEqual([...names].sort(), files.map((r) => r.name));
});

test('every crate has /crates/<name>.html and /badges/<name>.json', () => {
  const missing = names.filter((n) => !existsSync(join(dist, 'crates', `${n}.html`)) || !existsSync(join(dist, 'badges', `${n}.json`)));
  assert.deepEqual(missing, []);
});

// Fixtures are badges captured from the legacy site: they pin the FORMAT (key order, indentation, logo, colour), while their
// "label" (the crate name) and "message" (its version) are data. Each fixture is compared byte for byte with the built badge of
// a LIVE crate once that crate's label and message are swapped in: its own crate when the index still lists it, else the first
// live crate of the build (never a tombstone badge, whose message is "removed"). So every fixture is always compared, whatever
// crates the index holds.
test('badge fixtures are byte-identical to dist output (format; label and version message are the live crate\'s)', () => {
  const dir = join(root, 'tests/fixtures/badges');
  const fixtures = readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert.ok(fixtures.length >= 5);
  const live = new Set(names);
  assert.ok(names.length > 0, 'the built site lists crates');
  const swap = (text: string, key: string, from: string, to: string) => {
    const a = `"${key}": ${JSON.stringify(from)}`;
    assert.equal(text.split(a).length - 1, 1, `${key} appears once`);
    return text.replace(a, () => `"${key}": ${JSON.stringify(to)}`);
  };
  for (const f of fixtures) {
    const crate = live.has(f.slice(0, -5)) ? f.slice(0, -5) : [...names].sort()[0]!;
    const fx = readFileSync(join(dir, f), 'utf8');
    const built = readFileSync(join(dist, 'badges', `${crate}.json`), 'utf8');
    const want = JSON.parse(built) as { label: string; message: string };
    assert.equal(want.label, crate, `${crate}.json is a live badge`);
    const captured = JSON.parse(fx) as { label: string; message: string };
    assert.equal(swap(swap(fx, 'label', captured.label, want.label), 'message', captured.message, want.message), built, `${f} vs badges/${crate}.json`);
  }
});

test('no plaintext email address in any text file of dist (html, md, txt, xml, json, svg, js, css, ...; Unicode/IDN; raw + per-block text, entity- and percent-decoded; shared detector)', () => {
  const hits: string[] = [];
  let scanned = 0;
  for (const f of walk(dist)) {
    const buf = readFileSync(f);
    if (buf.includes(0)) continue; // binary (images, fonts, pdf)
    scanned++;
    for (const m of emailHits(buf.toString('utf8'))) hits.push(`${f.slice(dist.length + 1)}: ${m}`);
  }
  assert.ok(scanned >= files.length, `${scanned} text files scanned (at least one page per crate of the index files)`);
  // Reported, never exempted silently: any hit fails the gate.
  assert.deepEqual(hits.slice(0, 50), []);
});

// The scan above passes only because no real manifest holds an address where a page puts it raw (that is how the
// release-page <meta name="description"> and people-name leaks went unseen): its coverage of <head>, attribute values and
// screen-reader text is proven here on a REAL built release page with an address planted in each of those places. The
// templates themselves are exercised with synthetic manifests in tests/unit/page-emails.test.mts.
test('dist e-mail gate is not vacuous: it finds an address planted in <title>, <meta> content, an attribute and sr-only text of a built page', () => {
  // The planted checks need the elements they plant into, so the first release page that HAS all of them is used
  // (no crate name is pinned). If no built release page has them, the gate is not vacuous and the test fails loudly.
  const needs = ['<title>', '<meta name="description" content="', '<article ', '<span class="sr-only">'];
  const releasePage = (() => {
    for (const d of readdirSync(join(dist, 'crates')).sort()) {
      if (!statSync(join(dist, 'crates', d)).isDirectory()) continue;
      for (const f of readdirSync(join(dist, 'crates', d)).filter((x) => /^\d[^/]*\.html$/.test(x)).sort()) {
        if (needs.every((n) => readFileSync(join(dist, 'crates', d, f), 'utf8').includes(n))) return join('crates', d, f);
      }
    }
    throw new Error(`no built release page has all of: ${needs.join(', ')}`);
  })();
  const page = readFileSync(join(dist, releasePage), 'utf8');
  assert.deepEqual(emailHits(page), []);
  const plant = (re: RegExp, by: string) => { assert.match(page, re); return page.replace(re, by); };
  const cases = {
    title: plant(/<title>/, '<title>jo@acme-mail.io '),
    meta: plant(/<meta name="description" content="/, '<meta name="description" content="jo&#64;acme-mail.io '),
    attribute: plant(/<article /, '<article data-x="jo%40acme-mail.io" '),
    srOnly: plant(/<span class="sr-only">/, '<span class="sr-only"> jo@acme-mail.io'),
  };
  for (const [where, html] of Object.entries(cases)) assert.deepEqual(emailHits(html), ['jo@acme-mail.io'], where);
});

test('crate pages ship zero framework JS (only assets/theme-init.js + assets/site.js, no inline script)', () => {
  const dir = join(dist, 'crates');
  const pages = readdirSync(dir).filter((f) => f.endsWith('.html') && !/^page-\d+\.html$/.test(f)) // the old page-N stubs are not Astro pages;
  assert.deepEqual(names.filter((n) => !pages.includes(`${n}.html`)), [], 'every crate of the index has its page here');
  const bad: string[] = [];
  for (const p of pages) {
    const html = readFileSync(join(dir, p), 'utf8');
    if (html.includes('<astro-island')) bad.push(`${p}: astro-island`);
    for (const m of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)) {
      if (!/^(\.\.\/)?assets\/(site|theme-init)\.js$/.test(m[1])) bad.push(`${p}: script src=${m[1]}`);
    }
    if (/_astro\/[^"']*\.js/.test(html)) bad.push(`${p}: references _astro js`);
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)].length;
    if (inline !== 0) bad.push(`${p}: ${inline} inline scripts (expected none: the theme init is an external script)`);
  }
  assert.deepEqual(bad.slice(0, 20), []);
});

// F1/F2: every link built from manifest data is a plain http(s) URL with the full user-link rel; nothing
// else in dist/crates points at a non-relative, non-http(s) target (javascript:, git+https:, bare host…).
test('user-supplied links: http(s) only, rel nofollow ugc noopener noreferrer, no unsafe/odd hrefs', () => {
  const dir = join(dist, 'crates');
  const trusted = /^https:\/\/((?:docs|alire)\.ada\.dev\/|github\.com\/alire-project[/"]?)/;
  const bad: string[] = [];
  let userLinks = 0;
  for (const p of readdirSync(dir).filter((f) => f.endsWith('.html'))) {
    const html = readFileSync(join(dir, p), 'utf8');
    for (const m of html.matchAll(/<a\b[^>]*>/g)) {
      const tag = m[0];
      const href = /\shref=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/.exec(tag);
      const h = (href?.[1] ?? href?.[2] ?? href?.[3] ?? '').replace(/&amp;/g, '&');
      const rel = (/\srel="([^"]*)"/.exec(tag)?.[1] ?? '').split(/\s+/);
      const hasRel = ['nofollow', 'ugc', 'noopener', 'noreferrer'].every((t) => rel.includes(t));
      const marked = /\sdata-user-link[\s=>]/.test(tag);
      const relative = h === '' || /^(\.{1,2}\/|#|\?|\/(?!\/))/.test(h) || !/^[a-z][a-z0-9+.-]*:|^\/\//i.test(h);
      if (marked) userLinks++;
      if (relative) { if (marked) bad.push(`${p}: user link is relative: ${h}`); continue; }
      if (!/^https?:\/\//i.test(h)) { bad.push(`${p}: non-http(s) href ${h}`); continue; }
      if ((marked || !trusted.test(h)) && !hasRel) bad.push(`${p}: external link without full rel: ${h}`);
    }
  }
  assert.ok(userLinks > 0 || !files.some((r) => r.variant === 'source'), `${userLinks} data-user-link anchors (a source crate links its origin)`);
  assert.deepEqual(bad.slice(0, 20), []);
});

// GitHub Pages sends no custom header: the <meta> tag is the whole policy, so EVERY page must carry it (a page without it would
// run with no CSP at all), exactly once, as the first child of <head> (a meta policy only governs what follows it).
test('CSP: every HTML page carries the generated meta policy exactly once, first in <head>; object-src none, base-uri none; no _headers', () => {
  for (const d of ["object-src 'none'", "base-uri 'none'", "default-src 'self'"]) assert.ok(builtCsp.split('; ').includes(d), d);
  // frame-ancestors cannot be delivered by a meta policy (browsers ignore it there): not emitted, accepted on Pages (RUNBOOK 7c)
  assert.ok(!builtCsp.includes('frame-ancestors'));
  // F2 (+ G2b): the Code pages' policy differs ONLY by the forge hosts in connect-src (jsDelivr: the GitHub list's mirror)
  assert.equal(builtCodeCsp, builtCsp.replace("connect-src 'self'", "connect-src 'self' https://api.github.com https://raw.githubusercontent.com https://gitlab.com https://codeberg.org https://data.jsdelivr.com"));
  assert.equal(existsSync(join(dist, '_headers')), false, 'dist/_headers is not written (GitHub Pages ignores it)');
  const bad: string[] = [];
  let pages = 0;
  for (const f of walk(dist)) {
    if (!f.endsWith('.html')) continue;
    pages++;
    const html = readFileSync(f, 'utf8');
    const head = /<head(\s[^>]*)?>/i.exec(html);
    const where = f.slice(dist.length + 1);
    if (!head) { bad.push(`${where}: no <head>`); continue; }
    const tag = CODE_PAGE.test(where) ? expectedCodeMetaCsp : expectedMetaCsp;
    if (!html.startsWith(tag, head.index + head[0].length)) bad.push(`${where}: the generated meta CSP is not the first child of <head>`);
    if (html.split(tag).length - 1 !== 1) bad.push(`${where}: the generated meta CSP is not there exactly once`);
    if ((html.match(/http-equiv=["']?Content-Security-Policy/gi) ?? []).length !== 1) bad.push(`${where}: another CSP meta tag`);
  }
  assert.ok(pages >= files.length, `${pages} pages (at least one per crate of the index files)`);
  assert.deepEqual(bad.slice(0, 20), []);
});

// ---------------------------------------------------------------------------------------------------------------
// URL inventory gate (criterion 1): every URL in tests/legacy-urls.txt must be a real file in dist/ (the host answers
// 200 with no redirect), except the documented stub set. Gaps must be listed in tests/legacy-known-gaps.txt.
// ---------------------------------------------------------------------------------------------------------------
// documented query-preserving / moved-page stubs (network.html: scripts/write-stubs.mjs LEGACY_STUBS, doc 11:226)
const STUB_SET = new Set(['network.html', 'search/index.html', 'tags/index.html']);
// The ONLY URLs allowed in tests/legacy-known-gaps.txt: the D14 exclusions (orchestration/plan.md D14). Anything
// else without a page must get a meta-refresh stub (doc 11:226), never an exemption.
// No D14 gap is left (/docs/, /install.html, /publish/pending.html are all built): the allow-list is empty.
const D14_GAPS: string[] = [];
const gapAllowListProblems = (gaps: Iterable<string>) =>
  [...gaps].filter((g) => !D14_GAPS.includes(g)).map((g) => `${g}: known gap outside the D14 allow-list (${D14_GAPS.join(', ') || 'none left'}): emit a meta-refresh stub instead`);

function lines(file: string): string[] {
  return readFileSync(join(root, file), 'utf8').split('\n').filter((l) => l.trim() !== '' && !l.startsWith('#'));
}
/** URL -> file in dist, the way a static host (GitHub Pages) resolves it. */
function resolveUrl(url: string): string {
  const path = url.split('?')[0]!.split('#')[0]!;
  if (path.endsWith('/')) return `${path.slice(1)}index.html`;
  const last = path.split('/').pop()!;
  return path.slice(1) + (last.includes('.') ? '' : '.html');
}
const isFile = (rel: string) => existsSync(join(dist, rel)) && statSync(join(dist, rel)).isFile();
const isStub = (rel: string) => /http-equiv=["']?refresh/i.test(readFileSync(join(dist, rel), 'utf8'));

test('legacy URL inventory: every URL is a real file in dist (documented stubs and known gaps excepted)', () => {
  const header = readFileSync(join(root, 'tests/legacy-urls.txt'), 'utf8').split('\n')[0]!;
  assert.match(header, /^# (LIVE-CRAWLED \d{4}-\d{2}-\d{2} from https:\/\/alire\.ada\.dev|NOT live-crawled - regenerate before cut-over)/, 'inventory header must say how it was produced');
  const urls = lines('tests/legacy-urls.txt');
  const gaps = new Map(lines('tests/legacy-known-gaps.txt').map((l) => { const [u, ...why] = l.split('\t'); return [u!, why.join('\t')] as const; }));

  console.warn(`\n[legacy] inventory: ${header.slice(2, 90)} -- ${urls.length} URLs`);
  console.warn(`[legacy] KNOWN GAPS (${gaps.size}), each is a CUT-OVER BLOCKER:`);
  for (const [u, why] of gaps) console.warn(`[legacy]   ${u}  <- ${why}`);

  const problems: string[] = [];
  const stubsSeen = new Set<string>();
  for (const url of urls) {
    const rel = resolveUrl(url);
    if (gaps.has(url)) {
      if (isFile(rel)) problems.push(`${url}: listed in known-gaps but resolves to ${rel} (stale entry, remove it)`);
      continue;
    }
    if (!isFile(rel)) { problems.push(`${url}: no file ${rel} in dist/ and not in tests/legacy-known-gaps.txt`); continue; }
    if (isStub(rel)) { if (STUB_SET.has(rel)) stubsSeen.add(rel); else problems.push(`${url}: ${rel} is a meta-refresh stub outside the documented stub set`); }
  }
  for (const g of gaps.keys()) if (!urls.includes(g)) problems.push(`${g}: known gap that is not in the inventory`);
  problems.push(...gapAllowListProblems(gaps.keys()));
  assert.deepEqual(problems.slice(0, 30), []);
  assert.deepEqual([...stubsSeen].sort(), ['network.html', 'search/index.html', 'tags/index.html'], 'inventory covers every documented stub');
  assert.ok(urls.filter((u) => u.startsWith('/crates/')).length > 700, 'inventory carries the crate pages');
  assert.ok(urls.filter((u) => u.startsWith('/badges/')).length >= 10, 'inventory carries >= 10 badges');
});

test('documented stubs: /search/ keeps the query via an external script, noscript meta refresh, visible link', () => {
  const html = readFileSync(join(dist, 'search/index.html'), 'utf8');
  assert.match(html, /<meta http-equiv="refresh" content="0; url=\.\.\/crates\.html">/);
  assert.match(html, /<noscript><meta http-equiv="refresh"/, 'meta refresh only without JS, so the script can keep the query');
  assert.match(html, /<script src="\.\.\/assets\/search-redirect\.js"><\/script>/);
  assert.match(html, /<a href="\.\.\/crates\.html">/);
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(html), 'no inline script');
  const js = readFileSync(join(dist, 'assets/search-redirect.js'), 'utf8');
  assert.match(js, /location\.replace\('\.\.\/crates\.html' \+ location\.search/);
  assert.ok(!/\b(eval|innerHTML|document\.write|Function)\b/.test(js.replace(/^\/\/.*$/gm, '')), 'no sinks in the redirect script');
  assert.match(readFileSync(join(dist, 'tags/index.html'), 'utf8'), /http-equiv="refresh" content="0; url=\.\.\/tags\.html"/);
});

test('/network (live "Network Graph", no page here): relative meta-refresh stub to the crate list, canonical, visible link', async () => {
  const { LEGACY_STUBS, legacyStubHtml } = await import('../../scripts/write-stubs.mjs');
  const html = withoutMetaCsp(readFileSync(join(dist, 'network.html'), 'utf8'), 'network.html');
  assert.equal(html, legacyStubHtml(LEGACY_STUBS.find((s: { file: string }) => s.file === 'network.html')));
  assert.match(html, /<meta http-equiv="refresh" content="0; url=\.\/crates\.html">/);
  assert.match(html, /<link rel="canonical" href="\.\/crates\.html">/);
  assert.match(html, /<a href="\.\/crates\.html">the crate list<\/a>/);
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.ok(!/<script|https?:\/\/|(href|src|content)="\//.test(html), 'no script, no absolute URL');
});

test('known-gaps gate: the file holds exactly the D14 exclusions and the allow-list rejects anything else', () => {
  const listed = lines('tests/legacy-known-gaps.txt').map((l) => l.split('\t')[0]);
  assert.deepEqual(listed, D14_GAPS);
  assert.deepEqual(gapAllowListProblems(listed), []);
  assert.deepEqual(gapAllowListProblems(['/docs/', '/network', '/anything.html']), [
    '/docs/: known gap outside the D14 allow-list (none left): emit a meta-refresh stub instead',
    '/network: known gap outside the D14 allow-list (none left): emit a meta-refresh stub instead',
    '/anything.html: known gap outside the D14 allow-list (none left): emit a meta-refresh stub instead',
  ]);
});

test('extension-less /crates/<name>: relative meta-refresh stub + canonical for every crate page, none elsewhere', () => {
  const releasesOf = new Map<string, string[]>();
  for (const r of (JSON.parse(readFileSync(join(dist, 'api/v1/releases.json'), 'utf8')) as { releases: { crate: string; version: string }[] }).releases) {
    releasesOf.set(r.crate, [...(releasesOf.get(r.crate) ?? []), r.version]);
  }
  const dir = join(dist, 'crates');
  const pages = readdirSync(dir).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5));
  const named = pages.filter((n) => /^[a-z0-9_]+$/.test(n));
  assert.deepEqual(names.filter((n) => !named.includes(n)), [], 'every crate of the index files has a named crate page');
  const bad: string[] = [];
  for (const n of named) {
    const f = join(dir, n, 'index.html');
    if (!existsSync(f)) { bad.push(`${n}: no stub`); continue; }
    const h = withoutMetaCsp(readFileSync(f, 'utf8'), `crates/${n}/index.html`);
    if (!h.includes(`<meta http-equiv="refresh" content="0; url=../${n}.html">`)) bad.push(`${n}: refresh`);
    if (!h.includes(`<link rel="canonical" href="../${n}.html">`)) bad.push(`${n}: canonical`);
    if (/<script|astro-island|https?:\/\//.test(h)) bad.push(`${n}: script/absolute URL in stub`);
    // the directory holds the stub, the release pages of this crate (releases.json) and, for a live crate, its three tab pages
    // (D-UX1: versions, dependencies, dependents; a version is never one of those words), nothing else
    // F2: plus code.html when the latest release is readable from its forge (the build's own rule, codeSourceOf); F3: licenses.html for every live crate
    const tabs = existsSync(join(dist, 'api/v1/crates', `${n}.json`)) ? ['versions.html', 'dependencies.html', 'dependents.html', 'builds.html', 'licenses.html', ...(codeCrates.has(n) ? ['code.html'] : [])] : [];
    const want = ['index.html', ...tabs, ...(releasesOf.get(n) ?? []).map((v) => `${v}.html`)].sort().join();
    if (readdirSync(join(dir, n)).sort().join() !== want) bad.push(`${n}: stub directory is not exactly index.html + this crate's tab and release pages (collision)`);
  }
  assert.deepEqual(bad.slice(0, 20), []);
  // no stub directory without a page behind it
  const dirs = readdirSync(dir).filter((f) => statSync(join(dir, f)).isDirectory());
  assert.deepEqual(dirs.filter((d) => !pages.includes(d)), []);
  assert.deepEqual(named.filter((n) => n.includes('-')), [], 'crate names never contain "-": page-N.html cannot collide');
});

test('crate list without JS: crates.html holds EVERY crate once, A-Z, no pagination; old crates/page-N.html are redirect stubs', async () => {
  const total = Math.ceil(names.length / 50);
  // rows carry role="row" (R9, B1b-1): the first cell is the name cell
  const items = (html: string) => [...html.matchAll(/<li role="row" data-name="[a-z0-9_]+">\s*<div role="cell">\s*<a class="crate-name" href="(?:\.\/|\.\.\/)crates\/([a-z0-9_]+)\.html"/g)].map((m) => m[1]!);
  const list = readFileSync(join(dist, 'crates.html'), 'utf8');
  const seen = items(list);
  assert.deepEqual(seen, [...names].sort(), 'every crate exactly once, A-Z');
  assert.doesNotMatch(list, /aria-label="Pagination"/);
  assert.doesNotMatch(list, /crates\/page-\d+\.html/, 'no link to a numbered page');
  for (let n = 2; n <= total; n++) {
    const html = readFileSync(join(dist, `crates/page-${n}.html`), 'utf8');
    assert.match(html, /<meta http-equiv="refresh" content="0; url=\.\.\/crates\.html">/, `page ${n} redirects to the full list`);
    assert.match(html, /<link rel="canonical" href="\.\.\/crates\.html">/);
    assert.deepEqual(items(html), [], `page ${n} is a stub, not a list`);
  }
  const { OLD_PAGE_STUBS_MAX } = await import('../../scripts/write-stubs.mjs');
  assert.ok(OLD_PAGE_STUBS_MAX >= total, 'the fixed stub range covers every page ever published');
  for (let n = total + 1; n <= OLD_PAGE_STUBS_MAX; n++) assert.ok(existsSync(join(dist, `crates/page-${n}.html`)), `page-${n}.html: a page published when the registry was larger still resolves`);
  assert.equal(existsSync(join(dist, `crates/page-${OLD_PAGE_STUBS_MAX + 1}.html`)), false, 'beyond the fixed bound nothing was ever published');
});

test('meta.json (doc 11:228-232) / tombstones.json exist; wall-clock values appear only in meta.json and the <time data-volatile> of status.html (D15, D-J45)', (t) => {
  const meta = JSON.parse(readFileSync(join(dist, 'api/v1/meta.json'), 'utf8'));
  assert.deepEqual(Object.keys(meta), [
    'schema_version', 'index_branch', 'index_commit', 'index_synced_at', 'alr_release', 'alr_release_at', 'docs_coverage_at', 'pr_list_at',
    'built_at', 'generator_commit', 'counts', 'degraded', 'methods', 'served_revision', 'last_matching_check_at', 'expires_at', 'eligibility',
  ]);
  assert.equal(meta.index_commit, index.index_commit);
  assert.equal(meta.served_revision, index.index_commit);
  assert.equal(meta.counts.crates, names.length);
  // 1a has no crate-CI evidence: unverified, and expires_at is NOT derived from the build time
  assert.deepEqual([meta.last_matching_check_at, meta.expires_at, meta.eligibility], [null, null, 'unverified']);
  assert.match(meta.built_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.match(meta.methods.index_synced_at, /^(marker|fetch-head-mtime|unknown)$/);
  if (meta.methods.index_synced_at === 'unknown') assert.equal(meta.index_synced_at, null, 'no evidence -> null');
  else {
    assert.match(meta.index_synced_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    assert.ok(Date.parse(meta.index_synced_at) <= Date.parse(meta.built_at), 'synced before (or when) built');
  }
  const tomb = JSON.parse(readFileSync(join(dist, 'api/v1/tombstones.json'), 'utf8'));
  assert.deepEqual(Object.keys(tomb), ['schema_version', 'incidents_url', 'tombstones']);
  assert.ok(Array.isArray(tomb.tombstones));
  for (const t of tomb.tombstones) {
    assert.ok(existsSync(join(dist, 'crates', `${t.name}.html`)), `tombstone page for ${t.name}`);
    assert.equal(JSON.parse(readFileSync(join(dist, 'badges', `${t.name}.json`), 'utf8')).message, 'removed');
    assert.ok(!names.includes(t.name), 'tombstoned crate absent from the live index');
  }
  // Authority for both clocks: scripts/check-determinism.mjs (A/B builds with distinct built_at AND index_synced_at and fixed
  // inputs), where any copy of a clock outside meta.json and status.html makes A and B differ, so it cannot mask itself. This
  // string scan is a fast secondary check on real builds. It matches values, not provenance: a clock value in the same second as
  // an INPUT instant of this build (CI run on ce3ec1c: index sync and docs sync in the same second, the docs degradation since
  // shown on the docs pages and /status.html) cannot be told apart from that input, so it is inconclusive in this build and not
  // scanned (diagnostic). Inputs = every RFC 3339 seconds timestamp in src/generated/*.json except freshness.json (the clocks
  // themselves): since, published_at, tested_at, snapshot dates and any future field. Accepted residual risk (D-J43): a leak on
  // a code path the A/B fixtures never take (production-only data) goes unseen in a build where that clock collides; the leak
  // is code, so it repeats, and the next build without a collision flags it.
  const genDir = join(root, 'src/generated');
  const inputs = new Set<string>(readdirSync(genDir).filter((n) => n.endsWith('.json') && n !== 'freshness.json')
    .flatMap((n) => readFileSync(join(genDir, n), 'utf8').match(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ/g) ?? []));
  const clocks = (['built_at', 'index_synced_at'] as const).filter((k) => {
    if (!meta[k]) return false;
    if (!inputs.has(meta[k])) return true;
    t.diagnostic(`${k} ${meta[k]} equals an input instant of this build: inconclusive, not scanned`);
    return false;
  });
  const hits: string[] = [];
  let statusSeen = false;
  for (const f of walk(dist)) {
    if (f === join(dist, 'api/v1/meta.json') || !/\.(html|json|js|css|txt|xml)$/.test(f)) continue;
    let text = readFileSync(f, 'utf8');
    if (f.endsWith('.html')) {
      // status.html carries the built time (+ the sync time when known); every other page, footer included, carries none
      // (normalizeVolatile throws on a volatile element anywhere else), and no page but status.html has the staleness banner
      const status = f === join(dist, STATUS_PAGE);
      const n = normalizeVolatile(text, { status });
      if (status) {
        statusSeen = true;
        assert.equal(n.count, meta.index_synced_at ? 2 : 1, f);
        assert.ok(text.includes(`<time datetime="${meta.built_at}" data-volatile="built">${meta.built_at}</time>`), `${f}: absolute built time`);
        if (meta.index_synced_at) assert.ok(text.includes(`<time datetime="${meta.index_synced_at}" data-volatile="synced">${meta.index_synced_at}</time>`), `${f}: absolute sync time`);
        else assert.ok(text.includes(UNKNOWN_SYNC), f);
        assert.ok(text.includes('id="freshness-banner"'), `${f}: staleness banner element`);
      } else {
        assert.equal(n.count, 0, f);
        assert.ok(!text.includes('freshness-banner'), `${f}: staleness banner outside ${STATUS_PAGE}`);
        if (text.includes('<footer')) assert.ok(text.includes('Data freshness and build information: <a '), `${f}: footer link to the status page`);
      }
      text = n.html;
    }
    for (const k of clocks) if (text.includes(meta[k])) hits.push(`${f.slice(dist.length)}: ${k}`);
  }
  assert.deepEqual(hits, []);
  assert.ok(statusSeen, `no ${STATUS_PAGE}`);
});

// The crate-page checks below run on EVERY crate of the kind they test, the kind and the expectations coming from the index
// FILES (no crate name is pinned, no kind is required to exist: an index without one leaves that loop empty, and an output that
// lost one fails the variant check). The templates themselves are exercised on synthetic manifests in tests/unit (variants,
// crate-tabs, license, page-emails).
interface ApiCrate {
  name: string; version: string | null; variant: string; licenses: unknown; executables: string[]; tags: string[]; maintainer_count: number;
  system_packages: { on: string; branch: string; packages: string[] }[]; provided_to: string[]; versions: { origin: { readme_href?: string | null } | null }[];
}
const apiCrates = names.map((n) => JSON.parse(readFileSync(join(dist, 'api/v1/crates', `${n}.json`), 'utf8')) as ApiCrate);
const cratePage = (n: string, tab = '') => readFileSync(join(dist, 'crates', tab ? `${n}/${tab}.html` : `${n}.html`), 'utf8');
const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NEW_TAB = '<span class="sr-only" data-new-tab-hint> (opens in a new tab)</span>';

// Which crates are system / toolchain / source pages is decided by the index FILES (rule re-derived in
// tests/support/live-index.mts), not by the emitted api: every built crate must carry the variant of its files, so a kind the
// files hold can never be "absent" because the output lost it, and a kind the files do not hold leaves its loop empty.
test('every built crate carries the variant its index files give it', () => {
  assert.deepEqual(Object.fromEntries(apiCrates.map((c) => [c.name, c.variant])), Object.fromEntries(files.map((r) => [r.name, r.variant])));
});
const ofVariant = (v: string) => apiCrates.filter((c) => fileOf.get(c.name)!.variant === v);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : typeof v === 'string' ? [v] : []);

test('system package pages: SYSTEM PACKAGE text + every distro and package name, never an alr with/get block; toolchains offer alr toolchain', () => {
  const systems = ofVariant('system');
  const toolchains = ofVariant('toolchain');
  for (const c of systems) {
    const h = cratePage(c.name);
    assert.ok(h.includes("SYSTEM PACKAGE:</strong> provided by your operating system's package manager"), c.name);
    assert.ok(!new RegExp(`alr (with|get|install) ${c.name}\\b`).test(h), c.name);
    assert.ok(!h.includes('id="install"'), c.name);
    // the package list shown is the one of the index files' external records (an emptied list fails, it cannot make the loop vacuous)
    const fromFiles = systemPackages(Array.isArray(fileOf.get(c.name)!.data.external) ? fileOf.get(c.name)!.data.external as unknown[] : []);
    assert.deepEqual(c.system_packages, fromFiles, `${c.name}: system packages of its external manifest`);
    for (const p of fromFiles) {
      if (`${p.branch} ${p.packages.join(' ')}`.includes('@')) continue; // shown masked (Parts), covered by the e-mail gate
      const dd = `<dd class="font-mono">${html(p.packages.join(' '))}</dd>`;
      assert.ok(h.includes(dd), `${c.name}: ${dd}`);
      if (p.branch !== '...') assert.ok(h.includes(`<dt class="text-muted-foreground">${html(p.branch.split('|').join(', '))}</dt>${dd}`), `${c.name}: ${p.branch}`);
    }
  }
  for (const c of toolchains) {
    const h = cratePage(c.name);
    // lot F6 (one number per page): the toolchain sentence names no count and links to the Dependents page, where the crates are counted
    assert.match(h, new RegExp(`<strong>TOOLCHAIN:</strong> the crates whose latest release depends on ${c.name}\\b[^<]*`), c.name);
    assert.match(h, new RegExp(`<a class="link" href="[^"]*crates/${c.name}/dependents\\.html" data-provided-to-link>Dependents page</a>`), c.name);
    assert.ok(!h.includes('data-provided-to>'), `${c.name}: no count in the toolchain sentence`);
    assert.ok(h.includes(`alr toolchain --select ${c.name}`), c.name);
    assert.ok(!new RegExp(`alr (with|get|install) ${c.name}\\b`).test(h), c.name);
  }
});

test('source pages: install flavour, SPDX unsplit, README link, Used-by label, maintainer count, versions with dates', () => {
  const sources = ofVariant('source');
  for (const c of sources) {
    const h = cratePage(c.name);
    const f = fileOf.get(c.name)!;
    assert.equal(c.version, f.versions[0], `${c.name}: the latest version of its files`);
    // install flavour, read from the Install card's commands (a README may quote any alr command in its own code blocks):
    // executables -> alr install + alr get, no alr with; a library -> alr with, no alr install
    const cmds = [...h.matchAll(/<div data-install-command>.*?<code[^>]*>([^<]*)<\/code>/gs)].map((m) => m[1]!);
    const exe = list(f.data.executables).length > 0; // executables of the latest manifest (index files)
    const want = exe ? [`alr install ${c.name}`, `alr get ${c.name}`] : [`alr with ${c.name}`];
    for (const w of want) assert.ok(cmds.includes(w), `${c.name}: ${w} in ${JSON.stringify(cmds)}`);
    assert.ok(!cmds.includes(exe ? `alr with ${c.name}` : `alr install ${c.name}`), `${c.name}: ${JSON.stringify(cmds)}`);
    // SPDX unsplit: a license that is ONE valid SPDX id (licenseTokens: the parser decides, no crate pinned) is ONE linked id,
    // opening in a new tab (owner feedback #2); its hyphens never split it
    // (the license string is the one of the index files, not of the emitted api)
    const tokens = typeof f.data.licenses === 'string' ? licenseTokens(f.data.licenses) : null;
    const one = tokens?.length === 1 && tokens[0]!.kind === 'license' && tokens[0]!.href ? tokens[0]! as { text: string; href: string } : null;
    // one of the two intended structures, each matched whole: the socle's (the data-spdx span wraps the link) or theme 20
    // family 06's (a "licence" label, then the link in a font-mono span, inside the data-spdx span)
    if (one) {
      const link = `<a href="${reEsc(one.href)}" class="[^"]*" target="_blank" rel="nofollow ugc noopener noreferrer" data-spdx-id="true">${reEsc(one.text)}${reEsc(NEW_TAB)}</a>`;
      assert.ok(new RegExp(`data-spdx>${link}</span>`).test(h) || new RegExp(`data-spdx>licence <span class="font-mono">${link}</span></span>`).test(h), `${c.name}: SPDX, neither the socle nor the family 06 structure`);
    }
    // README link at the pinned commit of the latest release (a URL holding an address is masked instead: e-mail tests).
    // A latest origin on github.com / gitlab.com with a commit (index files) MUST have one: an emptied readme_href fails.
    const origin = f.data.origin as { url?: unknown; commit?: unknown } | undefined;
    const pinnedForge = typeof origin?.url === 'string' && typeof origin.commit === 'string' && /^(git\+)?https:\/\/(github\.com|gitlab\.com)\/[^@\s]+$/.test(origin.url);
    const readme = c.versions[0]?.origin?.readme_href;
    if (pinnedForge) assert.ok(readme, `${c.name}: a ${origin!.url} origin pinned at a commit has a README link`);
    if (readme && !readme.includes('@')) {
      assert.match(h, new RegExp(`<a href="${reEsc(html(readme))}" [^>]*target="_blank" rel="nofollow ugc noopener noreferrer" data-user-link="true">README at pinned commit <span aria-hidden="true">↗</span>${reEsc(NEW_TAB)}</a>`), c.name);
    }
    // the People count: the text of <span data-people-count>, or the value of data-people-count on the People block (a theme
    // without a visible count); it is the number of people of the latest manifest's maintainers + authors (index files)
    const people = peopleOf({ maintainers: list(f.data.maintainers).map((m) => parseMaintainer(m, () => {}) as PersonRecord), authors: list(f.data.authors).map((m) => parseMaintainer(m, () => {}) as PersonRecord) });
    const shownPeople = /<span data-people-count>(\d+)<\/span>/.exec(h)?.[1] ?? /\bdata-people\b[^>]*\sdata-people-count="(\d+)"/.exec(h)?.[1];
    if (people.length > 0) assert.equal(shownPeople, String(people.length), `${c.name}: the People count is the number of people in its files`);
    else assert.ok(shownPeople === undefined || shownPeople === '0', `${c.name}: no people in its files`);
    // Used-by and the dated release list are tabs of their own (D-UX1)
    assert.ok(cratePage(c.name, 'dependents').includes('Direct dependents of the latest release'), c.name);
    const versions = cratePage(c.name, 'versions');
    assert.ok(versions.includes('date unknown (before indexed history)') || /<time datetime="20\d\d-/.test(versions), c.name);
  }
  // SPARK is just the #spark tag: no special chip on any crate page, the ordinary tag link wherever its index files carry it
  for (const c of apiCrates) {
    const h = cratePage(c.name);
    assert.ok(!h.includes('Uses SPARK'), c.name);
    if (fileOf.get(c.name)!.tags.includes('spark')) assert.match(h, />#spark<\/a>/, c.name);
  }
});

test('/docs/: legacy single page at docs/index.html with kramdown anchors, one page per doc, no unlisted raw copies', () => {
  const idx = readFileSync(join(dist, 'docs/index.html'), 'utf8');
  assert.ok(!existsSync(join(dist, 'docs.html')), 'the route output docs.html was moved to docs/index.html');
  const ids = [...idx.matchAll(/<h[2-6] id="([^"]+)"/g)].map((m) => m[1]!);
  assert.ok(ids.length > 100 && new Set(ids).size === ids.length, `${ids.length} anchors, unique`);
  for (const a of ['introduction', 'getting-started', 'alr-on-linux', 'publishing-your-projects-in-alire', 'catalog-format-specification', 'settings', 'policies', 'user-facing-changes-log']) {
    if (!ids.includes(a)) assert.fail(`legacy anchor #${a} missing`);
  }
  for (const f of ['getting-started', 'settings', 'private-crates', 'unicode', 'upgrading', 'AEPs/aep-0001']) assert.ok(isFile(`docs/${f}.html`), `docs/${f}.html`);
  // raw doc files: only URLs of the inventory (here: none under /docs/ besides the index); nothing else is published
  const rawPublished = [...walk(join(dist, 'docs'))].filter((f) => !f.endsWith('.html')).map((f) => f.slice(join(dist, 'docs').length + 1));
  const inventoryRaw = lines('tests/legacy-urls.txt').filter((u) => /^\/docs\/.+\.md$/.test(u)).map((u) => u.slice(6));
  assert.deepEqual(rawPublished.filter((f) => f.endsWith('.md')).sort(), inventoryRaw.sort(), 'raw .md under /docs/ = inventory URLs only');
  assert.ok(!isFile('docs/settings.md') && !isFile('docs/AEPs/aep-0001.md'), 'raw copies outside the inventory are not published');
  assert.ok(!/<img[^>]*\bsrc="https?:/i.test(idx) && !/<script(?![^>]*\bsrc=)[^>]*>(?!\s*\(function)/.test(idx), 'no off-origin image, no foreign inline script');
  assert.ok(!/(href|src)="\/(?!\/)/.test(idx), 'no root-absolute URL');
});
